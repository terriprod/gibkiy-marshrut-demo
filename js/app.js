/**
 * Controller for "Гибкий маршрут РФ"
 * Authentic 3-Step Yandex Go Passenger Flow (Addresses -> Tariff & Pay -> Active Ride)
 * + Full-Bleed Yandex Pro Driver Navigator + Touch Pan + Mobile Role Switching
 */

import { VIRTUAL_STOPS, STOP_BY_ID, findShortestPath } from './cityGraph.js';
import { DRTSimulation, CHANNEL_META } from './drtEngine.js';
import { MapRenderer } from './mapRenderer.js';

const MANEUVER_SVGS = {
  straight: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M12 5l-5 5M12 5l5 5"/></svg>',
  left: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M16 19v-6a4 4 0 0 0-4-4H5M5 9l4-4M5 9l4 4"/></svg>',
  right: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 19v-6a4 4 0 0 1 4-4h7M19 9l-4-4M19 9l-4 4"/></svg>',
  uturn: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 19V9a4 4 0 0 0-8 0v8M9 17l-3-3M9 17l3-3"/></svg>',
  flag: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="9"/></svg>',
  stop: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>',
  radar: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/></svg>',
  pause: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
};

const ICON_PAUSE = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2.2" y="1.8" width="2.6" height="8.4" rx="0.8"/><rect x="7.2" y="1.8" width="2.6" height="8.4" rx="0.8"/></svg>';
const ICON_PLAY = '<svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 2l7 4-7 4V2z"/></svg>';

class DemoApp {
  constructor() {
    this.state = {
      selectedFromId: 'north',
      selectedToId: 'center',
      fareType: 'regular',
      paxCount: 1,
      paxStep: 'address', // 'address' | 'tariff' | 'active'
      activeChannel: 'app',
      focusedPool: 'A',
      followCamera: false,
      userActiveOrder: null,
      previewPathNodes: [],
      mapClickMode: 'to'
    };

    this.sim = new DRTSimulation((eventType, payload) => this.handleSimEvent(eventType, payload));
    this.driverRenderer = new MapRenderer(document.getElementById('driver-map-canvas'), 'driver');
    this.paxRenderer = new MapRenderer(document.getElementById('pax-map-canvas'), 'passenger');

    this._cacheDOM();
    this._populateStopSelects();
    this._bindEvents();
    this._bindMapPointerGestures(this.dom.paxCanvas, this.paxRenderer);
    this._bindMapPointerGestures(this.dom.driverCanvas, this.driverRenderer);
    this._recomputeEstimate();
    this._syncUI();

    this._lastTs = performance.now();
    requestAnimationFrame((ts) => this._loop(ts));
  }

