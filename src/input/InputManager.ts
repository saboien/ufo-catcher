import { GamepadMapping, InputState, RawGamepadSnapshot } from '../types';

const STORAGE_KEY = 'ufo_catcher_ps3_mapping_v1';

export const DEFAULT_GAMEPAD_MAPPING: GamepadMapping = {
  catchButtons: [0, 1, 2],       // PS3 □ / × / ○
  cameraToggleButtons: [3, 4, 5], // PS3 △ / L1 / R1
  coinButtons: [8],               // PS3 SELECT
  refillButtons: [6, 7],          // PS3 L2 / R2
  resetButtons: [9],              // PS3 START
};

export type RemapAction = keyof GamepadMapping;

interface GamepadBaseline {
  restAxes: number[];
  povAxisIndex: number | null;
}

export class InputManager {
  private mapping: GamepadMapping;
  private readonly keysDown = new Set<string>();
  private readonly baselines = new Map<number, GamepadBaseline>();

  private activeGamepadIndex: number | null = null;
  private activeGamepadName = '';
  private prevGamepadButtons: boolean[] = [];

  private prevCatchHeld = false;
  private prevCamToggleHeld = false;
  private prevCamCycleHeld = false;
  private prevCoinHeld = false;
  private prevRefillHeld = false;
  private prevResetHeld = false;
  private prevFullscreenHeld = false;
  private prevHudToggleHeld = false;

  // Virtual touch / UI button states
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchCatchHeld = false;
  private uiQueuedCatch = false;
  private uiQueuedCamToggle = false;
  private uiQueuedCamCycle = false;
  private uiQueuedCoin = false;
  private uiQueuedReset = false;

  // Button capture listener for remapping modal
  private captureCallback: ((buttonIndex: number) => void) | null = null;
  private capturePrevPressed: boolean[] = [];
  private onGamepadStatusChange?: (connected: boolean, name: string) => void;
  private onUserInteraction?: () => void;

  private lastSnapshot: RawGamepadSnapshot = {
    connected: false,
    id: '',
    index: -1,
    axes: [],
    buttons: [],
    resolvedX: 0,
    resolvedZ: 0,
    povAngleDeg: null,
  };

  constructor(
    onGamepadStatusChange?: (connected: boolean, name: string) => void,
    onUserInteraction?: () => void,
  ) {
    this.onGamepadStatusChange = onGamepadStatusChange;
    this.onUserInteraction = onUserInteraction;
    this.mapping = this.loadMapping();
    this.attachKeyboardEvents();
    this.attachGamepadEvents();
  }

