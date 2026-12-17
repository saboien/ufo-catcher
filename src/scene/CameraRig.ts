import * as THREE from 'three';
import { CameraPreset } from '../types';

interface SphericalView {
  yaw: number;   // radians around Y (0 = front +Z)
  pitch: number; // radians above horizontal
  dist: number;
  target: THREE.Vector3;
}

const PRESET_VIEWS: Record<CameraPreset, SphericalView> = {
  front: {
    yaw: 0.0,
    pitch: 0.34,
    dist: 2.02,
    target: new THREE.Vector3(0, 0.30, 0.02),
  },
  side: {
    yaw: Math.PI / 2 - 0.08,
    pitch: 0.24,
    dist: 1.85,
    target: new THREE.Vector3(0, 0.30, 0.0),
  },
  top: {
    yaw: 0.35,
    pitch: 0.88,
    dist: 2.05,
    target: new THREE.Vector3(0, 0.20, 0.0),
  },
  chute: {
    yaw: -0.35,
    pitch: 0.44,
    dist: 1.24,
    target: new THREE.Vector3(-0.36, 0.20, 0.14),
  },
};

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private activePreset: CameraPreset = 'front';
  private fullMachineMode = true;

  private targetYaw = PRESET_VIEWS.front.yaw;
  private targetPitch = PRESET_VIEWS.front.pitch;
  private targetDist = PRESET_VIEWS.front.dist;
  private targetLook = PRESET_VIEWS.front.target.clone();

  private currentYaw = this.targetYaw;
  private currentPitch = this.targetPitch;
  private currentDist = this.targetDist;
  private currentLook = this.targetLook.clone();

  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  constructor(domElement: HTMLElement) {
    const aspect = Math.max(0.4, domElement.clientWidth / Math.max(1, domElement.clientHeight));
    const fov = aspect < 0.85 ? 60 : 54;
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.05, 30);
    this.setPreset('front');
    this.currentYaw = this.targetYaw;
    this.currentPitch = this.targetPitch;
    this.currentDist = this.targetDist;
    this.currentLook.copy(this.targetLook);
    this.attachEvents(domElement);
    this.update(1);
  }

  private attachEvents(el: HTMLElement): void {
    el.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else if (this.activePointers.size === 2) {
        this.dragging = false;
        this.lastPinchDist = this.computePinchDist();
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const d = this.computePinchDist();
        if (this.lastPinchDist > 0) {
          const delta = this.lastPinchDist - d;
          const minDist = this.fullMachineMode ? 0.72 : 0.95;
          this.targetDist = THREE.MathUtils.clamp(this.targetDist + delta * 0.004, minDist, 2.7);
        }
        this.lastPinchDist = d;
        return;
      }

      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      this.targetYaw = THREE.MathUtils.clamp(this.targetYaw - dx * 0.006, -1.75, 1.75);
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.005, 0.08, 1.22);
    });

    const endPointer = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = 0;
      }
      if (this.activePointers.size === 1) {
        const remaining = Array.from(this.activePointers.values())[0];
        this.dragging = true;
        this.lastX = remaining.x;
        this.lastY = remaining.y;
      } else if (this.activePointers.size === 0) {
        this.dragging = false;
      }
    };

    el.addEventListener('pointerup', endPointer);
    el.addEventListener('pointercancel', endPointer);

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const minDist = this.fullMachineMode ? 0.72 : 0.95;
        this.targetDist = THREE.MathUtils.clamp(
          this.targetDist + e.deltaY * 0.001,
          minDist,
          2.7,
        );
      },
      { passive: false },
    );
  }

  private computePinchDist(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  public setFullMachineMode(enabled: boolean): void {
    if (this.fullMachineMode === enabled) return;
    this.fullMachineMode = enabled;
    const aspect = this.camera.aspect;
    this.camera.fov = enabled ? (aspect < 0.85 ? 60 : 54) : (aspect < 0.85 ? 52 : 44);
    this.camera.updateProjectionMatrix();
    this.setPreset(this.activePreset);
  }

  public isFullMachineMode(): boolean {
    return this.fullMachineMode;
  }

  public setAspect(width: number, height: number): void {
    const aspect = Math.max(0.4, width / Math.max(1, height));
    this.camera.aspect = aspect;
    this.camera.fov = this.fullMachineMode
      ? (aspect < 0.85 ? 60 : 54)
      : (aspect < 0.85 ? 52 : 44);
    this.camera.updateProjectionMatrix();
    if (this.fullMachineMode) {
      this.setPreset(this.activePreset);
    }
  }

  public setPreset(preset: CameraPreset): void {
    this.activePreset = preset;
    if (this.fullMachineMode) {
      const aspect = this.camera.aspect;
      const halfTanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      switch (preset) {
        case 'front':
          this.targetYaw = 0;
          this.targetPitch = 0.25;
          this.targetLook.set(0, 0.38, 0.02);
          this.targetDist =
            aspect < 0.85
              ? THREE.MathUtils.clamp(0.74 / (aspect * halfTanY), 1.45, 2.25)
              : THREE.MathUtils.clamp(0.64 / halfTanY, 1.22, 1.32);
          break;
        case 'side':
          this.targetYaw = Math.PI / 2;
          this.targetPitch = 0.20;
          this.targetLook.set(0, 0.38, 0);
          this.targetDist = aspect < 0.85 ? 1.55 : 1.08;
          break;
        case 'top':
          this.targetYaw = 0.22;
          this.targetPitch = 0.92;
          this.targetLook.set(0, 0.20, 0);
          this.targetDist = 1.42;
          break;
        case 'chute':
          this.targetYaw = -0.32;
          this.targetPitch = 0.38;
          this.targetLook.set(-0.36, 0.20, 0.14);
          this.targetDist = 0.92;
          break;
      }
      return;
    }

    const view = PRESET_VIEWS[preset];
    this.targetYaw = view.yaw;
    this.targetPitch = view.pitch;
    // Slightly pull back on portrait mobile screens so full width of cabinet fits cleanly
    const portraitPad = this.camera.aspect < 0.85 ? 0.42 : 0;
    this.targetDist = view.dist + portraitPad;
    this.targetLook.copy(view.target);
  }

  public toggleFrontSide(): CameraPreset {
    const next: CameraPreset = this.activePreset === 'side' ? 'front' : 'side';
    this.setPreset(next);
    return next;
  }

  public cyclePreset(): CameraPreset {
    const order: CameraPreset[] = ['front', 'side', 'top', 'chute'];
    const idx = order.indexOf(this.activePreset);
    const next = order[(idx + 1) % order.length];
    this.setPreset(next);
    return next;
  }

  public getPreset(): CameraPreset {
    return this.activePreset;
  }

  public update(dt: number): void {
    const k = 1 - Math.exp(-dt * 9);
    this.currentYaw = THREE.MathUtils.lerp(this.currentYaw, this.targetYaw, k);
    this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, this.targetPitch, k);
    this.currentDist = THREE.MathUtils.lerp(this.currentDist, this.targetDist, k);
    this.currentLook.lerp(this.targetLook, k);

    const cosP = Math.cos(this.currentPitch);
    const x = this.currentLook.x + this.currentDist * cosP * Math.sin(this.currentYaw);
    const y = this.currentLook.y + this.currentDist * Math.sin(this.currentPitch);
    const z = this.currentLook.z + this.currentDist * cosP * Math.cos(this.currentYaw);

    this.camera.position.set(x, Math.max(-0.2, y), z);
    this.camera.lookAt(this.currentLook);
  }
}