  _cacheDOM() {
    this.dom = {
      // Desktop topbar & stats dialog
      kpiSavingsShort: document.getElementById('kpi-savings-short'),
      mKpiShort: document.getElementById('m-kpi-short'),
      kpiWait: document.getElementById('kpi-wait'),
      kpiCorp: document.getElementById('kpi-corp'),
      kpiSavings: document.getElementById('kpi-savings'),
      kpiGlonass: document.getElementById('kpi-glonass'),
      statsDialog: document.getElementById('stats-dialog'),
      btnOpenStats: document.getElementById('btn-open-stats'),
      btnMobileStats: document.getElementById('btn-mobile-stats'),
      dispatchLogList: document.getElementById('dispatch-log-list'),

      phoneTime: document.getElementById('phone-time'),
      btnModeDay: document.getElementById('btn-mode-day'),
      btnModeEvening: document.getElementById('btn-mode-evening'),
      btnMobileTheme: document.getElementById('btn-mobile-theme'),
      btnSpeed: document.getElementById('btn-speed'),
      btnPause: document.getElementById('btn-pause'),
      btnReset: document.getElementById('btn-reset'),

      scConcurrent: document.getElementById('sc-concurrent'),
      scSenior: document.getElementById('sc-senior'),
      scVillage: document.getElementById('sc-village'),
      btnAutoSim: document.getElementById('btn-auto-sim'),
      btnMobileSim: document.getElementById('btn-mobile-sim'),
      simPlayLabel: document.getElementById('sim-play-label'),
      mSimLabel: document.getElementById('m-sim-label'),
      simStepCaption: document.getElementById('sim-step-caption'),
      mobileSimBanner: document.getElementById('mobile-sim-banner'),

      // Mobile role switching
      workspace: document.getElementById('workspace'),
      mobileRoleBtns: Array.from(document.querySelectorAll('.m-role-btn')),
      mDriverBadge: document.getElementById('m-driver-badge'),

      // Passenger steps
      paxCanvas: document.getElementById('pax-map-canvas'),
      paxStepAddress: document.getElementById('pax-step-address'),
      paxStepTariff: document.getElementById('pax-step-tariff'),
      paxActiveRide: document.getElementById('pax-active-ride'),
      selectFrom: document.getElementById('select-from'),
      selectTo: document.getElementById('select-to'),
      btnSwap: document.getElementById('btn-swap-stops'),
      quickDestBtns: Array.from(document.querySelectorAll('.y-qchip')),
      btnNextTariff: document.getElementById('btn-next-tariff'),
      step1EtaPreview: document.getElementById('step1-eta-preview'),
      btnBackAddress: document.getElementById('btn-back-address'),
      step2RouteTitle: document.getElementById('step2-route-title'),

      fareRegular: document.getElementById('fare-regular'),
      fareSocial: document.getElementById('fare-social'),
      btnPaxMinus: document.getElementById('btn-pax-minus'),
      btnPaxPlus: document.getElementById('btn-pax-plus'),
      paxCountVal: document.getElementById('pax-count-val'),
      estWalkChip: document.getElementById('est-walk-chip'),
      poolPreviewCard: document.getElementById('pool-preview-card'),
      estPoolBadge: document.getElementById('est-pool-badge'),
      estReason: document.getElementById('est-reason'),
      btnOrderRide: document.getElementById('btn-order-ride'),
      ctaLabel: document.getElementById('cta-label'),
      ctaPrice: document.getElementById('cta-price'),

      // Active ride
      activeStatusPill: document.getElementById('active-status-pill'),
      activeEtaBig: document.getElementById('active-eta-big'),
      activePoolBadge: document.getElementById('active-pool-badge'),
      activeVehModel: document.getElementById('active-veh-model'),
      activeVehDriver: document.getElementById('active-veh-driver'),
      activeVehPlate: document.getElementById('active-veh-plate'),
      activeFromName: document.getElementById('active-from-name'),
      activeToName: document.getElementById('active-to-name'),
      activeWalkHint: document.getElementById('active-walk-hint'),
      activeFareBadge: document.getElementById('active-fare-badge'),
      activeGlonassStrip: document.getElementById('active-glonass-strip'),
      activeGlonassText: document.getElementById('active-glonass-text'),
      btnAddAnotherOrder: document.getElementById('btn-add-another-order'),
      btnJumpDriver: document.getElementById('btn-jump-driver'),
      btnBackToBuilder: document.getElementById('btn-back-to-builder'),

      // Channels
      channelTabs: Array.from(document.querySelectorAll('.ch-btn')),
      mobileChannelTabs: Array.from(document.querySelectorAll('.mch-btn')),
      panelApp: document.getElementById('panel-channel-app'),
      panelPhone: document.getElementById('panel-channel-phone'),
      panelButton: document.getElementById('panel-channel-button'),
      btnSubmitIvr: document.getElementById('btn-submit-ivr'),
      btnPressFap: document.getElementById('btn-press-fap'),

      // Driver navigator
      poolTabs: Array.from(document.querySelectorAll('.pool-btn')),
      countPoolA: document.getElementById('count-pool-A'),
      countPoolB: document.getElementById('count-pool-B'),
      countPoolC: document.getElementById('count-pool-C'),
      driverCanvas: document.getElementById('driver-map-canvas'),
      btnFollowCam: document.getElementById('btn-follow-cam'),
      btnDrvReroute: document.getElementById('btn-drv-reroute'),
      navArrow: document.getElementById('nav-arrow'),
      navDist: document.getElementById('nav-dist'),
      navInstr: document.getElementById('nav-instr'),
      navNextLabel: document.getElementById('nav-next-label'),
      navNextEta: document.getElementById('nav-next-eta'),
      rerouteToast: document.getElementById('reroute-toast'),
      rerouteToastTitle: document.getElementById('reroute-toast-title'),
      rerouteToastSub: document.getElementById('reroute-toast-sub'),
      drvVehicleName: document.getElementById('drv-vehicle-name'),
      drvVehicleMeta: document.getElementById('drv-vehicle-meta'),
      drvStopQueue: document.getElementById('drv-stop-queue'),
      drvVerified: document.getElementById('drv-verified'),
      tachoText: document.getElementById('tacho-text')
    };
  }

