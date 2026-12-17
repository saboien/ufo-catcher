import { SoundEngine } from '../audio/SoundEngine';
import { InputManager, RemapAction } from '../input/InputManager';
import {
  ArmStrength,
  CameraPreset,
  ControlMode,
  CraneTelemetry,
  PrizeMetadata,
  StagePreset,
} from '../types';

export interface HudCallbacks {
  onInsertCoin: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onFullMachineModeChange: (enabled: boolean) => void;
  onBrowserFullscreenToggle: () => void;
  onTimeLimitChange: (seconds: number) => void;
  onControlModeChange: (mode: ControlMode) => void;
  onArmStrengthChange: (strength: ArmStrength) => void;
  onStagePresetChange: (preset: StagePreset) => void;
  onRefillPrizes: () => void;
  onResetStage: () => void;
}

export class HudController {
  private readonly creditEl = document.getElementById('credit-count')!;
  private readonly wonCountEl = document.getElementById('won-count')!;
  private readonly timerBadgeEl = document.getElementById('timer-badge')!;
  private readonly timerValueEl = document.getElementById('timer-value')!;
  private readonly gpDotEl = document.getElementById('gp-dot')!;
  private readonly winToastEl = document.getElementById('win-toast')!;
  private readonly winPrizeNameEl = document.getElementById('win-prize-name')!;
  private readonly loadingEl = document.getElementById('loading-overlay')!;
  private readonly touchDeckEl = document.getElementById('touch-deck')!;
  private readonly toggleTouchBtn = document.getElementById('btn-toggle-touch')!;
  private readonly fullscreenBtn = document.getElementById('btn-fullscreen-mode')!;
  private readonly appEl = document.getElementById('app')!;
  private readonly bgmBtn = document.getElementById('btn-bgm')!;
  private readonly muteBtn = document.getElementById('btn-mute')!;
  private readonly hideHudBtn = document.getElementById('btn-hide-hud')!;
  private readonly wonListEl = document.getElementById('won-list')!;

  private readonly gpModalEl = document.getElementById('modal-gamepad')!;
  private readonly gpConnStatusEl = document.getElementById('gp-conn-status')!;
  private readonly gpConnIdEl = document.getElementById('gp-conn-id')!;
  private readonly testerStickDotEl = document.getElementById('tester-stick-dot')!;
  private readonly testerDirTextEl = document.getElementById('tester-dir-text')!;
  private readonly testerBtnGridEl = document.getElementById('tester-btn-grid')!;
  private readonly testerAxesTextEl = document.getElementById('tester-axes-text')!;

  private wonPrizes: PrizeMetadata[] = [];
  private winToastTimer: number | null = null;
  private touchVisible = false;
  private hudHidden = false;
  private activeRemapAction: RemapAction | null = null;

  constructor(
    private readonly input: InputManager,
    private readonly sound: SoundEngine,
    private readonly callbacks: HudCallbacks,
  ) {
    this.setupButtons();
    this.setupVirtualStick();
    this.setupModals();
    this.refreshMappingLabels();

    // Auto-show touch arcade controls on touch devices / narrow viewports
    const isTouch =
      window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 820;
    this.setTouchDeckVisible(isTouch);
    this.bgmBtn.classList.toggle('active', this.sound.isBgmEnabled());
  }

  public hideLoading(): void {
    this.loadingEl.classList.add('hidden');
  }

  private setTouchDeckVisible(visible: boolean): void {
    this.touchVisible = visible;
    this.touchDeckEl.classList.toggle('visible', visible);
    this.toggleTouchBtn.classList.toggle('active', visible);
  }

