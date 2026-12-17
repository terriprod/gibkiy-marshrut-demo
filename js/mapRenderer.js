/**
 * Yandex Maps / Yandex Go / Yandex Navigator Style Vector Canvas Renderer
 * Features warm Yandex cartography, subtle building depth, portrait-aware mobile framing,
 * floating Yandex Go A/B pin callouts, ghost reroute trails, and smooth touch/mouse pan.
 */

import {
  MAP_WIDTH,
  MAP_HEIGHT,
  MAP_FEATURES,
  GRAPH_NODES,
  GRAPH_EDGES,
  VIRTUAL_STOPS,
  STOP_BY_ID
} from './cityGraph.js';

const THEMES = {
  day: {
    land: '#F4F3EE',
    block: '#EAE8E0',
    blockShadow: '#DFDCD2',
    blockStroke: '#DEDBD2',
    park: '#D7EAD2',
    parkStroke: '#C5DFBF',
    industrial: '#EBE9E4',
    industrialStroke: '#DCD8CE',
    villageFill: 'rgba(18, 150, 101, 0.07)',
    villageStroke: 'rgba(18, 150, 101, 0.28)',
    river: '#BCDDF6',
    riverBorder: '#A9D0EE',
    roadCasing: '#DDDAD2',
    roadStreet: '#FFFFFF',
    roadArterial: '#FFF4C2',
    roadArterialCasing: '#E6D490',
    roadRural: '#FAF8F0',
    roadBridge: '#F0EFEA',
    streetLabel: '#848078',
    stopBg: '#FFFFFF',
    stopStroke: '#7A7772',
    stopText: '#2A2927',
    stopTextHalo: 'rgba(244, 243, 238, 0.94)',
    ghostRoute: '#94918A'
  },
  evening: {
    land: '#14171D',
    block: '#1D222B',
    blockShadow: '#0F1217',
    blockStroke: '#252B36',
    park: '#152721',
    parkStroke: '#1C342C',
    industrial: '#1A1F28',
    industrialStroke: '#272E3B',
    villageFill: 'rgba(18, 150, 101, 0.1)',
    villageStroke: 'rgba(52, 211, 153, 0.3)',
    river: '#0F2238',
    riverBorder: '#16304D',
    roadCasing: '#0F1218',
    roadStreet: '#292F3B',
    roadArterial: '#3A4354',
    roadArterialCasing: '#1D222C',
    roadRural: '#262C37',
    roadBridge: '#3E4759',
    streetLabel: '#6D7688',
    stopBg: '#1D222B',
    stopStroke: '#6D7584',
    stopText: '#E2E4EA',
    stopTextHalo: 'rgba(20, 23, 29, 0.9)',
    ghostRoute: '#727988'
  }
};

// Deterministic varied architectural building footprints
const BUILDINGS = [];
for (const [bx, by, bw, bh] of MAP_FEATURES.cityBlocks) {
  const cols = bw > 105 ? 3 : 2;
  const rows = bh > 60 ? 2 : 1;
  const gap = 8;
  const cw = (bw - gap * (cols - 1)) / cols;
  const ch = (bh - gap * (rows - 1)) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (bx * 7 + by * 13 + r * 31 + c * 17) % 10;
      if (seed === 0) continue;
      const inset = seed % 3;
      BUILDINGS.push([
        bx + c * (cw + gap) + inset,
        by + r * (ch + gap) + inset,
        cw - inset * 2,
        ch - inset * 2
      ]);
    }
  }
}