  private loadMapping(): GamepadMapping {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GamepadMapping>;
        return {
          catchButtons: parsed.catchButtons ?? [...DEFAULT_GAMEPAD_MAPPING.catchButtons],
          cameraToggleButtons:
            parsed.cameraToggleButtons ?? [...DEFAULT_GAMEPAD_MAPPING.cameraToggleButtons],
          coinButtons: parsed.coinButtons ?? [...DEFAULT_GAMEPAD_MAPPING.coinButtons],
          refillButtons: parsed.refillButtons ?? [...DEFAULT_GAMEPAD_MAPPING.refillButtons],
          resetButtons: parsed.resetButtons ?? [...DEFAULT_GAMEPAD_MAPPING.resetButtons],
        };
      }
    } catch {
      // Ignore storage failures
    }
    return {
      catchButtons: [...DEFAULT_GAMEPAD_MAPPING.catchButtons],
      cameraToggleButtons: [...DEFAULT_GAMEPAD_MAPPING.cameraToggleButtons],
      coinButtons: [...DEFAULT_GAMEPAD_MAPPING.coinButtons],
      refillButtons: [...DEFAULT_GAMEPAD_MAPPING.refillButtons],
      resetButtons: [...DEFAULT_GAMEPAD_MAPPING.resetButtons],
    };
  }

  private saveMapping(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.mapping));
    } catch {
      // Ignore storage failures
    }
  }

  public getMapping(): GamepadMapping {
    return {
      catchButtons: [...this.mapping.catchButtons],
      cameraToggleButtons: [...this.mapping.cameraToggleButtons],
      coinButtons: [...this.mapping.coinButtons],
      refillButtons: [...this.mapping.refillButtons],
      resetButtons: [...this.mapping.resetButtons],
    };
  }

  public setActionButton(action: RemapAction, buttonIndex: number): void {
    this.mapping[action] = [buttonIndex];
    this.saveMapping();
  }

  public resetMapping(): void {
    this.mapping = {
      catchButtons: [...DEFAULT_GAMEPAD_MAPPING.catchButtons],
      cameraToggleButtons: [...DEFAULT_GAMEPAD_MAPPING.cameraToggleButtons],
      coinButtons: [...DEFAULT_GAMEPAD_MAPPING.coinButtons],
      refillButtons: [...DEFAULT_GAMEPAD_MAPPING.refillButtons],
      resetButtons: [...DEFAULT_GAMEPAD_MAPPING.resetButtons],
    };
    this.saveMapping();
  }

  public startButtonCapture(cb: (buttonIndex: number) => void): void {
    this.captureCallback = cb;
    const gp = this.findActiveGamepad();
    this.capturePrevPressed = gp ? gp.buttons.map((b) => b.pressed) : [];
  }

  public cancelButtonCapture(): void {
    this.captureCallback = null;
  }

  private attachKeyboardEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
      ) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
        }
      }
      this.keysDown.add(e.code);
      this.onUserInteraction?.();
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
    });
  }

  private attachGamepadEvents(): void {
    window.addEventListener('gamepadconnected', (e) => {
      this.registerGamepad(e.gamepad);
    });

    window.addEventListener('gamepaddisconnected', (e) => {
      this.baselines.delete(e.gamepad.index);
      if (this.activeGamepadIndex === e.gamepad.index) {
        this.activeGamepadIndex = null;
        this.activeGamepadName = '';
        this.prevGamepadButtons = [];
        this.onGamepadStatusChange?.(false, '');
      }
    });
  }

  private registerGamepad(gp: Gamepad): void {
    const restAxes = Array.from(gp.axes);
    // DirectInput POV hat axes in Chromium rest > 1.1 (typically 3.285714...)
    let povAxisIndex: number | null = null;
    for (let i = 0; i < restAxes.length; i++) {
      if (restAxes[i] > 1.1) {
        povAxisIndex = i;
        break;
      }
    }
    this.baselines.set(gp.index, { restAxes, povAxisIndex });
    this.activeGamepadIndex = gp.index;
    this.activeGamepadName = gp.id;
    this.prevGamepadButtons = gp.buttons.map((b) => b.pressed);
    this.onGamepadStatusChange?.(true, gp.id);
  }

  private findActiveGamepad(): Gamepad | null {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (this.activeGamepadIndex !== null) {
      const current = pads[this.activeGamepadIndex];
      if (current && current.connected) return current;
    }
    for (const p of pads) {
      if (p && p.connected) {
        if (!this.baselines.has(p.index)) {
          this.registerGamepad(p);
        } else {
          this.activeGamepadIndex = p.index;
          this.activeGamepadName = p.id;
        }
        return p;
      }
    }
    return null;
  }

  public setTouchStick(x: number, z: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveZ = Math.max(-1, Math.min(1, z));
    if (Math.abs(x) > 0.05 || Math.abs(z) > 0.05) {
      this.onUserInteraction?.();
    }
  }

  public setTouchCatch(held: boolean): void {
    this.touchCatchHeld = held;
    if (held) this.onUserInteraction?.();
  }

  public triggerCatchPulse(): void {
    this.uiQueuedCatch = true;
    this.onUserInteraction?.();
  }

  public triggerCameraToggle(): void {
    this.uiQueuedCamToggle = true;
    this.onUserInteraction?.();
  }

  public triggerCameraCycle(): void {
    this.uiQueuedCamCycle = true;
    this.onUserInteraction?.();
  }

  public triggerCoin(): void {
    this.uiQueuedCoin = true;
    this.onUserInteraction?.();
  }

  public triggerReset(): void {
    this.uiQueuedReset = true;
    this.onUserInteraction?.();
  }

  private decodePovHat(val: number): { x: number; z: number; angleDeg: number } | null {
    // Neutral resting value in Chromium DirectInput is > 1.1 (usually ~3.2857)
    if (val > 1.1 || val < -1.1) return null;

    // 8-way POV values in [-1.0, +1.0] step 2/7:
    // -1.00 = N, -0.714 = NE, -0.429 = E, -0.143 = SE, +0.143 = S, +0.429 = SW, +0.714 = W, +1.00 = NW
    const octant = Math.round(((val + 1) / 2) * 7);
    const diag = Math.SQRT1_2;
    switch (octant) {
      case 0:
        return { x: 0, z: -1, angleDeg: 0 };
      case 1:
        return { x: diag, z: -diag, angleDeg: 45 };
      case 2:
        return { x: 1, z: 0, angleDeg: 90 };
      case 3:
        return { x: diag, z: diag, angleDeg: 135 };
      case 4:
        return { x: 0, z: 1, angleDeg: 180 };
      case 5:
        return { x: -diag, z: diag, angleDeg: 225 };
      case 6:
        return { x: -1, z: 0, angleDeg: 270 };
      case 7:
        return { x: -diag, z: -diag, angleDeg: 315 };
      default:
        return null;
    }
  }

  public poll(): InputState {
    // 1. Keyboard
    let kbX = 0;
    let kbZ = 0;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) kbX -= 1;
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) kbX += 1;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) kbZ -= 1;
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) kbZ += 1;

    const kbCatch = this.keysDown.has('Space') || this.keysDown.has('Enter');
    const kbCamToggle = this.keysDown.has('KeyC');
    const kbCamCycle = this.keysDown.has('KeyV');
    const kbCoin = this.keysDown.has('KeyI');
    const kbRefill = this.keysDown.has('KeyP');
    const kbReset = this.keysDown.has('KeyR');
    const kbFullscreen = this.keysDown.has('KeyF');
    const kbHudToggle = this.keysDown.has('KeyH');

    // 2. PS3 Arcade Controller / Gamepad
    let gpX = 0;
    let gpZ = 0;
    let gpCatch = false;
    let gpCamToggle = false;
    let gpCoin = false;
    let gpRefill = false;
    let gpReset = false;
    let povAngleDeg: number | null = null;

    const gp = this.findActiveGamepad();
    if (gp) {
      const baseline = this.baselines.get(gp.index);

      // Handle remap button capture mode
      if (this.captureCallback) {
        for (let i = 0; i < gp.buttons.length; i++) {
          const pressed = gp.buttons[i].pressed;
          if (pressed && !this.capturePrevPressed[i]) {
            const cb = this.captureCallback;
            this.captureCallback = null;
            cb(i);
            break;
          }
          this.capturePrevPressed[i] = pressed;
        }
      }

      // Check if any button pressed to unlock audio
      for (let i = 0; i < gp.buttons.length; i++) {
        if (gp.buttons[i].pressed && !this.prevGamepadButtons[i]) {
          this.onUserInteraction?.();
        }
        this.prevGamepadButtons[i] = gp.buttons[i].pressed;
      }

      // A) Standard D-pad buttons (12=Up, 13=Down, 14=Left, 15=Right)
      if (gp.buttons[14]?.pressed) gpX -= 1;
      if (gp.buttons[15]?.pressed) gpX += 1;
      if (gp.buttons[12]?.pressed) gpZ -= 1;
      if (gp.buttons[13]?.pressed) gpZ += 1;

      // B) Analog stick axes (0, 1) with deadzone 0.28
      const ax0 = gp.axes[0] ?? 0;
      const ax1 = gp.axes[1] ?? 0;
      const rest0 = baseline && Math.abs(baseline.restAxes[0] ?? 0) < 0.2 ? baseline.restAxes[0] : 0;
      const rest1 = baseline && Math.abs(baseline.restAxes[1] ?? 0) < 0.2 ? baseline.restAxes[1] : 0;
      const dxStick = ax0 - rest0;
      const dzStick = ax1 - rest1;
      if (Math.abs(dxStick) > 0.28) {
        gpX = Math.abs(gpX) > 0.1 ? gpX : Math.max(-1, Math.min(1, dxStick));
      }
      if (Math.abs(dzStick) > 0.28) {
        gpZ = Math.abs(gpZ) > 0.1 ? gpZ : Math.max(-1, Math.min(1, dzStick));
      }

      // C) DirectInput 8-way POV Hat axis (e.g. axes[9] on PS3 sticks)
      let povIdx = baseline?.povAxisIndex ?? null;
      if (povIdx === null && gp.axes.length >= 10 && gp.axes[9] > 1.1) {
        povIdx = 9;
        if (baseline) baseline.povAxisIndex = 9;
      }
      if (povIdx !== null && gp.axes[povIdx] !== undefined) {
        const pov = this.decodePovHat(gp.axes[povIdx]);
        if (pov) {
          gpX = pov.x;
          gpZ = pov.z;
          povAngleDeg = pov.angleDeg;
        }
      }

      // D) Action buttons from mapping (suppressed while capture modal is waiting)
      if (!this.captureCallback) {
        gpCatch = this.mapping.catchButtons.some((idx) => gp.buttons[idx]?.pressed);
        gpCamToggle = this.mapping.cameraToggleButtons.some((idx) => gp.buttons[idx]?.pressed);
        gpCoin = this.mapping.coinButtons.some((idx) => gp.buttons[idx]?.pressed);
        gpRefill = this.mapping.refillButtons.some((idx) => gp.buttons[idx]?.pressed);
        gpReset = this.mapping.resetButtons.some((idx) => gp.buttons[idx]?.pressed);
      }

      this.lastSnapshot = {
        connected: true,
        id: gp.id,
        index: gp.index,
        axes: Array.from(gp.axes),
        buttons: gp.buttons.map((b) => ({ pressed: b.pressed, value: b.value })),
        resolvedX: gpX,
        resolvedZ: gpZ,
        povAngleDeg,
      };
    } else {
      this.lastSnapshot = {
        connected: false,
        id: '',
        index: -1,
        axes: [],
        buttons: [],
        resolvedX: 0,
        resolvedZ: 0,
        povAngleDeg: null,
      };
    }

    // Combine Keyboard + Gamepad + Touch
    let moveX = kbX + gpX + this.touchMoveX;
    let moveZ = kbZ + gpZ + this.touchMoveZ;
    const mag = Math.hypot(moveX, moveZ);
    if (mag > 1) {
      moveX /= mag;
      moveZ /= mag;
    }

    const catchHeld = kbCatch || gpCatch || this.touchCatchHeld || this.uiQueuedCatch;
    const catchJustPressed = catchHeld && !this.prevCatchHeld;
    const catchJustReleased = !catchHeld && this.prevCatchHeld;
    this.prevCatchHeld = catchHeld;
    this.uiQueuedCatch = false;

    const camToggleHeld = kbCamToggle || gpCamToggle || this.uiQueuedCamToggle;
    const cameraToggleJustPressed = camToggleHeld && !this.prevCamToggleHeld;
    this.prevCamToggleHeld = camToggleHeld;
    this.uiQueuedCamToggle = false;

    const camCycleHeld = kbCamCycle || this.uiQueuedCamCycle;
    const cameraCycleJustPressed = camCycleHeld && !this.prevCamCycleHeld;
    this.prevCamCycleHeld = camCycleHeld;
    this.uiQueuedCamCycle = false;

    const coinHeld = kbCoin || gpCoin || this.uiQueuedCoin;
    const coinJustPressed = coinHeld && !this.prevCoinHeld;
    this.prevCoinHeld = coinHeld;
    this.uiQueuedCoin = false;

    const refillHeld = kbRefill || gpRefill;
    const refillJustPressed = refillHeld && !this.prevRefillHeld;
    this.prevRefillHeld = refillHeld;

    const resetHeld = kbReset || gpReset || this.uiQueuedReset;
    const resetJustPressed = resetHeld && !this.prevResetHeld;
    this.prevResetHeld = resetHeld;
    this.uiQueuedReset = false;

    const fullscreenJustPressed = kbFullscreen && !this.prevFullscreenHeld;
    this.prevFullscreenHeld = kbFullscreen;

    const hudToggleJustPressed = kbHudToggle && !this.prevHudToggleHeld;
    this.prevHudToggleHeld = kbHudToggle;

    return {
      moveX,
      moveZ,
      catchHeld,
      catchJustPressed,
      catchJustReleased,
      cameraToggleJustPressed,
      cameraCycleJustPressed,
      coinJustPressed,
      refillJustPressed,
      resetJustPressed,
      fullscreenJustPressed,
      hudToggleJustPressed,
      gamepadConnected: Boolean(gp),
      gamepadName: this.activeGamepadName,
    };
  }

  public getRawGamepadSnapshot(): RawGamepadSnapshot {
    return this.lastSnapshot;
  }
}
