/**
 * DRT Dynamic Dispatch & Live Trajectory Re-Routing Engine
 * Implements the 3-Pool Architecture of "Гибкий маршрут РФ":
 *  - Pool A: Corporate buses in daytime idle window (09:00-16:00), tachograph-controlled
 *  - Pool B: Municipal MATP minibuses in DRT mode
 *  - Pool C: FGIS "Taxi" (580-FZ) for low-demand outlying villages (1-2 pax) at bus fare
 */

import {
  GRAPH_NODES,
  STOP_BY_ID,
  findShortestPath,
  findNearestNode,
  pxToMeters,
  pxToMinutes,
  computeManeuver
} from './cityGraph.js';

export const POOL_META = {
  A: {
    id: 'A',
    short: 'Пул А',
    name: 'Корпоративный автобус',
    owner: 'Завод «Стальмаш»',
    color: '#E54D2E',
    badgeBg: 'rgba(229, 77, 46, 0.12)',
    model: 'ПАЗ Вектор Next',
    plate: 'А 412 ЕК 52',
    driver: 'Сергей Волков',
    capacity: 18,
    costPerTripFixed: 115,
    costPerTripDrt: 58,
    legalTag: 'Окно 09:00–16:00 · Тахограф № 424',
    speed: 44
  },
  B: {
    id: 'B',
    short: 'Пул Б',
    name: 'Микроавтобус МАТП',
    owner: 'МУП «Светловодск-Транс»',
    color: '#2563EB',
    badgeBg: 'rgba(37, 99, 235, 0.12)',
    model: 'ГАЗель City (M2)',
    plate: 'М 804 ТР 52',
    driver: 'Дмитрий Орлов',
    capacity: 14,
    costPerTripFixed: 145,
    costPerTripDrt: 72,
    legalTag: 'ЭПР 258-ФЗ · ЭРА-ГЛОНАСС ПП 2216',
    speed: 48
  },
  C: {
    id: 'C',
    short: 'Пул В',
    name: 'ФГИС «Такси» (580-ФЗ)',
    owner: 'ИП Ковалёв (реестр ФГИС)',
    color: '#129665',
    badgeBg: 'rgba(18, 150, 101, 0.12)',
    model: 'Lada Vesta NG',
    plate: 'Т 195 ХО 52',
    driver: 'Алексей Ковалёв',
    capacity: 4,
    costPerTripFixed: 520, // Sending an empty bus to remote village costs ~520 RUB
    costPerTripDrt: 135,   // Regional subsidy on FGIS Taxi vs 40 RUB passenger fare
    legalTag: 'ФГИС «Такси» № 52-048192 · ОСГОП',
    speed: 62
  }
};

export const CHANNEL_META = {
  app: { id: 'app', icon: 'Go', label: 'Приложение', short: 'Go' },
  phone: { id: 'phone', icon: '8-800', label: 'Телефон 8-800 (60+)', short: '8-800' },
  button: { id: 'button', icon: 'ФАП', label: 'Терминал ФАП', short: 'ФАП' }
};

let orderCounter = 104;

export class DRTSimulation {
  constructor(onEvent) {
    this.onEvent = onEvent || (() => {});
    this.timeMode = 'day'; // 'day' (11:30, Pool A active) | 'evening' (20:30, Pool A off-shift)
    this.paused = false;
    this.speedMultiplier = 1;
    this.simClockMinutes = 11 * 60 + 30; // 11:30
    this.orders = [];
    this.events = [];
    this.stats = {
      completedRides: 42,
      activePassengers: 0,
      validatedGlonass: 42,
      savedRubles: 11840,
      fixedBudgetCost: 42600,
      drtBudgetCost: 30760,
      avgWaitMin: 7.4,
      corpUtilPct: 54
    };
    this.vehicles = this._createInitialVehicles();
    this._seedInitialCityActivity();
  }