export class MapRenderer {
  constructor(canvas, mode = 'driver') {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = mode; // 'driver' | 'passenger'
    this.hoveredStopId = null;
    this.cam = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2, zoom: 1.05 };
    this._targetCam = { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2, zoom: 1.05 };
    this._panOffset = { x: 0, y: 0 };
    this._dpr = window.devicePixelRatio || 1;
    this._screenW = 1;
    this._screenH = 1;
  }

  resetPan() {
    this._panOffset.x = 0;
    this._panOffset.y = 0;
  }

  panByScreenDelta(dx, dy) {
    const scale = this._getEffectiveScale();
    if (!scale) return;
    this._panOffset.x = Math.max(-320, Math.min(320, this._panOffset.x - dx / scale));
    this._panOffset.y = Math.max(-260, Math.min(260, this._panOffset.y - dy / scale));
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this._dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._screenW = rect.width;
    this._screenH = rect.height;
    const targetW = Math.round(rect.width * this._dpr);
    const targetH = Math.round(rect.height * this._dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  _getEffectiveScale() {
    // Portrait phones need a higher base scale so the city fills the screen like Yandex Maps!
    const isPortrait = this._screenH > this._screenW * 1.1;
    const fitScale = isPortrait
      ? Math.max(this._screenW / (MAP_WIDTH * 0.62), this._screenH / (MAP_HEIGHT * 1.05))
      : Math.min(this._screenW / MAP_WIDTH, this._screenH / MAP_HEIGHT);
    return fitScale * this.cam.zoom;
  }

  screenToWorld(sx, sy) {
    const scale = this._getEffectiveScale();
    return {
      x: (sx - this._screenW / 2) / scale + this.cam.x,
      y: (sy - this._screenH / 2) / scale + this.cam.y
    };
  }

  findStopAtScreenPoint(sx, sy, hitRadiusPx = 26) {
    const { x, y } = this.screenToWorld(sx, sy);
    let best = null;
    let bestD = Infinity;
    const worldRadius = hitRadiusPx / this._getEffectiveScale();

    for (const stop of VIRTUAL_STOPS) {
      const n = GRAPH_NODES[stop.nodeId];
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < worldRadius && d < bestD) {
        bestD = d;
        best = stop;
      }
    }
    return best;
  }

  render(sim, state, nowMs) {
    this.resize();
    if (this._screenW <= 1 || this._screenH <= 1) return;
    const ctx = this.ctx;
    const theme = THEMES[sim.timeMode === 'evening' ? 'evening' : 'day'];

    this._updateCamera(sim, state);

    ctx.save();
    ctx.scale(this._dpr, this._dpr);

    ctx.fillStyle = theme.land;
    ctx.fillRect(0, 0, this._screenW, this._screenH);

    const scale = this._getEffectiveScale();
    ctx.translate(this._screenW / 2, this._screenH / 2);
    ctx.scale(scale, scale);
    ctx.translate(-this.cam.x, -this.cam.y);

    this._drawBaseGeography(ctx, theme);
    this._drawRoads(ctx, theme);

    if (state.previewPathNodes && state.previewPathNodes.length > 1) {
      this._drawPreviewRoute(ctx, state.previewPathNodes, theme);
    }

    this._drawVehicleTrajectories(ctx, sim, state, theme, nowMs);

    if (this.mode === 'passenger' && state.selectedFromId) {
      this._drawPassengerWalkLine(ctx, state.selectedFromId, nowMs);
    }

    this._drawVirtualStops(ctx, sim, state, theme, nowMs);
    this._drawVehicles(ctx, sim, state);

    ctx.restore();
  }

  _updateCamera(sim, state) {
    const isPortrait = this._screenH > this._screenW * 1.1;

    if (this.mode === 'driver') {
      const veh = sim.getVehicle(state.focusedPool);
      if (state.followCamera && veh) {
        this._targetCam = { x: veh.x, y: veh.y + 18, zoom: isPortrait ? 1.45 : 1.65 };
      } else if (isPortrait && veh) {
        // On portrait mobile driver screen, gently follow active area so streets look big & crisp
        this._targetCam = { x: veh.x * 0.55 + 420 * 0.45, y: veh.y * 0.55 + 310 * 0.45, zoom: 1.05 };
      } else {
        this._targetCam = { x: MAP_WIDTH / 2 + 10, y: MAP_HEIGHT / 2 + 12, zoom: 1.05 };
      }
    } else {
      const activeOrd = state.userActiveOrder;
      if (activeOrd && activeOrd.status !== 'completed') {
        const veh = sim.vehicles.find(v => v.id === activeOrd.vehicleId);
        const targetStopId = activeOrd.status === 'approaching' ? activeOrd.fromStopId : activeOrd.toStopId;
        const stopNode = GRAPH_NODES[STOP_BY_ID[targetStopId].nodeId];
        if (veh && stopNode) {
          const midX = (veh.x + stopNode.x) / 2;
          const midY = Math.max(175, (veh.y + stopNode.y) / 2 + 18);
          const span = Math.max(Math.abs(veh.x - stopNode.x), Math.abs(veh.y - stopNode.y), 160);
          const zoom = isPortrait ? Math.max(0.85, Math.min(1.5, 360 / span)) : Math.max(1.35, Math.min(2.2, 430 / span));
          this._targetCam = { x: midX, y: midY, zoom };
        }
      } else if (state.paxStep === 'address' && state.selectedFromId) {
        // Step 1 ("Where to?"): zoom right into user's pickup neighborhood like real Yandex Go!
        const a = GRAPH_NODES[STOP_BY_ID[state.selectedFromId].nodeId];
        const b = STOP_BY_ID[state.selectedToId] ? GRAPH_NODES[STOP_BY_ID[state.selectedToId].nodeId] : a;
        const midX = a.x * 0.65 + b.x * 0.35;
        const midY = Math.max(175, a.y * 0.65 + b.y * 0.35 + 18);
        this._targetCam = { x: midX, y: midY, zoom: isPortrait ? 1.25 : 1.75 };
      } else if (state.selectedFromId && state.selectedToId) {
        // Step 2 ("Tariff"): cleanly frame the full A -> B route!
        const a = GRAPH_NODES[STOP_BY_ID[state.selectedFromId].nodeId];
        const b = GRAPH_NODES[STOP_BY_ID[state.selectedToId].nodeId];
        const midX = (a.x + b.x) / 2;
        const midY = Math.max(175, (a.y + b.y) / 2 + 20);
        const span = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), 170);
        const zoom = isPortrait ? Math.max(0.82, Math.min(1.45, 340 / span)) : Math.max(1.35, Math.min(2.15, 440 / span));
        this._targetCam = { x: midX, y: midY, zoom };
      }
    }

    const k = 0.09;
    this.cam.x += (this._targetCam.x + this._panOffset.x - this.cam.x) * k;
    this.cam.y += (this._targetCam.y + this._panOffset.y - this.cam.y) * k;
    this.cam.zoom += (this._targetCam.zoom - this.cam.zoom) * k;
  }

  _drawBaseGeography(ctx, theme) {
    // Parks
    for (const park of MAP_FEATURES.parks) {
      ctx.beginPath();
      park.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = theme.park;
      ctx.fill();
      ctx.strokeStyle = theme.parkStroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Subtle Yandex Maps 2.5D building extrusion shadow + crisp roof
    ctx.fillStyle = theme.blockShadow;
    for (const [x, y, w, h] of BUILDINGS) {
      ctx.beginPath();
      ctx.roundRect(x + 2.2, y + 2.6, w, h, 3);
      ctx.fill();
    }
    ctx.fillStyle = theme.block;
    ctx.strokeStyle = theme.blockStroke;
    ctx.lineWidth = 0.8;
    for (const [x, y, w, h] of BUILDINGS) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 3);
      ctx.fill();
      ctx.stroke();
    }

    // Industrial zone
    const ind = MAP_FEATURES.industrialZone;
    ctx.fillStyle = theme.industrial;
    ctx.strokeStyle = theme.industrialStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(ind.x, ind.y, ind.w, ind.h, 6);
    ctx.fill();
    ctx.stroke();

    // Villages
    for (const v of MAP_FEATURES.villages) {
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.r, 0, Math.PI * 2);
      ctx.fillStyle = theme.villageFill;
      ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = theme.villageStroke;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // River
    ctx.save();
    ctx.beginPath();
    const rPts = MAP_FEATURES.river;
    ctx.moveTo(rPts[0][0], rPts[0][1]);
    for (let i = 1; i < rPts.length - 1; i++) {
      const xc = (rPts[i][0] + rPts[i + 1][0]) / 2;
      const yc = (rPts[i][1] + rPts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(rPts[i][0], rPts[i][1], xc, yc);
    }
    const last = rPts[rPts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = theme.riverBorder;
    ctx.lineWidth = 38;
    ctx.stroke();
    ctx.strokeStyle = theme.river;
    ctx.lineWidth = 34;
    ctx.stroke();
    ctx.restore();
  }

  _drawRoads(ctx, theme) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const [u, v, , roadClass] of GRAPH_EDGES) {
      const a = GRAPH_NODES[u];
      const b = GRAPH_NODES[v];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = roadClass === 'arterial' ? theme.roadArterialCasing : theme.roadCasing;
      ctx.lineWidth = roadClass === 'arterial' ? 12.5 : roadClass === 'bridge' ? 13.5 : 8.8;
      ctx.stroke();
    }

    for (const [u, v, , roadClass] of GRAPH_EDGES) {
      const a = GRAPH_NODES[u];
      const b = GRAPH_NODES[v];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle =
        roadClass === 'arterial'
          ? theme.roadArterial
          : roadClass === 'bridge'
            ? theme.roadBridge
            : roadClass === 'rural'
              ? theme.roadRural
              : theme.roadStreet;
      ctx.lineWidth = roadClass === 'arterial' ? 10 : roadClass === 'bridge' ? 10.5 : 6.8;
      ctx.stroke();
    }

    ctx.fillStyle = theme.streetLabel;
    ctx.font = '500 9.5px "Golos Text", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('пр. Ленина', 400, 178);
    ctx.fillText('ул. Советская', 400, 283);
    ctx.fillText('ул. Заводская', 445, 495);
    ctx.fillText('Берёзовское шоссе', 815, 175);
  }

  _drawPreviewRoute(ctx, nodes, theme) {
    ctx.save();
    ctx.beginPath();
    nodes.forEach((id, i) => {
      const n = GRAPH_NODES[id];
      if (i === 0) ctx.moveTo(n.x, n.y);
      else ctx.lineTo(n.x, n.y);
    });
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 9.5;
    ctx.stroke();
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.restore();
  }

  _drawVehicleTrajectories(ctx, sim, state, theme, nowMs) {
    for (const veh of sim.vehicles) {
      if (!veh.active) continue;
      const isFocused =
        this.mode === 'driver' ? veh.pool === state.focusedPool : state.userActiveOrder?.vehicleId === veh.id;

      if (veh.ghostPolyline && veh.ghostPolyline.length > 1) {
        const remainRatio = Math.max(0, (veh.ghostExpiresAt - nowMs) / 6500);
        ctx.save();
        ctx.globalAlpha = Math.min(0.68, remainRatio);
        ctx.beginPath();
        veh.ghostPolyline.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = theme.ghostRoute;
        ctx.lineWidth = isFocused ? 4.2 : 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      }

      const poly = sim.getVehicleRemainingPolyline(veh);
      if (poly.length < 2) continue;
      const hasOrders = veh.stopQueue.length > 0;

      ctx.save();
      ctx.beginPath();
      poly.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (isFocused && hasOrders) {
        ctx.strokeStyle = sim.timeMode === 'evening' ? 'rgba(0,0,0,0.65)' : 'rgba(255,255,255,0.94)';
        ctx.lineWidth = 10.5;
        ctx.stroke();
        ctx.strokeStyle = veh.meta.color;
        ctx.lineWidth = 6.2;
        ctx.stroke();
      } else if (hasOrders && this.mode === 'driver') {
        ctx.globalAlpha = 0.28;
        ctx.strokeStyle = veh.meta.color;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      } else if (isFocused && this.mode === 'driver') {
        ctx.globalAlpha = 0.22;
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = veh.meta.color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawPassengerWalkLine(ctx, fromStopId, nowMs) {
    const stop = STOP_BY_ID[fromStopId];
    if (!stop) return;
    const n = GRAPH_NODES[stop.nodeId];
    const userX = n.x - 24;
    const userY = n.y + 20;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(userX, userY);
    ctx.lineTo(n.x, n.y);
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.setLineDash([]);

    const halo = 9 + Math.sin(nowMs / 350) * 1.8;
    ctx.beginPath();
    ctx.arc(userX, userY, halo, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.2)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(userX, userY, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = '#2563EB';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _drawVirtualStops(ctx, sim, state, theme, nowMs) {
    const focusedVeh = sim.getVehicle(state.focusedPool);
    const queueIndexByNode = {};
    if (focusedVeh) {
      focusedVeh.stopQueue.forEach((t, idx) => {
        if (!queueIndexByNode[t.nodeId]) {
          queueIndexByNode[t.nodeId] = { idx: idx + 1, type: t.type };
        }
      });
    }

    for (const stop of VIRTUAL_STOPS) {
      const n = GRAPH_NODES[stop.nodeId];
      const isFrom = state.selectedFromId === stop.id;
      const isTo = state.selectedToId === stop.id;
      const isHovered = this.hoveredStopId === stop.id;
      const qInfo = this.mode === 'driver' ? queueIndexByNode[stop.nodeId] : null;

      if (qInfo) {
        const pulse = 13.5 + Math.sin(nowMs / 280) * 2;
        ctx.beginPath();
        ctx.arc(n.x, n.y, pulse, 0, Math.PI * 2);
        ctx.fillStyle = `${focusedVeh.meta.color}24`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(n.x, n.y, 9.5, 0, Math.PI * 2);
        ctx.fillStyle = '#21201F';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 10px "Golos Text", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(qInfo.idx), n.x, n.y + 0.5);
      } else if (isFrom || isTo) {
        // Authentic Yandex Go pin lollipop!
        ctx.beginPath();
        ctx.arc(n.x, n.y, 9.5, 0, Math.PI * 2);
        ctx.fillStyle = isFrom ? '#21201F' : '#E54D2E';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(n.x, n.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      } else {
        const r = isHovered ? 6.5 : 4.2;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = theme.stopBg;
        ctx.fill();
        ctx.strokeStyle = stop.zone === 'village' ? '#129665' : theme.stopStroke;
        ctx.lineWidth = isHovered ? 2.2 : 1.6;
        ctx.stroke();
      }

      // Floating Yandex Go pin badge for From/To on Passenger map
      if (this.mode === 'passenger' && (isFrom || isTo)) {
        const pillText = isFrom ? `${stop.shortName} · ${stop.walkMins} мин` : stop.shortName;
        ctx.save();
        ctx.font = '600 10.5px "Golos Text", sans-serif';
        const tw = ctx.measureText(pillText).width;
        const bw = tw + 14;
        const bh = 20;
        const bx = n.x - bw / 2;
        const by = n.y - 34;

        ctx.shadowColor = 'rgba(33, 32, 31, 0.16)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = isFrom ? '#21201F' : '#FFFFFF';
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 10);
        ctx.fill();
        ctx.shadowColor = 'transparent';

        ctx.fillStyle = isFrom ? '#FFFFFF' : '#21201F';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, n.x, by + bh / 2 + 0.5);
        ctx.restore();
      } else if (this.mode === 'driver' || isHovered || stop.zone === 'village') {
        ctx.save();
        ctx.font =
          isFrom || isTo || qInfo || isHovered
            ? '600 11px "Golos Text", sans-serif'
            : '500 10px "Golos Text", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const ly = n.y - (qInfo || isFrom || isTo ? 13 : 8);
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = theme.stopTextHalo;
        ctx.lineJoin = 'round';
        ctx.strokeText(stop.shortName, n.x, ly);
        ctx.fillStyle = theme.stopText;
        ctx.fillText(stop.shortName, n.x, ly);
        ctx.restore();
      }
    }
  }

  _drawVehicles(ctx, sim, state) {
    for (const veh of sim.vehicles) {
      if (!veh.active) continue;
      const isFocused =
        this.mode === 'driver' ? veh.pool === state.focusedPool : state.userActiveOrder?.vehicleId === veh.id;

      ctx.save();
      ctx.translate(veh.x, veh.y);

      if (isFocused) {
        ctx.beginPath();
        ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 2;
        ctx.fill();
        ctx.shadowColor = 'transparent';

        ctx.rotate(veh.angle);
        ctx.beginPath();
        ctx.moveTo(9.5, 0);
        ctx.lineTo(-6, -6.5);
        ctx.lineTo(-3, 0);
        ctx.lineTo(-6, 6.5);
        ctx.closePath();
        ctx.fillStyle = veh.meta.color;
        ctx.fill();
      } else {
        ctx.rotate(veh.angle);
        const len = veh.pool === 'C' ? 18 : 22;
        const wid = veh.pool === 'C' ? 10 : 11;
        ctx.fillStyle = veh.meta.color;
        ctx.beginPath();
        ctx.roundRect(-len / 2, -wid / 2, len, wid, 4);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.restore();
    }
  }
}
