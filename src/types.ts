export type CranePhase =
  | 'IDLE'
  | 'MOVING'
  | 'MOVING_X'
  | 'MOVING_Z'
  | 'DESCENDING'
  | 'CLOSING'
  | 'LIFTING'
  | 'RETURNING'
  | 'RELEASING'
  | 'RESETTING';

export type ControlMode = 'free' | 'classic';

export type ArmStrength = 'easy' | 'real' | 'hard';

export type StagePreset = 'mix' | 'plush' | 'box';

export type CameraPreset = 'front' | 'side' | 'top' | 'chute';

export type PrizeKind =
  | 'bear'
  | 'bunny'
  | 'figureBox'
  | 'capsule'
  | 'cushion'
  | 'snackTin'
  | 'megaBear';

export interface PrizeMetadata {
  id: number;
  kind: PrizeKind;
  name: string;
  rarity: string;
  colorHex: string;
  points: number;
}

export interface GamepadMapping {
  catchButtons: number[];
  cameraToggleButtons: number[];
  coinButtons: number[];
  refillButtons: number[];
  resetButtons: number[];
}

export interface RawGamepadSnapshot {
  connected: boolean;
  id: string;
  index: number;
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
  resolvedX: number;
  resolvedZ: number;
  povAngleDeg: number | null;
}

export interface InputState {
  moveX: number; // -1 (left) .. +1 (right)
  moveZ: number; // -1 (back/away) .. +1 (front/toward player)
  catchHeld: boolean;
  catchJustPressed: boolean;
  catchJustReleased: boolean;
  cameraToggleJustPressed: boolean;
  cameraCycleJustPressed: boolean;
  coinJustPressed: boolean;
  refillJustPressed: boolean;
  resetJustPressed: boolean;
  fullscreenJustPressed: boolean;
  hudToggleJustPressed: boolean;
  gamepadConnected: boolean;
  gamepadName: string;
}

export interface CraneTelemetry {
  phase: CranePhase;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  motorVelX: number;
  motorVelZ: number;
  motorVelY: number;
  clawsClosing: boolean;
  clawsOpening: boolean;
  classicStep: 0 | 1 | 2; // 0: wait X, 1: wait Z, 2: sequence
  playTimer: number;
  playTimerMax: number;
}