  _populateStopSelects() {
    const build = (sel) => {
      sel.innerHTML = '';
      for (const stop of VIRTUAL_STOPS) {
        const opt = document.createElement('option');
        opt.value = stop.id;
        opt.textContent = stop.name;
        sel.appendChild(opt);
      }
    };
    build(this.dom.selectFrom);
    build(this.dom.selectTo);
    this.dom.selectFrom.value = this.state.selectedFromId;
    this.dom.selectTo.value = this.state.selectedToId;
  }

  _setMobileView(view) {
    this.dom.workspace.dataset.mobileView = view;
    this.dom.mobileRoleBtns.forEach(btn => {
      const active = btn.dataset.mview === view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (view === 'driver') {
      this.dom.mDriverBadge.hidden = true;
      this.driverRenderer.resetPan();
    } else {
      this.paxRenderer.resetPan();
    }
  }

  _setPaxStep(step) {
    this.state.paxStep = step;
    this.dom.paxStepAddress.hidden = step !== 'address';
    this.dom.paxStepTariff.hidden = step !== 'tariff';
    this.dom.paxActiveRide.hidden = step !== 'active';
    this.paxRenderer.resetPan();
    if (step !== 'active') {
      this._recomputeEstimate();
    }
  }

  _switchChannel(ch) {
    this.state.activeChannel = ch;
    this.dom.channelTabs.forEach(t => {
      const active = t.dataset.channel === ch;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    this.dom.mobileChannelTabs.forEach(t => {
      const active = t.dataset.channel === ch;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    this.dom.panelApp.hidden = ch !== 'app';
    this.dom.panelPhone.hidden = ch !== 'phone';
    this.dom.panelButton.hidden = ch !== 'button';
  }

  _setTimeMode(mode) {
    document.body.dataset.theme = mode;
    this.dom.btnModeDay.classList.toggle('is-active', mode === 'day');
    this.dom.btnModeEvening.classList.toggle('is-active', mode === 'evening');
    this.dom.btnMobileTheme.textContent = mode === 'day' ? 'Вечер' : 'День';
    this.sim.setTimeMode(mode);
    if (mode === 'evening' && this.state.focusedPool === 'A') {
      this._focusPool('B');
    }
    this._recomputeEstimate();
    this._syncUI();
  }

  _bindEvents() {
    const openStats = () => {
      this._syncLog();
      this.dom.statsDialog.showModal();
    };
    this.dom.btnOpenStats.addEventListener('click', openStats);
    this.dom.btnMobileStats.addEventListener('click', openStats);

    // Mobile role switcher (Пассажир | Водитель)
    this.dom.mobileRoleBtns.forEach(btn => {
      btn.addEventListener('click', () => this._setMobileView(btn.dataset.mview));
    });
    this.dom.btnJumpDriver.addEventListener('click', () => this._setMobileView('driver'));

    // Step 1: Addresses & Quick Chips
    this.dom.selectFrom.addEventListener('change', () => {
      this.state.selectedFromId = this.dom.selectFrom.value;
      if (this.state.selectedFromId === this.state.selectedToId) {
        this.state.selectedToId = VIRTUAL_STOPS.find(s => s.id !== this.state.selectedFromId).id;
        this.dom.selectTo.value = this.state.selectedToId;
      }
      this.paxRenderer.resetPan();
      this._recomputeEstimate();
    });

    this.dom.selectTo.addEventListener('change', () => {
      this.state.selectedToId = this.dom.selectTo.value;
      if (this.state.selectedToId === this.state.selectedFromId) {
        this.state.selectedFromId = VIRTUAL_STOPS.find(s => s.id !== this.state.selectedToId).id;
        this.dom.selectFrom.value = this.state.selectedFromId;
      }
      this.paxRenderer.resetPan();
      this._recomputeEstimate();
    });

    this.dom.btnSwap.addEventListener('click', () => {
      const tmp = this.state.selectedFromId;
      this.state.selectedFromId = this.state.selectedToId;
      this.state.selectedToId = tmp;
      this.dom.selectFrom.value = this.state.selectedFromId;
      this.dom.selectTo.value = this.state.selectedToId;
      this.paxRenderer.resetPan();
      this._recomputeEstimate();
    });

    this.dom.quickDestBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const dest = btn.dataset.dest;
        if (dest === this.state.selectedFromId) {
          this.state.selectedFromId = VIRTUAL_STOPS.find(s => s.id !== dest).id;
          this.dom.selectFrom.value = this.state.selectedFromId;
        }
        this.state.selectedToId = dest;
        this.dom.selectTo.value = dest;
        this._recomputeEstimate();
        this._setPaxStep('tariff');
      });
    });

    this.dom.btnNextTariff.addEventListener('click', () => this._setPaxStep('tariff'));
    this.dom.btnBackAddress.addEventListener('click', () => this._setPaxStep('address'));

    // Step 2: Tariff & Payment
    [this.dom.fareRegular, this.dom.fareSocial].forEach(btn => {
      btn.addEventListener('click', () => {
        this.state.fareType = btn.dataset.fare;
        this.dom.fareRegular.classList.toggle('is-selected', this.state.fareType === 'regular');
        this.dom.fareRegular.setAttribute('aria-pressed', String(this.state.fareType === 'regular'));
        this.dom.fareSocial.classList.toggle('is-selected', this.state.fareType === 'social');
        this.dom.fareSocial.setAttribute('aria-pressed', String(this.state.fareType === 'social'));
        this._recomputeEstimate();
      });
    });

    this.dom.btnPaxMinus.addEventListener('click', () => {
      if (this.state.paxCount > 1) {
        this.state.paxCount -= 1;
        this.dom.paxCountVal.textContent = String(this.state.paxCount);
        this._recomputeEstimate();
      }
    });

    this.dom.btnPaxPlus.addEventListener('click', () => {
      if (this.state.paxCount < 4) {
        this.state.paxCount += 1;
        this.dom.paxCountVal.textContent = String(this.state.paxCount);
        this._recomputeEstimate();
      }
    });

    this.dom.btnOrderRide.addEventListener('click', () => {
      const order = this.sim.createOrder({
        fromStopId: this.state.selectedFromId,
        toStopId: this.state.selectedToId,
        paxCount: this.state.paxCount,
        fareType: this.state.fareType,
        channel: 'app',
        passengerName: 'Вы',
        isUserOrder: true
      });
      if (order) {
        this.state.userActiveOrder = order;
        this.state.previewPathNodes = [];
        this._focusPool(order.pool);
        this._setPaxStep('active');
        if (this.dom.workspace.dataset.mobileView === 'passenger') {
          this.dom.mDriverBadge.hidden = false;
        }
        this._syncUI();
      }
    });

    // Step 3: Active Ride actions
    const triggerReroute = () => {
      const ord = this.sim.triggerConcurrentRerouteDemo(this.state.focusedPool);
      if (ord) {
        this._focusPool(ord.pool);
        if (this.dom.workspace.dataset.mobileView === 'passenger') {
          this.dom.mDriverBadge.hidden = false;
        }
      }
      this._syncUI();
    };
    this.dom.btnAddAnotherOrder.addEventListener('click', triggerReroute);
    this.dom.btnDrvReroute.addEventListener('click', triggerReroute);
    this.dom.scConcurrent.addEventListener('click', triggerReroute);

    this.dom.btnBackToBuilder.addEventListener('click', () => {
      this._setPaxStep('address');
    });

    // Omnichannel tabs
    this.dom.channelTabs.forEach(tab => tab.addEventListener('click', () => this._switchChannel(tab.dataset.channel)));
    this.dom.mobileChannelTabs.forEach(tab => tab.addEventListener('click', () => this._switchChannel(tab.dataset.channel)));

    this.dom.btnSubmitIvr.addEventListener('click', () => {
      const ord = this.sim.triggerSeniorPhoneCallDemo();
      if (ord) {
        this.state.userActiveOrder = ord;
        this._focusPool(ord.pool);
        this._switchChannel('app');
        this._setPaxStep('active');
        this.dom.mDriverBadge.hidden = false;
        this._syncUI();
      }
    });

    this.dom.btnPressFap.addEventListener('click', () => {
      const ord = this.sim.triggerRuralFapButtonDemo();
      if (ord) {
        this.state.userActiveOrder = ord;
        this._focusPool(ord.pool);
        this._switchChannel('app');
        this._setPaxStep('active');
        this.dom.mDriverBadge.hidden = false;
        this._syncUI();
      }
    });

    this.dom.scSenior.addEventListener('click', () => {
      const ord = this.sim.triggerSeniorPhoneCallDemo();
      if (ord) this._focusPool(ord.pool);
      this._syncUI();
    });

    this.dom.scVillage.addEventListener('click', () => {
      const ord = this.sim.triggerRuralFapButtonDemo();
      if (ord) this._focusPool(ord.pool);
      this._syncUI();
    });

    // Auto-Simulation (Desktop + Mobile buttons)
    this._autoSimTimers = [];
    this._autoSimRunning = false;
    const toggleSim = () => (this._autoSimRunning ? this._stopAutoSim() : this._startAutoSim());
    this.dom.btnAutoSim.addEventListener('click', toggleSim);
    this.dom.btnMobileSim.addEventListener('click', toggleSim);

    // Day / Evening theme switchers
    this.dom.btnModeDay.addEventListener('click', () => this._setTimeMode('day'));
    this.dom.btnModeEvening.addEventListener('click', () => this._setTimeMode('evening'));
    this.dom.btnMobileTheme.addEventListener('click', () => {
      this._setTimeMode(this.sim.timeMode === 'day' ? 'evening' : 'day');
    });

    this.dom.btnSpeed.addEventListener('click', () => {
      this.sim.speedMultiplier = this.sim.speedMultiplier === 1 ? 2 : 1;
      this.dom.btnSpeed.textContent = `${this.sim.speedMultiplier}×`;
    });

    this.dom.btnPause.addEventListener('click', () => {
      this.sim.paused = !this.sim.paused;
      this.dom.btnPause.innerHTML = this.sim.paused ? ICON_PLAY : ICON_PAUSE;
    });

    this.dom.btnReset.addEventListener('click', () => {
      this._stopAutoSim();
      this.sim = new DRTSimulation((eventType, payload) => this.handleSimEvent(eventType, payload));
      this._setTimeMode('day');
      this.dom.btnSpeed.textContent = '1×';
      this.dom.btnPause.innerHTML = ICON_PAUSE;
      this.state.userActiveOrder = null;
      this._switchChannel('app');
      this._setPaxStep('address');
      this._focusPool('A');
      this._syncUI();
    });

    this.dom.poolTabs.forEach(tab => tab.addEventListener('click', () => this._focusPool(tab.dataset.pool)));

    this.dom.btnFollowCam.addEventListener('click', () => {
      this.state.followCamera = !this.state.followCamera;
      this.driverRenderer.resetPan();
      this.dom.btnFollowCam.setAttribute('aria-pressed', String(this.state.followCamera));
    });
  }

  /**
   * Smooth touch/mouse drag panning + tap-to-pick-stop on both Yandex Maps canvases!
   */
  _bindMapPointerGestures(canvas, renderer) {
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.hypot(dx, dy) > 4) moved = true;
        if (moved) {
          renderer.panByScreenDelta(dx, dy);
        }
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        const hit = renderer.findStopAtScreenPoint(e.clientX - rect.left, e.clientY - rect.top);
        renderer.hoveredStopId = hit ? hit.id : null;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
      }
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        const hit = renderer.findStopAtScreenPoint(e.clientX - rect.left, e.clientY - rect.top);
        if (hit) {
          this._handleMapStopTap(hit);
        }
      }
    };

    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', () => { dragging = false; });
  }

  _handleMapStopTap(hit) {
    if (this.state.activeChannel !== 'app') {
      this._switchChannel('app');
    }
    if (this.state.paxStep === 'active') {
      this._setPaxStep('address');
    }

    if (this.state.mapClickMode === 'from') {
      this.state.selectedFromId = hit.id;
      if (this.state.selectedFromId === this.state.selectedToId) {
        this.state.selectedToId = VIRTUAL_STOPS.find(s => s.id !== hit.id).id;
      }
      this.state.mapClickMode = 'to';
    } else {
      if (hit.id !== this.state.selectedFromId) {
        this.state.selectedToId = hit.id;
      }
      this.state.mapClickMode = 'from';
    }
    this.dom.selectFrom.value = this.state.selectedFromId;
    this.dom.selectTo.value = this.state.selectedToId;
    this._recomputeEstimate();
  }

  _setStepCaption(text) {
    const empty = !text;
    this.dom.simStepCaption.hidden = empty;
    this.dom.simStepCaption.textContent = text || '';
    this.dom.mobileSimBanner.hidden = empty;
    this.dom.mobileSimBanner.textContent = text || '';
  }

  _stopAutoSim() {
    this._autoSimTimers.forEach((id) => clearTimeout(id));
    this._autoSimTimers = [];
    this._autoSimRunning = false;
    this.dom.btnAutoSim.classList.remove('is-running');
    this.dom.btnMobileSim.classList.remove('is-running');
    this.dom.simPlayLabel.textContent = 'Симуляция';
    this.dom.mSimLabel.textContent = 'Демо';
    this._setStepCaption('');
  }

  _startAutoSim() {
    this._stopAutoSim();
    this.sim = new DRTSimulation((eventType, payload) => this.handleSimEvent(eventType, payload));
    this.sim.speedMultiplier = 1;
    this.dom.btnSpeed.textContent = '1×';
    this.dom.btnPause.innerHTML = ICON_PAUSE;
    if (this.dom.statsDialog.open) this.dom.statsDialog.close();
    this._setTimeMode('day');

    this.state.userActiveOrder = null;
    this.state.selectedFromId = 'north';
    this.state.selectedToId = 'center';
    this.state.fareType = 'regular';
    this.state.paxCount = 1;
    this.dom.selectFrom.value = 'north';
    this.dom.selectTo.value = 'center';
    this.dom.paxCountVal.textContent = '1';
    this.dom.fareRegular.classList.add('is-selected');
    this.dom.fareSocial.classList.remove('is-selected');
    this._switchChannel('app');
    this._setMobileView('passenger');
    this._setPaxStep('address');
    this._focusPool('A');
    this._recomputeEstimate();
    this._syncUI();

    this._autoSimRunning = true;
    this.dom.btnAutoSim.classList.add('is-running');
    this.dom.btnMobileSim.classList.add('is-running');
    this.dom.simPlayLabel.textContent = 'Стоп';
    this.dom.mSimLabel.textContent = 'Стоп';

    const schedule = (ms, fn) => {
      const id = setTimeout(() => {
        if (!this._autoSimRunning) return;
        fn();
      }, ms);
      this._autoSimTimers.push(id);
    };

    // 1. Passenger chooses route -> Tariff -> Order
    this._setStepCaption('1 / 5 · Выбор адреса и тарифа в Go');
    schedule(1600, () => this._setPaxStep('tariff'));
    schedule(3400, () => this.dom.btnOrderRide.click());

    // 2. Switch mobile to Driver View & trigger live trajectory reroute!
    schedule(6800, () => {
      this._setStepCaption('2 / 5 · Водитель: автоматическое перестроение');
      this._setMobileView('driver');
    });
    schedule(8200, () => this.dom.scConcurrent.click());

    // 3. Senior 60+ voice call 8-800 (Social card 0 RUB)
    schedule(14200, () => {
      this._setStepCaption('3 / 5 · Голосовой заказ 8-800 (60+, 0 ₽)');
      this._setMobileView('passenger');
      this._switchChannel('phone');
    });
    schedule(16600, () => this.dom.btnSubmitIvr.click());

    // 4. Rural FAP button -> FGIS Taxi
    schedule(21200, () => {
      this._setStepCaption('4 / 5 · Кнопка ФАП в селе → ФГИС «Такси»');
      this._switchChannel('button');
    });
    schedule(23400, () => {
      this.dom.btnPressFap.click();
    });
    schedule(25200, () => this._setMobileView('driver'));

    // 5. Evening dark mode (20:30) + summary
    schedule(29800, () => {
      this._setStepCaption('5 / 5 · Вечерний режим 20:30 (Пул Б + Такси)');
      this._setTimeMode('evening');
    });
    schedule(31800, () => {
      const ord = this.sim.triggerConcurrentRerouteDemo('B');
      if (ord) this._focusPool(ord.pool);
      this._syncUI();
    });
    schedule(35400, () => {
      this._syncLog();
      if (!this.dom.statsDialog.open) this.dom.statsDialog.showModal();
    });
    schedule(39600, () => {
      if (this.dom.statsDialog.open) this.dom.statsDialog.close();
      this._setMobileView('passenger');
      this._stopAutoSim();
    });
  }

  _focusPool(poolId) {
    this.state.focusedPool = poolId;
    this.dom.poolTabs.forEach(t => {
      const active = t.dataset.pool === poolId;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    this._syncDriverPanel();
  }

  _recomputeEstimate() {
    const est = this.sim.estimateRequest({
      fromStopId: this.state.selectedFromId,
      toStopId: this.state.selectedToId,
      paxCount: this.state.paxCount,
      fareType: this.state.fareType
    });
    if (!est) return;

    if (this.state.paxStep !== 'active') {
      const fromNode = STOP_BY_ID[this.state.selectedFromId].nodeId;
      const toNode = STOP_BY_ID[this.state.selectedToId].nodeId;
      this.state.previewPathNodes = findShortestPath(fromNode, toNode).nodes;
    }

    const fromName = STOP_BY_ID[this.state.selectedFromId].shortName;
    const toName = STOP_BY_ID[this.state.selectedToId].shortName;
    const totalPrice = est.passengerPrice * this.state.paxCount;

    this.dom.step1EtaPreview.textContent = `~${est.tripMins} мин`;
    this.dom.step2RouteTitle.textContent = `${fromName} → ${toName}`;
    this.dom.estWalkChip.textContent = `${est.walkMeters} м до вирт. остановки · ${est.tripKm} км`;

    this.dom.quickDestBtns.forEach(b => {
      b.classList.toggle('is-active', b.dataset.dest === this.state.selectedToId);
    });

    this.dom.poolPreviewCard.dataset.pool = est.pool;
    this.dom.estPoolBadge.textContent = `${est.poolMeta.short} · ${est.poolMeta.model}`;
    this.dom.estReason.textContent =
      est.pool === 'C'
        ? `ФГИС «Такси» по цене автобуса · ~${est.waitMins} мин`
        : `${est.poolMeta.owner} · подача ~${est.waitMins} мин`;

    this.dom.ctaLabel.textContent = this.state.fareType === 'social' ? 'Заказать по соцкарте' : 'Заказать';
    this.dom.ctaPrice.textContent = this.state.fareType === 'social' ? '0 ₽' : `${totalPrice} ₽`;
  }

  handleSimEvent(type) {
    if (type === 'order_dispatched' || type === 'passenger_boarded' || type === 'order_completed' || type === 'mode_change') {
      this._syncUI();
      if (this.state.paxStep !== 'active') {
        this._recomputeEstimate();
      }
    }
  }

  _syncUI() {
    const s = this.sim.stats;
    const pctSaved = Math.round(((s.fixedBudgetCost - s.drtBudgetCost) / s.fixedBudgetCost) * 100);
    this.dom.kpiSavingsShort.textContent = `−${pctSaved}%`;
    this.dom.mKpiShort.textContent = `−${pctSaved}%`;
    this.dom.kpiWait.textContent = `${s.avgWaitMin.toFixed(1)} мин`;
    this.dom.kpiCorp.textContent = this.sim.timeMode === 'day' ? `${s.corpUtilPct}%` : 'Смена завода';
    this.dom.kpiSavings.textContent = `−${pctSaved}% (${s.savedRubles.toLocaleString('ru-RU')} ₽)`;
    this.dom.kpiGlonass.textContent = `${s.validatedGlonass} поездок`;

    this.dom.phoneTime.textContent = this.sim.getClockString();

    this.dom.countPoolA.textContent = String(this.sim.getVehicle('A').stopQueue.length);
    this.dom.countPoolB.textContent = String(this.sim.getVehicle('B').stopQueue.length);
    this.dom.countPoolC.textContent = String(this.sim.getVehicle('C').stopQueue.length);

    this._syncActiveRidePanel();
    this._syncDriverPanel();
    if (this.dom.statsDialog.open) {
      this._syncLog();
    }
  }

  _syncActiveRidePanel() {
    const ord = this.state.userActiveOrder;
    if (!ord || this.state.paxStep !== 'active') return;
    const veh = this.sim.vehicles.find(v => v.id === ord.vehicleId);
    if (!veh) return;

    const fromStop = STOP_BY_ID[ord.fromStopId];
    this.dom.activePoolBadge.textContent = veh.meta.short;
    this.dom.activePoolBadge.style.background = veh.meta.color;
    this.dom.activeVehModel.textContent = veh.meta.model;
    this.dom.activeVehDriver.textContent = `${veh.meta.driver} · ${veh.meta.owner}`;

    const [pNum, pReg] = veh.meta.plate.split(/(?=\s\d{2}$)/);
    this.dom.activeVehPlate.innerHTML = `<span class="plate-num">${pNum.trim()}</span><span class="plate-reg">${(pReg || '52').trim()}</span>`;

    this.dom.activeFromName.textContent = fromStop.shortName;
    this.dom.activeToName.textContent = STOP_BY_ID[ord.toStopId].shortName;
    this.dom.activeWalkHint.textContent = `${fromStop.walkMeters} м пешком`;
    this.dom.activeFareBadge.textContent = ord.fareType === 'social' ? '0 ₽ · Соцкарта' : `${ord.passengerPrice} ₽`;

    if (ord.status === 'approaching') {
      this.dom.activeEtaBig.textContent = `Через ${ord.etaMins} мин`;
      this.dom.activeStatusPill.textContent = 'Водитель перестроил маршрут к вам';
      this.dom.activeGlonassStrip.classList.remove('is-verified');
      this.dom.activeGlonassText.textContent = 'Ожидание валидации на остановке (ЭРА-ГЛОНАСС)';
    } else if (ord.status === 'onboard') {
      this.dom.activeEtaBig.textContent = `${ord.etaMins} мин в пути`;
      this.dom.activeStatusPill.textContent = 'Посадка подтверждена';
      this.dom.activeGlonassStrip.classList.add('is-verified');
      this.dom.activeGlonassText.textContent = 'Валидатор совпал с GPS ЭРА-ГЛОНАСС';
    } else {
      this.dom.activeEtaBig.textContent = 'Вы на месте';
      this.dom.activeStatusPill.textContent = `Экономия бюджета: +${ord.budgetSaved} ₽`;
      this.dom.activeGlonassStrip.classList.add('is-verified');
      this.dom.activeGlonassText.textContent = 'Поездка закрыта и учтена в системе';
    }
  }

  _syncDriverPanel() {
    const veh = this.sim.getVehicle(this.state.focusedPool);
    if (!veh) return;

    const hud = this.sim.getNavigatorHUD(veh);
    const arrowKey = MANEUVER_SVGS[hud.icon] ? hud.icon : 'straight';
    if (this._lastArrowKey !== arrowKey) {
      this._lastArrowKey = arrowKey;
      this.dom.navArrow.innerHTML = MANEUVER_SVGS[arrowKey];
    }
    this.dom.navDist.textContent = hud.distanceMeters > 0 ? `${hud.distanceMeters} м` : hud.streetName;
    this.dom.navInstr.textContent = hud.instruction;

    if (hud.nextStopEtaMins > 0) {
      this.dom.navNextLabel.textContent = hud.nextStopName;
      this.dom.navNextEta.textContent = `${hud.nextStopEtaMins} мин`;
    } else {
      this.dom.navNextLabel.textContent = 'Статус';
      this.dom.navNextEta.textContent = veh.active ? 'На линии' : 'Окно закрыто';
    }

    if (veh.rerouteBanner) {
      this.dom.rerouteToast.hidden = false;
      this.dom.rerouteToastTitle.textContent = veh.rerouteBanner.title;
      this.dom.rerouteToastSub.textContent = veh.rerouteBanner.subtitle;
    } else {
      this.dom.rerouteToast.hidden = true;
    }

    const onboardPax = veh.onboard.reduce((sum, o) => sum + o.paxCount, 0);
    this.dom.drvVehicleName.textContent = veh.meta.model;
    this.dom.drvVehicleMeta.textContent = `${veh.meta.plate} · ${veh.meta.owner} · ${onboardPax} / ${veh.meta.capacity} мест`;

    if (veh.stopQueue.length === 0) {
      this.dom.drvStopQueue.innerHTML = `<span class="dock-empty">${
        veh.active ? 'Свободен на линии — ожидание заявок' : 'Дневное окно (09:00–16:00) завершено'
      }</span>`;
    } else {
      this.dom.drvStopQueue.innerHTML = veh.stopQueue
        .slice(0, 4)
        .map((t, i) => {
          const ch = CHANNEL_META[t.channel];
          const kind = t.type === 'pickup' ? 'Посадка' : 'Высадка';
          return `
            <span class="stop-chip ${t.isUserOrder ? 'is-user' : ''}">
              <span class="stop-chip-num">${i + 1}</span>
              <span>${t.stopName}</span>
              <span class="stop-chip-kind">${kind}${ch.id !== 'app' ? ` · ${ch.short}` : ''}</span>
            </span>
          `;
        })
        .join('');
    }

    const hrs = Math.floor(veh.tachographUsedMins / 60);
    const mins = String(veh.tachographUsedMins % 60).padStart(2, '0');
    this.dom.tachoText.textContent = `${hrs}:${mins} / 4:00`;
    this.dom.drvVerified.textContent = `${veh.glonassVerified} сверок`;
  }

  _syncLog() {
    this.dom.dispatchLogList.innerHTML = this.sim.events
      .slice(0, 10)
      .map(
        ev => `
        <li class="log-entry">
          <span class="log-time">${ev.time}</span>
          <span>${ev.text}</span>
        </li>
      `
      )
      .join('');
  }

  _loop(ts) {
    const dt = (ts - this._lastTs) / 1000;
    this._lastTs = ts;

    this.sim.tick(dt);
    this.driverRenderer.render(this.sim, this.state, ts);
    this.paxRenderer.render(this.sim, this.state, ts);

    if (!this._lastHudSync || ts - this._lastHudSync > 200) {
      this._lastHudSync = ts;
      this.dom.phoneTime.textContent = this.sim.getClockString();
      this._syncActiveRidePanel();
      this._syncDriverPanel();
    }

    requestAnimationFrame((nextTs) => this._loop(nextTs));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DemoApp();
});