  _createInitialVehicles() {
    const mk = (poolId, startNodeId, tachographUsedMins, bonusRub) => {
      const meta = POOL_META[poolId];
      const n = GRAPH_NODES[startNodeId];
      return {
        id: `veh-${poolId}`,
        pool: poolId,
        meta,
        active: true,
        x: n.x,
        y: n.y,
        angle: 0,
        currentNodeId: startNodeId,
        // Current road path segments being traversed
        pathSegments: [],
        segIndex: 0,
        segProgress: 0,
        // Ghost trajectory (shown briefly right after an automatic reroute!)
        ghostPolyline: null,
        ghostExpiresAt: 0,
        rerouteBanner: null,
        rerouteBannerExpiresAt: 0,
        // Dynamic ordered queue of stop tasks: { type: 'pickup'|'dropoff', stopId, nodeId, orderId, paxCount, passengerName, channel, fareType }
        stopQueue: [],
        onboard: [],
        dwellTimer: 0,
        dwellLabel: null,
        tachographUsedMins, // out of 240 mins (4h daytime window)
        tachographLimitMins: 240,
        driverBonusRub: bonusRub,
        glonassVerified: 14,
        patrolTargetNode: null
      };
    };

    return [
      mk('A', 'n27', 135, 1480), // Corporate bus leaving Plant north gate into city
      mk('B', 'n14', 180, 920),  // MATP minibus near TC Zarya / Center
      mk('C', 'n12', 110, 1650)  // FGIS Taxi near Berezovka highway junction
    ];
  }

  _seedInitialCityActivity() {
    // Seed 2 realistic background passenger rides so vehicles are already moving on the map at launch
    this.createOrder({
      fromStopId: 'center',
      toStopId: 'north',
      paxCount: 2,
      fareType: 'regular',
      channel: 'app',
      passengerName: 'Ирина С.',
      isUserOrder: false,
      silent: true
    });
    this.createOrder({
      fromStopId: 'station',
      toStopId: 'clinic',
      paxCount: 1,
      fareType: 'social',
      channel: 'phone',
      passengerName: 'Анна Петровна (68)',
      isUserOrder: false,
      silent: true
    });
    this._pushEvent(
      'system',
      'Платформа «Гибкий маршрут РФ» активна · ЭПР 258-ФЗ · 3 пула на линии'
    );
  }

  setTimeMode(mode) {
    this.timeMode = mode;
    const vehA = this.getVehicle('A');
    if (mode === 'evening') {
      this.simClockMinutes = 20 * 60 + 30;
      vehA.active = false;
      // Reassign any pending orders from A to B
      const pendingFromA = this.orders.filter(
        o => o.vehicleId === vehA.id && (o.status === 'assigned' || o.status === 'approaching')
      );
      vehA.stopQueue = vehA.stopQueue.filter(s => s.type === 'dropoff');
      for (const ord of pendingFromA) {
        this._assignOrderToVehicle(ord, this.getVehicle('B'), 'Пул А завершил дневное окно (09:00–16:00)');
      }
      this._pushEvent(
        'mode',
        'Вечерний режим (20:30): Пул А (завод) вернулся на развозку смены · Город и сёла закрывают Пул Б (МАТП) и Пул В (ФГИС «Такси»)'
      );
    } else {
      this.simClockMinutes = 11 * 60 + 30;
      vehA.active = true;
      this._pushEvent(
        'mode',
        'Дневное окно (11:30): Пул А (корпоративные автобусы завода) открыт на линии · лимит тахографа 4 ч'
      );
    }
    this.onEvent('mode_change', { mode });
  }

  getVehicle(poolId) {
    return this.vehicles.find(v => v.pool === poolId);
  }