  private setupButtons(): void {
    document.getElementById('btn-insert-coin')!.addEventListener('click', () => {
      this.callbacks.onInsertCoin();
    });

    document.getElementById('touch-coin-btn')!.addEventListener('click', () => {
      this.callbacks.onInsertCoin();
    });

    document.getElementById('touch-side-btn')!.addEventListener('click', () => {
      this.input.triggerCameraToggle();
    });

    const catchBtn = document.getElementById('touch-catch-btn')!;
    catchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      catchBtn.setPointerCapture(e.pointerId);
      catchBtn.classList.add('pressed');
      this.input.setTouchCatch(true);
    });
    const endCatch = () => {
      catchBtn.classList.remove('pressed');
      this.input.setTouchCatch(false);
    };
    catchBtn.addEventListener('pointerup', endCatch);
    catchBtn.addEventListener('pointercancel', endCatch);

    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.cam as CameraPreset;
        this.setActiveCameraBtn(preset);
        this.callbacks.onCameraPreset(preset);
      });
    });

    this.toggleTouchBtn.addEventListener('click', () => {
      this.setTouchDeckVisible(!this.touchVisible);
    });

    this.fullscreenBtn.addEventListener('click', () => {
      this.callbacks.onBrowserFullscreenToggle();
    });

    this.bgmBtn.addEventListener('click', () => {
      const next = !this.sound.isBgmEnabled();
      this.sound.setBgmEnabled(next);
      this.bgmBtn.classList.toggle('active', next);
    });

    this.muteBtn.addEventListener('click', () => {
      const next = !this.sound.isMuted();
      this.sound.setMuted(next);
      this.muteBtn.textContent = next ? '🔇' : '🔊';
      this.muteBtn.classList.toggle('active', next);
    });

    document.getElementById('btn-refill-prizes')!.addEventListener('click', () => {
      this.callbacks.onRefillPrizes();
    });

    this.hideHudBtn.addEventListener('click', () => {
      this.toggleHudHidden();
    });
  }

  public setHudHidden(hidden: boolean): void {
    this.hudHidden = hidden;
    this.appEl.classList.toggle('hud-hidden', hidden);
    this.hideHudBtn.classList.toggle('active', hidden);
    this.hideHudBtn.title = hidden ? 'ボタン類を表示 (H)' : 'ボタン類を隠す (H)';
  }

  public toggleHudHidden(): void {
    this.setHudHidden(!this.hudHidden);
  }

  private setupVirtualStick(): void {
    const base = document.getElementById('virtual-stick-base')!;
    const knob = document.getElementById('virtual-stick-knob')!;
    let activePointer: number | null = null;
    const maxRadius = 42;

    const updateFromPointer = (clientX: number, clientY: number) => {
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;

      const nx = dx / maxRadius;
      const nz = dy / maxRadius;
      const dead = 0.18;
      this.input.setTouchStick(
        Math.abs(nx) < dead ? 0 : nx,
        Math.abs(nz) < dead ? 0 : nz,
      );
    };

    base.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      activePointer = e.pointerId;
      base.setPointerCapture(e.pointerId);
      updateFromPointer(e.clientX, e.clientY);
    });

    base.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointer) return;
      updateFromPointer(e.clientX, e.clientY);
    });

    const resetStick = (e: PointerEvent) => {
      if (e.pointerId !== activePointer) return;
      activePointer = null;
      knob.style.transform = 'translate(0px, 0px)';
      this.input.setTouchStick(0, 0);
    };

    base.addEventListener('pointerup', resetStick);
    base.addEventListener('pointercancel', resetStick);
  }

  private setupModals(): void {
    document.getElementById('btn-gamepad-modal')!.addEventListener('click', () => {
      this.gpModalEl.classList.remove('hidden');
    });
    document.getElementById('btn-settings-modal')!.addEventListener('click', () => {
      document.getElementById('modal-settings')!.classList.remove('hidden');
    });
    document.getElementById('btn-won-drawer')!.addEventListener('click', () => {
      document.getElementById('modal-won')!.classList.remove('hidden');
    });

    document.querySelectorAll<HTMLButtonElement>('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.close!;
        document.getElementById(id)!.classList.add('hidden');
        this.cancelRemap();
      });
    });

    document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) {
          bd.classList.add('hidden');
          this.cancelRemap();
        }
      });
    });

    // Remap buttons
    document.querySelectorAll<HTMLButtonElement>('.remap-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.remap as RemapAction;
        this.cancelRemap();
        this.activeRemapAction = action;
        btn.classList.add('waiting');
        btn.innerHTML = 'ボタンを押してください...';
        this.input.startButtonCapture((buttonIdx) => {
          this.input.setActionButton(action, buttonIdx);
          this.activeRemapAction = null;
          btn.classList.remove('waiting');
          this.refreshMappingLabels();
        });
      });
    });

    document.getElementById('btn-remap-reset')!.addEventListener('click', () => {
      this.cancelRemap();
      this.input.resetMapping();
      this.refreshMappingLabels();
    });

    // Machine settings segmented groups
    this.wireSegmented('seg-view-mode', (val) =>
      this.callbacks.onFullMachineModeChange(val === 'full'),
    );
    this.wireSegmented('seg-time-limit', (val) =>
      this.callbacks.onTimeLimitChange(Number(val)),
    );
    this.wireSegmented('seg-control-mode', (val) =>
      this.callbacks.onControlModeChange(val as ControlMode),
    );
    this.wireSegmented('seg-arm-strength', (val) =>
      this.callbacks.onArmStrengthChange(val as ArmStrength),
    );
    this.wireSegmented('seg-stage-preset', (val) =>
      this.callbacks.onStagePresetChange(val as StagePreset),
    );

    document.getElementById('btn-modal-refill')!.addEventListener('click', () => {
      this.callbacks.onRefillPrizes();
      document.getElementById('modal-settings')!.classList.add('hidden');
    });

    document.getElementById('btn-reset-stage')!.addEventListener('click', () => {
      this.callbacks.onResetStage();
      document.getElementById('modal-settings')!.classList.add('hidden');
    });
  }

  private wireSegmented(containerId: string, onSelect: (val: string) => void): void {
    const group = document.getElementById(containerId)!;
    const btns = group.querySelectorAll<HTMLButtonElement>('.seg-btn');
    btns.forEach((btn) => {
      btn.addEventListener('click', () => {
        btns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        onSelect(btn.dataset.val!);
      });
    });
  }

  private cancelRemap(): void {
    if (!this.activeRemapAction) return;
    this.activeRemapAction = null;
    this.input.cancelButtonCapture();
    this.refreshMappingLabels();
  }

  private refreshMappingLabels(): void {
    const map = this.input.getMapping();
    const labels: { action: RemapAction; ids: number[] }[] = [
      { action: 'catchButtons', ids: map.catchButtons },
      { action: 'cameraToggleButtons', ids: map.cameraToggleButtons },
      { action: 'coinButtons', ids: map.coinButtons },
      { action: 'refillButtons', ids: map.refillButtons },
      { action: 'resetButtons', ids: map.resetButtons },
    ];
    for (const { action, ids } of labels) {
      const btn = document.querySelector<HTMLButtonElement>(
        `.remap-btn[data-remap="${action}"]`,
      );
      if (btn) {
        btn.classList.remove('waiting');
        btn.innerHTML = `Button <span>${ids.join(', ')}</span>`;
      }
    }
  }

  public setFullMachineModeUi(enabled: boolean): void {
    this.appEl.classList.toggle('full-machine-mode', enabled);
    const targetVal = enabled ? 'full' : 'normal';
    document
      .querySelectorAll<HTMLButtonElement>('#seg-view-mode .seg-btn')
      .forEach((b) => {
        b.classList.toggle('active', b.dataset.val === targetVal);
      });
  }

  public setBrowserFullscreenUi(active: boolean): void {
    this.fullscreenBtn.classList.toggle('active', active);
    const label = this.fullscreenBtn.querySelector('.btn-text');
    if (label) {
      label.textContent = active ? '解除' : '全画面';
    }
  }

  public setActiveCameraBtn(preset: CameraPreset): void {
    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === preset);
    });
  }

  public updateGamepadStatus(connected: boolean): void {
    this.gpDotEl.classList.toggle('connected', connected);
  }

  public recordPrizeWon(meta: PrizeMetadata): void {
    this.wonPrizes.unshift(meta);
    this.wonCountEl.textContent = String(this.wonPrizes.length);

    // Update collection drawer
    this.wonListEl.innerHTML = '';
    for (const p of this.wonPrizes) {
      const item = document.createElement('div');
      item.className = 'won-item';
      item.style.borderLeftColor = p.colorHex;
      item.innerHTML = `<span>${p.name}</span><small>${p.rarity} (+${p.points})</small>`;
      this.wonListEl.appendChild(item);
    }

    // Pop celebration toast
    this.winPrizeNameEl.textContent = `${meta.name} (${meta.rarity})`;
    this.winToastEl.classList.remove('hidden');
    if (this.winToastTimer !== null) clearTimeout(this.winToastTimer);
    this.winToastTimer = window.setTimeout(() => {
      this.winToastEl.classList.add('hidden');
    }, 3200);
  }

  public update(credits: number, telemetry: CraneTelemetry, _controlMode: ControlMode): void {
    this.creditEl.textContent = String(credits).padStart(2, '0');

    const isMoving =
      telemetry.phase === 'MOVING' ||
      telemetry.phase === 'MOVING_X' ||
      telemetry.phase === 'MOVING_Z';

    this.timerBadgeEl.classList.remove('warn', 'danger', 'inactive');
    if (!isMoving) {
      this.timerValueEl.textContent = '--';
      this.timerBadgeEl.classList.add('inactive');
    } else if (telemetry.playTimerMax <= 0) {
      this.timerValueEl.textContent = '∞';
    } else {
      const sec = Math.max(0, Math.ceil(telemetry.playTimer));
      this.timerValueEl.textContent = String(sec).padStart(2, '0');
      if (sec <= 5) {
        this.timerBadgeEl.classList.add('danger');
      } else if (sec <= 10) {
        this.timerBadgeEl.classList.add('warn');
      }
    }

    // Update live PS3 controller tester only when modal is open
    if (!this.gpModalEl.classList.contains('hidden')) {
      this.updateGamepadTesterModal();
    }
  }

  private updateGamepadTesterModal(): void {
    const snap = this.input.getRawGamepadSnapshot();
    this.gpConnStatusEl.textContent = snap.connected ? '接続済み ✅' : '未検出';
    this.gpConnStatusEl.style.color = snap.connected ? '#22c55e' : '#f87171';
    this.gpConnIdEl.textContent = snap.connected
      ? snap.id
      : 'PS3用アケコンをUSB接続し、いずれかのボタンを押してください。(本体スイッチ DP / LS / RS どれでも自動対応します)';

    const dotX = snap.resolvedX * 32;
    const dotY = snap.resolvedZ * 32;
    this.testerStickDotEl.style.transform = `translate(${dotX.toFixed(1)}px, ${dotY.toFixed(1)}px)`;

    if (snap.povAngleDeg !== null) {
      this.testerDirTextEl.textContent = `POV入力: ${snap.povAngleDeg}°`;
    } else if (Math.abs(snap.resolvedX) > 0.1 || Math.abs(snap.resolvedZ) > 0.1) {
      this.testerDirTextEl.textContent = `X: ${snap.resolvedX.toFixed(2)}, Z: ${snap.resolvedZ.toFixed(2)}`;
    } else {
      this.testerDirTextEl.textContent = 'ニュートラル';
    }

    if (snap.connected) {
      this.testerBtnGridEl.innerHTML = snap.buttons
        .map(
          (b, i) =>
            `<span class="tester-btn-chip ${b.pressed ? 'pressed' : ''}">B${i}</span>`,
        )
        .join('');
      this.testerAxesTextEl.textContent = `Axes: ${snap.axes
        .map((a, idx) => `[${idx}]=${a.toFixed(2)}`)
        .join(' ')}`;
    } else {
      this.testerBtnGridEl.innerHTML = '';
      this.testerAxesTextEl.textContent = 'Axes: -';
    }
  }
}