  getClockString() {
    const total = Math.floor(this.simClockMinutes) % (24 * 60);
    const h = String(Math.floor(total / 60)).padStart(2, '0');
    const m = String(total % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  /**
   * Preview which pool the DRT algorithm will select for a given trip request
   * BEFORE the user clicks "Order" (just like Yandex Go tariff calculation!).
   */
  estimateRequest({ fromStopId, toStopId, paxCount = 1, fareType = 'regular' }) {
    const fromStop = STOP_BY_ID[fromStopId];
    const toStop = STOP_BY_ID[toStopId];
    if (!fromStop || !toStop || fromStopId === toStopId) return null;

    const directPath = findShortestPath(fromStop.nodeId, toStop.nodeId);
    const tripMins = pxToMinutes(directPath.totalDist);
    const tripKm = (pxToMeters(directPath.totalDist) / 1000).toFixed(1);

    const decision = this._selectOptimalVehicle(fromStopId, toStopId, paxCount);
    const veh = decision.vehicle;
    const waitMins = Math.max(2, pxToMinutes(decision.etaPx));
    const passengerPrice = fareType === 'social' ? 0 : 40;

    return {
      pool: veh.pool,
      poolMeta: veh.meta,
      reason: decision.reason,
      waitMins,
      tripMins,
      tripKm,
      walkMeters: fromStop.walkMeters,
      walkMins: fromStop.walkMins,
      passengerPrice,
      budgetSavingsRub: veh.meta.costPerTripFixed - veh.meta.costPerTripDrt,
      subsidyRub: Math.max(0, veh.meta.costPerTripDrt - passengerPrice),
      isReroute: veh.stopQueue.length > 0
    };
  }

  /**
   * Core DRT Dispatch Algorithm:
   * Evaluates village low-demand rule (Pool C FGIS Taxi), daytime corporate window (Pool A),
   * and municipal MATP (Pool B), computing exact insertion cost on the road graph.
   */
  _selectOptimalVehicle(fromStopId, toStopId, paxCount) {
    const fromStop = STOP_BY_ID[fromStopId];
    const toStop = STOP_BY_ID[toStopId];
    const involvesVillage = fromStop.zone === 'village' || toStop.zone === 'village';

    // Rule 1: Remote village with 1-2 passengers -> Pool C (FGIS Taxi) is 3-5x cheaper than an empty bus!
    if (involvesVillage && paxCount <= 2) {
      const vehC = this.getVehicle('C');
      const evalC = this._evaluateInsertion(vehC, fromStop.nodeId, toStop.nodeId);
      return {
        vehicle: vehC,
        etaPx: evalC.pickupDistPx,
        detourPx: evalC.addedDistPx,
        bestQueueIndices: evalC.bestIndices,
        reason: 'Дальнее село (1–2 чел.) → ФГИС «Такси» по автобусному тарифу (в 3–5× дешевле пустого автобуса)'
      };
    }

    // Rule 2: Evaluate all available buses (Pool A if active & within tachograph limit, Pool B always)
    const candidates = [];
    for (const veh of this.vehicles) {
      if (!veh.active) continue;
      if (veh.pool === 'C' && !involvesVillage) continue; // Keep Pool C focused on rural / overflow
      if (veh.pool === 'A' && veh.tachographUsedMins >= veh.tachographLimitMins) continue;

      const onboardCount = veh.onboard.reduce((s, o) => s + o.paxCount, 0);
      if (onboardCount + paxCount > veh.meta.capacity) continue;

      const evalRes = this._evaluateInsertion(veh, fromStop.nodeId, toStop.nodeId);
      // Slight preference to Pool A during daytime idle window to maximize corporate fleet utilization
      const score = evalRes.addedDistPx + evalRes.pickupDistPx * 0.45 - (veh.pool === 'A' ? 55 : 0);
      candidates.push({
        vehicle: veh,
        score,
        etaPx: evalRes.pickupDistPx,
        detourPx: evalRes.addedDistPx,
        bestQueueIndices: evalRes.bestIndices
      });
    }

    // Fallback to Pool C if buses full/unavailable
    if (candidates.length === 0) {
      const vehC = this.getVehicle('C');
      const evalC = this._evaluateInsertion(vehC, fromStop.nodeId, toStop.nodeId);
      return {
        vehicle: vehC,
        etaPx: evalC.pickupDistPx,
        detourPx: evalC.addedDistPx,
        bestQueueIndices: evalC.bestIndices,
        reason: 'Резервная подача через ФГИС «Такси» (580-ФЗ)'
      };
    }

    candidates.sort((a, b) => a.score - b.score);
    const best = candidates[0];
    const reason =
      best.vehicle.pool === 'A'
        ? best.vehicle.stopQueue.length > 0
          ? 'Попутная подсадка в корпоративный автобус (дневное окно завода 09:00–16:00)'
          : 'Загрузка свободного корпоративного автобуса завода (окно простоя)'
        : best.vehicle.stopQueue.length > 0
          ? 'Динамическая группировка в микроавтобус МАТП по пути следования'
          : 'Ближайший муниципальный микроавтобус МАТП в режиме DRT';

    return {
      vehicle: best.vehicle,
      etaPx: best.etaPx,
      detourPx: best.detourPx,
      bestQueueIndices: best.bestQueueIndices,
      reason
    };
  }

  /**
   * VRP Insertion Heuristic: finds the optimal insertion positions (i, j) with i < j
   * for (pickupNode, dropoffNode) inside vehicle's existing stopQueue.
   */
  _evaluateInsertion(veh, pickupNodeId, dropoffNodeId) {
    const startNode = this._getVehicleNextAnchorNode(veh);
    const existingNodes = veh.stopQueue.map(s => s.nodeId);

    const calcTotal = (seq) => {
      let cur = startNode;
      let total = 0;
      for (const n of seq) {
        total += findShortestPath(cur, n).totalDist;
        cur = n;
      }
      return total;
    };

    const baseDist = calcTotal(existingNodes);
    let bestAdded = Infinity;
    let bestIndices = [existingNodes.length, existingNodes.length + 1];
    let bestPickupDist = 0;

    const len = existingNodes.length;
    for (let i = 0; i <= len; i++) {
      for (let j = i + 1; j <= len + 1; j++) {
        const trial = [...existingNodes];
        trial.splice(i, 0, pickupNodeId);
        trial.splice(j, 0, dropoffNodeId);
        const total = calcTotal(trial);
        const added = total - baseDist;
        if (added < bestAdded) {
          bestAdded = added;
          bestIndices = [i, j];
          // Distance from vehicle to pickup stop
          let cur = startNode;
          let pDist = 0;
          for (let k = 0; k <= i; k++) {
            pDist += findShortestPath(cur, trial[k]).totalDist;
            cur = trial[k];
          }
          bestPickupDist = pDist;
        }
      }
    }

    return {
      addedDistPx: Math.max(0, bestAdded),
      pickupDistPx: bestPickupDist,
      bestIndices
    };
  }

  _getVehicleNextAnchorNode(veh) {
    if (veh.pathSegments.length > 0 && veh.segIndex < veh.pathSegments.length) {
      return veh.pathSegments[veh.segIndex].to;
    }
    return veh.currentNodeId || findNearestNode(veh.x, veh.y);
  }

  /**
   * Create a new ride order and automatically reroute the chosen driver on the map!
   */
  createOrder({
    fromStopId,
    toStopId,
    paxCount = 1,
    fareType = 'regular',
    channel = 'app',
    passengerName = 'Вы (Пассажир)',
    isUserOrder = true,
    silent = false,
    forcePool = null
  }) {
    const fromStop = STOP_BY_ID[fromStopId];
    const toStop = STOP_BY_ID[toStopId];
    if (!fromStop || !toStop || fromStopId === toStopId) return null;

    let decision = this._selectOptimalVehicle(fromStopId, toStopId, paxCount);
    if (forcePool) {
      const forcedVeh = this.getVehicle(forcePool);
      if (forcedVeh && forcedVeh.active) {
        const evalF = this._evaluateInsertion(forcedVeh, fromStop.nodeId, toStop.nodeId);
        decision = {
          vehicle: forcedVeh,
          etaPx: evalF.pickupDistPx,
          detourPx: evalF.addedDistPx,
          bestQueueIndices: evalF.bestIndices,
          reason: decision.reason
        };
      }
    }

    const veh = decision.vehicle;
    const passengerPrice = fareType === 'social' ? 0 : 40 * paxCount;
    const budgetSaved = Math.max(0, (veh.meta.costPerTripFixed - veh.meta.costPerTripDrt) * paxCount);

    const order = {
      id: `ORD-${++orderCounter}`,
      fromStopId,
      toStopId,
      fromName: fromStop.shortName,
      toName: toStop.shortName,
      paxCount,
      fareType,
      passengerPrice,
      channel,
      passengerName,
      isUserOrder,
      vehicleId: veh.id,
      pool: veh.pool,
      reason: decision.reason,
      status: 'approaching', // 'approaching' | 'onboard' | 'completed'
      etaMins: Math.max(2, pxToMinutes(decision.etaPx)),
      detourMins: Math.max(1, Math.round((decision.detourPx / 100) * 1.4)),
      budgetSaved,
      createdAt: this.getClockString(),
      glonassValidated: false
    };

    this.orders.unshift(order);
    this._assignOrderToVehicle(order, veh, decision.reason, decision.bestQueueIndices, silent);

    return order;
  }

  _assignOrderToVehicle(order, veh, reason, bestIndices = null, silent = false) {
    order.vehicleId = veh.id;
    order.pool = veh.pool;

    const fromStop = STOP_BY_ID[order.fromStopId];
    const toStop = STOP_BY_ID[order.toStopId];

    // Capture old trajectory as a visual "ghost" polyline BEFORE rerouting!
    const hadPreviousRoute = veh.pathSegments.length > 0 && veh.segIndex < veh.pathSegments.length;
    if (hadPreviousRoute && !silent) {
      veh.ghostPolyline = this.getVehicleRemainingPolyline(veh);
      veh.ghostExpiresAt = performance.now() + 6500;
    }

    const indices = bestIndices || this._evaluateInsertion(veh, fromStop.nodeId, toStop.nodeId).bestIndices;

    const pickupTask = {
      id: `${order.id}-p`,
      type: 'pickup',
      orderId: order.id,
      stopId: fromStop.id,
      stopName: fromStop.shortName,
      nodeId: fromStop.nodeId,
      paxCount: order.paxCount,
      passengerName: order.passengerName,
      channel: order.channel,
      fareType: order.fareType,
      isUserOrder: order.isUserOrder
    };

    const dropoffTask = {
      id: `${order.id}-d`,
      type: 'dropoff',
      orderId: order.id,
      stopId: toStop.id,
      stopName: toStop.shortName,
      nodeId: toStop.nodeId,
      paxCount: order.paxCount,
      passengerName: order.passengerName,
      channel: order.channel,
      fareType: order.fareType,
      isUserOrder: order.isUserOrder
    };

    veh.stopQueue.splice(indices[0], 0, pickupTask);
    veh.stopQueue.splice(indices[1], 0, dropoffTask);

    // Rebuild the exact street-by-street path right from the vehicle's current moving segment!
    this._rebuildVehiclePath(veh);

    if (!silent) {
      const ch = CHANNEL_META[order.channel];
      veh.rerouteBanner = {
        title: hadPreviousRoute
          ? `Маршрут перестроен · +${order.paxCount} пасс.`
          : `Новый заказ · ${fromStop.shortName} → ${toStop.shortName}`,
        subtitle: hadPreviousRoute
          ? `Остановка «${fromStop.shortName}» (${ch.short}) · отклонение +${order.detourMins} мин`
          : `${ch.label} · ${order.fareType === 'social' ? 'Соцкарта 0 ₽' : `${order.passengerPrice} ₽`}`,
        pool: veh.pool
      };
      veh.rerouteBannerExpiresAt = performance.now() + 6200;

      this._pushEvent(
        `pool-${veh.pool}`,
        `${order.passengerName} (${fromStop.shortName} → ${toStop.shortName}) → ${veh.meta.short}. ${reason}`
      );
      this.onEvent('order_dispatched', { order, vehicle: veh, rerouted: hadPreviousRoute });
    }
  }

  /**
   * Recompute full street-by-street pathSegments for a vehicle from its live position
   * through every stop in stopQueue. Preserves the current mid-edge progress smoothly!
   */
  _rebuildVehiclePath(veh) {
    if (veh.stopQueue.length === 0) {
      return;
    }

    const newSegments = [];
    let anchorNode;

    // If vehicle is currently mid-segment, finish the current segment first so it never teleports!
    if (veh.pathSegments.length > 0 && veh.segIndex < veh.pathSegments.length) {
      const activeSeg = veh.pathSegments[veh.segIndex];
      newSegments.push({ ...activeSeg });
      anchorNode = activeSeg.to;
      // Keep current segProgress intact; reset segIndex to 0
      veh.segIndex = 0;
    } else {
      anchorNode = veh.currentNodeId || findNearestNode(veh.x, veh.y);
      veh.segIndex = 0;
      veh.segProgress = 0;
    }

    let cursor = anchorNode;
    for (const task of veh.stopQueue) {
      if (cursor !== task.nodeId) {
        const sp = findShortestPath(cursor, task.nodeId);
        for (const seg of sp.segments) {
          newSegments.push({ ...seg, targetTaskId: task.id });
        }
        cursor = task.nodeId;
      }
    }

    veh.pathSegments = newSegments;
  }

  /**
   * Get remaining polyline coordinates [[x, y], ...] from vehicle's live position to end of route.
   */
  getVehicleRemainingPolyline(veh) {
    const pts = [[veh.x, veh.y]];
    if (!veh.pathSegments || veh.pathSegments.length === 0) return pts;
    for (let i = veh.segIndex; i < veh.pathSegments.length; i++) {
      const seg = veh.pathSegments[i];
      const toNode = GRAPH_NODES[seg.to];
      if (toNode) pts.push([toNode.x, toNode.y]);
    }
    return pts;
  }

  /**
   * Compute live Turn-by-Turn Navigator HUD data for a vehicle.
   */
  getNavigatorHUD(veh) {
    if (!veh.active) {
      return {
        icon: 'pause',
        distanceMeters: 0,
        instruction: 'Смена в дневном окне завершена (развозка завода)',
        nextStopName: 'Парковка КПП-1',
        nextStopEtaMins: 0,
        streetName: 'ул. Заводская'
      };
    }

    if (veh.dwellTimer > 0 && veh.dwellLabel) {
      return {
        icon: 'stop',
        distanceMeters: 0,
        instruction: veh.dwellLabel,
        nextStopName: veh.stopQueue[0]?.stopName || 'Остановка',
        nextStopEtaMins: 0,
        streetName: 'Валидация ЭРА-ГЛОНАСС'
      };
    }

    if (veh.pathSegments.length === 0 || veh.segIndex >= veh.pathSegments.length) {
      return {
        icon: 'radar',
        distanceMeters: 0,
        instruction: 'Ожидание заявок в геозоне DRT',
        nextStopName: 'Свободен на линии',
        nextStopEtaMins: 0,
        streetName: 'Патрулирование'
      };
    }

    const currSeg = veh.pathSegments[veh.segIndex];
    const nextSeg = veh.pathSegments[veh.segIndex + 1] || null;
    const remainOnSegPx = currSeg.dist * (1 - veh.segProgress);
    const maneuver = computeManeuver(currSeg, nextSeg);

    // Distance to next stop in queue
    let distToNextStopPx = remainOnSegPx;
    const nextStop = veh.stopQueue[0];
    if (nextStop) {
      for (let i = veh.segIndex + 1; i < veh.pathSegments.length; i++) {
        if (veh.pathSegments[i - 1]?.to === nextStop.nodeId) break;
        distToNextStopPx += veh.pathSegments[i].dist;
        if (veh.pathSegments[i].to === nextStop.nodeId) break;
      }
    }

    return {
      icon: maneuver.icon,
      distanceMeters: Math.max(20, Math.round(pxToMeters(remainOnSegPx) / 10) * 10),
      instruction: maneuver.label,
      nextStopName: nextStop ? `${nextStop.type === 'pickup' ? 'Посадка' : 'Высадка'}: ${nextStop.stopName}` : 'Свободный патруль',
      nextStopEtaMins: nextStop ? pxToMinutes(distToNextStopPx) : 0,
      streetName: currSeg.street
    };
  }

  /**
   * Main simulation tick (dt in seconds).
   */
  tick(dt) {
    if (this.paused) return;
    const effDt = Math.min(dt, 0.1) * this.speedMultiplier;
    this.simClockMinutes += effDt * 0.28; // gentle realistic clock advancement

    const now = performance.now();

    for (const veh of this.vehicles) {
      // Clear expired ghost route / banner
      if (veh.ghostPolyline && now > veh.ghostExpiresAt) {
        veh.ghostPolyline = null;
      }
      if (veh.rerouteBanner && now > veh.rerouteBannerExpiresAt) {
        veh.rerouteBanner = null;
      }

      if (!veh.active) continue;

      // Boarding / alighting dwell pause
      if (veh.dwellTimer > 0) {
        veh.dwellTimer = Math.max(0, veh.dwellTimer - effDt);
        if (veh.dwellTimer === 0) {
          veh.dwellLabel = null;
        }
        continue;
      }

      // If no stops and no path, assign a gentle idle cruise around its home sector
      if (veh.pathSegments.length === 0 || veh.segIndex >= veh.pathSegments.length) {
        if (veh.stopQueue.length > 0) {
          // Already sitting right on the next stop node!
          this._processStopArrival(veh);
          continue;
        }
        this._assignIdleCruise(veh);
        continue;
      }

      // Advance smoothly along current road segment
      let movePx = veh.meta.speed * effDt;
      while (movePx > 0 && veh.segIndex < veh.pathSegments.length) {
        const seg = veh.pathSegments[veh.segIndex];
        const a = GRAPH_NODES[seg.from];
        const b = GRAPH_NODES[seg.to];
        const segDist = seg.dist || 1;
        const remainPx = segDist * (1 - veh.segProgress);

        veh.angle = Math.atan2(b.y - a.y, b.x - a.x);

        if (movePx < remainPx) {
          veh.segProgress += movePx / segDist;
          veh.x = a.x + (b.x - a.x) * veh.segProgress;
          veh.y = a.y + (b.y - a.y) * veh.segProgress;
          movePx = 0;
        } else {
          // Reached end node of this segment
          movePx -= remainPx;
          veh.x = b.x;
          veh.y = b.y;
          veh.currentNodeId = seg.to;
          veh.segIndex += 1;
          veh.segProgress = 0;

          // Check if the first queued stop matches this node
          if (veh.stopQueue.length > 0 && veh.stopQueue[0].nodeId === veh.currentNodeId) {
            this._processStopArrival(veh);
            break;
          }
        }
      }

      // Update live ETA for orders assigned to this vehicle
      this._updateOrderEtas(veh);
    }

    // Update active passenger counter
    this.stats.activePassengers = this.vehicles.reduce(
      (sum, v) => sum + v.onboard.reduce((s, o) => s + o.paxCount, 0),
      0
    );
  }

  _processStopArrival(veh) {
    let processedAny = false;
    while (veh.stopQueue.length > 0 && veh.stopQueue[0].nodeId === veh.currentNodeId) {
      const task = veh.stopQueue.shift();
      const order = this.orders.find(o => o.id === task.orderId);
      processedAny = true;

      if (task.type === 'pickup' && order) {
        order.status = 'onboard';
        order.glonassValidated = true;
        veh.onboard.push(order);
        veh.glonassVerified += 1;
        this.stats.validatedGlonass += 1;
        veh.dwellTimer = 2.0;
        veh.dwellLabel = `Посадка · ${order.passengerName}`;
        this._pushEvent(
          'glonass',
          `Сверка ЭРА-ГЛОНАСС (${veh.meta.short}): посадка ${order.passengerName} на «${task.stopName}» подтверждена`
        );
        this.onEvent('passenger_boarded', { order, vehicle: veh });
      } else if (task.type === 'dropoff' && order) {
        order.status = 'completed';
        veh.onboard = veh.onboard.filter(o => o.id !== order.id);
        this.stats.completedRides += order.paxCount;
        this.stats.savedRubles += order.budgetSaved;
        this.stats.fixedBudgetCost += veh.meta.costPerTripFixed * order.paxCount;
        this.stats.drtBudgetCost += veh.meta.costPerTripDrt * order.paxCount;
        veh.driverBonusRub += veh.pool === 'A' ? 85 * order.paxCount : 60 * order.paxCount;
        if (veh.pool === 'A') {
          veh.tachographUsedMins = Math.min(veh.tachographLimitMins, veh.tachographUsedMins + 4);
          this.stats.corpUtilPct = Math.min(68, this.stats.corpUtilPct + 1);
        }
        veh.dwellTimer = 1.6;
        veh.dwellLabel = `Высадка · ${order.passengerName}`;
        this._pushEvent(
          'complete',
          `Доставлен ${order.passengerName} («${task.stopName}»). Экономия бюджета: +${order.budgetSaved} ₽`
        );
        this.onEvent('order_completed', { order, vehicle: veh });
      }
    }

    if (processedAny) {
      if (veh.stopQueue.length > 0) {
        veh.pathSegments = [];
        veh.segIndex = 0;
        veh.segProgress = 0;
        this._rebuildVehiclePath(veh);
      } else {
        veh.pathSegments = [];
        veh.segIndex = 0;
        veh.segProgress = 0;
      }
    }
  }

  _assignIdleCruise(veh) {
    const patrolPools = {
      A: ['n16', 'n10', 'n22', 'n27', 'n15'],
      B: ['n9', 'n14', 'n20', 'n16', 'n11'],
      C: ['n12', 'n18', 'n24', 'n28', 'n11']
    };
    const list = patrolPools[veh.pool] || ['n16'];
    const candidates = list.filter(id => id !== veh.currentNodeId);
    const target = candidates[Math.floor(Math.random() * candidates.length)] || 'n16';
    const sp = findShortestPath(veh.currentNodeId, target);
    veh.pathSegments = sp.segments.map(s => ({ ...s, isIdle: true }));
    veh.segIndex = 0;
    veh.segProgress = 0;
  }

  _updateOrderEtas(veh) {
    if (!veh.pathSegments.length) return;
    let accumPx = 0;
    const nodeDistMap = {};

    for (let i = veh.segIndex; i < veh.pathSegments.length; i++) {
      const seg = veh.pathSegments[i];
      accumPx += i === veh.segIndex ? seg.dist * (1 - veh.segProgress) : seg.dist;
      if (nodeDistMap[seg.to] === undefined) {
        nodeDistMap[seg.to] = accumPx;
      }
    }

    for (const task of veh.stopQueue) {
      const order = this.orders.find(o => o.id === task.orderId);
      if (!order) continue;
      const dPx = nodeDistMap[task.nodeId] ?? 60;
      if (task.type === 'pickup' && order.status === 'approaching') {
        order.etaMins = Math.max(1, pxToMinutes(dPx));
      } else if (task.type === 'dropoff' && order.status === 'onboard') {
        order.etaMins = Math.max(1, pxToMinutes(dPx));
      }
    }
  }

  _pushEvent(type, text) {
    this.events.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: this.getClockString(),
      type,
      text
    });
    if (this.events.length > 24) {
      this.events.length = 24;
    }
  }

  /**
   * Injects a concurrent order specifically designed to cross an active bus's path
   * so the user immediately sees the driver's trajectory morph/reroute live!
   */
  triggerConcurrentRerouteDemo(preferredPool = null) {
    const activeBuses = this.vehicles.filter(v => v.active && v.pool !== 'C');
    const targetVeh =
      (preferredPool && this.getVehicle(preferredPool)?.active ? this.getVehicle(preferredPool) : null) ||
      activeBuses.find(v => v.stopQueue.length > 0) ||
      activeBuses[0];

    const poolRoutes = [
      { from: 'school', to: 'mall', name: 'Артём К. (студент)', fare: 'regular', channel: 'app' },
      { from: 'college', to: 'center', name: 'Мария Л.', fare: 'regular', channel: 'app' },
      { from: 'east_res', to: 'clinic', name: 'Виктор И.', fare: 'social', channel: 'phone' },
      { from: 'north', to: 'station', name: 'Ольга Д.', fare: 'regular', channel: 'app' },
      { from: 'mall', to: 'plant', name: 'Павел М. (инженер)', fare: 'regular', channel: 'app' }
    ];
    const pick = poolRoutes[Math.floor(Math.random() * poolRoutes.length)];

    return this.createOrder({
      fromStopId: pick.from,
      toStopId: pick.to,
      paxCount: 1,
      fareType: pick.fare,
      channel: pick.channel,
      passengerName: pick.name,
      isUserOrder: false,
      forcePool: targetVeh?.pool || null
    });
  }

  /**
   * Demo scenario: Senior citizen calls 8-800 from a feature phone (no smartphone!)
   */
  triggerSeniorPhoneCallDemo() {
    return this.createOrder({
      fromStopId: 'east_res',
      toStopId: 'clinic',
      paxCount: 1,
      fareType: 'social',
      channel: 'phone',
      passengerName: 'Нина Ивановна (72 г.)',
      isUserOrder: false
    });
  }

  /**
   * Demo scenario: Physical call button pressed at remote village FAP -> dispatches Pool C (FGIS Taxi) at 40 RUB!
   */
  triggerRuralFapButtonDemo() {
    const village = Math.random() > 0.45 ? 'berezovka' : 'klyuchi';
    return this.createOrder({
      fromStopId: village,
      toStopId: 'clinic',
      paxCount: 1,
      fareType: 'social',
      channel: 'button',
      passengerName: village === 'berezovka' ? 'Пациент ФАП «Берёзовка»' : 'Житель дер. Ключи',
      isUserOrder: false
    });
  }
}
