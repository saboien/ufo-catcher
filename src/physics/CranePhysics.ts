import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  ArmStrength,
  ControlMode,
  CranePhase,
  CraneTelemetry,
  InputState,
} from '../types';
import { CABINET_CONFIG, INTERACTION, PhysicsWorld } from './PhysicsWorld';

export const CRANE_GEOMETRY = {
  headRadius: 0.072,
  headHeight: 0.095,
  hingeRadius: 0.048,
  hingeOffsetY: -0.055,
  // 120-degree symmetric layout: front-right (30°), front-left (150°), back-center (270°)
  clawYaws: [-Math.PI / 6, (-5 * Math.PI) / 6, Math.PI / 2] as const,
  // Canonical radial arm profile (+X outward, -Y downward)
  profile: [
    { x: 0.0, y: 0.0 },
    { x: 0.082, y: -0.098 },
    { x: 0.036, y: -0.208 },
    { x: 0.008, y: -0.228 },
  ],
  armRadius: 0.0065,
  tipRadius: 0.010,
  openAngle: 0.56,
  closedAngle: -0.14,
  restOpenRatio: 0.20, // lerp(-0.14, 0.56, 0.20) = 0.0 rad exact zero-twitch spawn
} as const;

interface StrengthTuning {
  closeTorqueMax: number;
  liftTorqueMax: number;
  carryTorqueMax: number;
  tipFriction: number;
}

const STRENGTH_PRESETS: Record<ArmStrength, StrengthTuning> = {
  easy: { closeTorqueMax: 1.45, liftTorqueMax: 1.20, carryTorqueMax: 0.96, tipFriction: 0.65 },
  real: { closeTorqueMax: 1.10, liftTorqueMax: 0.80, carryTorqueMax: 0.53, tipFriction: 0.44 },
  hard: { closeTorqueMax: 0.85, liftTorqueMax: 0.58, carryTorqueMax: 0.36, tipFriction: 0.30 },
};

const GANTRY_SPEED_XZ = 0.34;
const DESCENT_SPEED = 0.34;
const LIFT_SPEED = 0.30;
const RETURN_SPEED = 0.36;
const DEFAULT_PLAY_TIMER_SECONDS = 50;

// Reusable scratch math objects (zero per-substep allocations)
const _qHead = new THREE.Quaternion();
const _qHeadInv = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _qErr = new THREE.Quaternion();
const _qClaw = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _worldAxis = new THREE.Vector3();

function rotateRadial(x: number, y: number, yaw: number): [number, number, number] {
  return [x * Math.cos(yaw), y, -x * Math.sin(yaw)];
}

function capsuleFromSegment(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number,
): RAPIER.ColliderDesc {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  const halfHeight = Math.max(0.002, len / 2);

  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);

  return RAPIER.ColliderDesc.capsule(halfHeight, radius)
    .setTranslation((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
    .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
}

export interface CraneCallbacks {
  onPhaseChange?: (phase: CranePhase) => void;
  onClawActuate?: (closing: boolean) => void;
  onTopStopShock?: () => void;
  onCreditConsumed?: (remaining: number) => void;
}

export class CranePhysics {
  private readonly world: RAPIER.World;
  public readonly headBody: RAPIER.RigidBody;
  public readonly clawBodies: RAPIER.RigidBody[] = [];

  private readonly clawLocalAxes: THREE.Vector3[] = [];
  private readonly tipColliders: RAPIER.Collider[] = [];
  private readonly clawJoints: RAPIER.RevoluteImpulseJoint[] = [];

  private phase: CranePhase = 'IDLE';
  private controlMode: ControlMode = 'free';
  private armStrength: ArmStrength = 'real';
  private credits = 3;
  private activePlay = false;
  private playTimerDuration = DEFAULT_PLAY_TIMER_SECONDS;
  private playTimer = DEFAULT_PLAY_TIMER_SECONDS;
  private classicStep: 0 | 1 | 2 = 0;

  private anchorX: number = CABINET_CONFIG.chuteDropX;
  private anchorY: number = CABINET_CONFIG.craneHomeY;
  private anchorZ: number = CABINET_CONFIG.chuteDropZ;

  private prevAnchorX = this.anchorX;
  private prevAnchorZ = this.anchorZ;
  private prevAnchorY = this.anchorY;
  private motorVelX = 0;
  private motorVelZ = 0;
  private motorVelY = 0;

  private targetOpenRatio: number = CRANE_GEOMETRY.restOpenRatio;
  private phaseTimer = 0;
  private slackTimer = 0;
  private topPauseActive = false;
  private topPauseTimer = 0;
  private callbacks: CraneCallbacks;

  constructor(physicsWorld: PhysicsWorld, callbacks: CraneCallbacks = {}) {
    this.world = physicsWorld.world;
    this.callbacks = callbacks;

    // 1. Dynamic spring-suspended crane head
    const headDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(this.anchorX, this.anchorY, this.anchorZ)
      .setGravityScale(0)
      .setLinearDamping(0.15)
      .setAngularDamping(0.5)
      .setAdditionalSolverIterations(4)
      .setCanSleep(false);
    this.headBody = this.world.createRigidBody(headDesc);

    const headCollider = RAPIER.ColliderDesc.cylinder(
      CRANE_GEOMETRY.headHeight / 2,
      CRANE_GEOMETRY.headRadius,
    )
      .setMass(2.4)
      .setFriction(0.35)
      .setRestitution(0.05)
      .setCollisionGroups(INTERACTION.CRANE_HEAD)
      .setSolverGroups(INTERACTION.CRANE_HEAD);
    this.world.createCollider(headCollider, this.headBody);

    // 2. Three 120°-radial articulated claws & revolute joints
    for (const yaw of CRANE_GEOMETRY.clawYaws) {
      const { body, localAxis, joint } = this.createRadialClaw(yaw);
      this.clawBodies.push(body);
      this.clawLocalAxes.push(localAxis);
      this.clawJoints.push(joint);
    }

    this.applyStrengthTuning();
    this.beginPlayIfCreditsAvailable();
  }

  private createRadialClaw(yaw: number): {
    body: RAPIER.RigidBody;
    localAxis: THREE.Vector3;
    joint: RAPIER.RevoluteImpulseJoint;
  } {
    const hx = CRANE_GEOMETRY.hingeRadius * Math.cos(yaw);
    const hy = CRANE_GEOMETRY.hingeOffsetY;
    const hz = -CRANE_GEOMETRY.hingeRadius * Math.sin(yaw);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(this.anchorX + hx, this.anchorY + hy, this.anchorZ + hz)
      .setGravityScale(0.35)
      .setLinearDamping(0.3)
      .setAngularDamping(0.8)
      .setCcdEnabled(true)
      .setAdditionalSolverIterations(4)
      .setCanSleep(false);
    const body = this.world.createRigidBody(bodyDesc);

    const pts = CRANE_GEOMETRY.profile;
    const [p0x, p0y, p0z] = rotateRadial(pts[0].x, pts[0].y, yaw);
    const [p1x, p1y, p1z] = rotateRadial(pts[1].x, pts[1].y, yaw);
    const [p2x, p2y, p2z] = rotateRadial(pts[2].x, pts[2].y, yaw);
    const [p3x, p3y, p3z] = rotateRadial(pts[3].x, pts[3].y, yaw);

    const upper = capsuleFromSegment(
      p0x,
      p0y,
      p0z,
      p1x,
      p1y,
      p1z,
      CRANE_GEOMETRY.armRadius,
    )
      .setMass(0.09)
      .setFriction(0.18)
      .setRestitution(0.05)
      .setCollisionGroups(INTERACTION.CLAW)
      .setSolverGroups(INTERACTION.CLAW);
    this.world.createCollider(upper, body);

    const lower = capsuleFromSegment(
      p1x,
      p1y,
      p1z,
      p2x,
      p2y,
      p2z,
      CRANE_GEOMETRY.armRadius,
    )
      .setMass(0.08)
      .setFriction(0.22)
      .setRestitution(0.05)
      .setCollisionGroups(INTERACTION.CLAW)
      .setSolverGroups(INTERACTION.CLAW);
    this.world.createCollider(lower, body);

    // Smoother vinyl/PVC tip sleeve (default Average friction combine rule for realistic slip)
    const tip = capsuleFromSegment(
      p2x,
      p2y,
      p2z,
      p3x,
      p3y,
      p3z,
      CRANE_GEOMETRY.tipRadius,
    )
      .setMass(0.07)
      .setFriction(STRENGTH_PRESETS[this.armStrength].tipFriction)
      .setRestitution(0.06)
      .setCollisionGroups(INTERACTION.CLAW)
      .setSolverGroups(INTERACTION.CLAW);
    const tipCol = this.world.createCollider(tip, body);
    this.tipColliders.push(tipCol);

    // Tangential hinge axis t = (sin(yaw), 0, cos(yaw)) so +angle swings downward arm outward
    const localAxis = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    const jointData = RAPIER.JointData.revolute(
      { x: hx, y: hy, z: hz },
      { x: 0, y: 0, z: 0 },
      { x: localAxis.x, y: localAxis.y, z: localAxis.z },
    );
    const joint = this.world.createImpulseJoint(
      jointData,
      this.headBody,
      body,
      true,
    ) as RAPIER.RevoluteImpulseJoint;
    joint.setContactsEnabled(false);
    joint.setLimits(-0.15, 0.62);

    return { body, localAxis, joint };
  }

  public setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    if (this.activePlay && this.phase === 'MOVING') {
      this.classicStep = 0;
    }
  }

  public getControlMode(): ControlMode {
    return this.controlMode;
  }

  public setArmStrength(strength: ArmStrength): void {
    this.armStrength = strength;
    this.applyStrengthTuning();
  }

  public getArmStrength(): ArmStrength {
    return this.armStrength;
  }

  private applyStrengthTuning(): void {
    const f = STRENGTH_PRESETS[this.armStrength].tipFriction;
    for (const col of this.tipColliders) {
      col.setFriction(f);
    }
  }

  public addCredit(amount = 1): void {
    this.credits += amount;
    if (!this.activePlay && this.phase === 'IDLE') {
      this.beginPlayIfCreditsAvailable();
    }
  }

  public getCredits(): number {
    return this.credits;
  }

  public isActivePlay(): boolean {
    return this.activePlay;
  }

  public getPhase(): CranePhase {
    return this.phase;
  }

  public setPlayTimerDuration(seconds: number): void {
    this.playTimerDuration = Math.max(0, seconds);
    if (
      this.phase === 'MOVING' ||
      this.phase === 'MOVING_X' ||
      this.phase === 'MOVING_Z'
    ) {
      this.playTimer = this.playTimerDuration;
    }
  }

  public getPlayTimerDuration(): number {
    return this.playTimerDuration;
  }

  private beginPlayIfCreditsAvailable(): void {
    if (this.credits <= 0) {
      this.setPhase('IDLE');
      this.activePlay = false;
      return;
    }
    this.credits -= 1;
    this.callbacks.onCreditConsumed?.(this.credits);
    this.activePlay = true;
    this.playTimer = this.playTimerDuration;
    this.classicStep = 0;
    this.targetOpenRatio = CRANE_GEOMETRY.restOpenRatio;
    this.setPhase(this.controlMode === 'classic' ? 'MOVING_X' : 'MOVING');
  }

  private setPhase(next: CranePhase): void {
    if (this.phase !== next) {
      this.phase = next;
      this.phaseTimer = 0;
      this.slackTimer = 0;
      this.topPauseActive = false;
      this.topPauseTimer = 0;
      this.callbacks.onPhaseChange?.(next);
    }
  }

  public updateInput(input: InputState, frameDt: number): void {
    const C = CABINET_CONFIG;
    this.prevAnchorX = this.anchorX;
    this.prevAnchorZ = this.anchorZ;
    this.prevAnchorY = this.anchorY;

    if (this.phase === 'IDLE') {
      if (this.credits > 0) {
        this.beginPlayIfCreditsAvailable();
      }
      this.motorVelX = 0;
      this.motorVelZ = 0;
      this.motorVelY = 0;
      return;
    }

    this.phaseTimer += frameDt;

    if (
      this.phase === 'MOVING' ||
      this.phase === 'MOVING_X' ||
      this.phase === 'MOVING_Z'
    ) {
      const timedOut = this.playTimerDuration > 0 && this.playTimer <= 0;
      if (this.playTimerDuration > 0) {
        this.playTimer = Math.max(0, this.playTimer - frameDt);
      }

      if (this.controlMode === 'free') {
        this.setPhase('MOVING');
        this.anchorX = THREE.MathUtils.clamp(
          this.anchorX + input.moveX * GANTRY_SPEED_XZ * frameDt,
          C.craneMinX,
          C.craneMaxX,
        );
        this.anchorZ = THREE.MathUtils.clamp(
          this.anchorZ + input.moveZ * GANTRY_SPEED_XZ * frameDt,
          C.craneMinZ,
          C.craneMaxZ,
        );

        if (input.catchJustPressed || (this.playTimerDuration > 0 && this.playTimer <= 0)) {
          this.startDescent();
        }
      } else {
        // Classic 2-button Japanese UFO Catcher mode (X then Z)
        if (this.classicStep === 0) {
          this.setPhase('MOVING_X');
          const moveRight = input.moveX > 0.25 || input.catchHeld;
          if (moveRight) {
            this.anchorX = THREE.MathUtils.clamp(
              this.anchorX + GANTRY_SPEED_XZ * frameDt,
              C.craneMinX,
              C.craneMaxX,
            );
          }
          if (
            (input.catchJustReleased && this.anchorX > C.craneMinX + 0.06) ||
            this.anchorX >= C.craneMaxX - 0.002
          ) {
            this.classicStep = 1;
            this.setPhase('MOVING_Z');
          }
          if (timedOut || (this.playTimerDuration > 0 && this.playTimer <= 0)) {
            this.startDescent();
          }
        } else if (this.classicStep === 1) {
          this.setPhase('MOVING_Z');
          const moveBack = input.moveZ < -0.25 || input.catchHeld;
          if (moveBack) {
            this.anchorZ = THREE.MathUtils.clamp(
              this.anchorZ - GANTRY_SPEED_XZ * frameDt,
              C.craneMinZ,
              C.craneMaxZ,
            );
          }
          if (
            (input.catchJustReleased && this.anchorZ < C.craneMaxZ - 0.04) ||
            this.anchorZ <= C.craneMinZ + 0.002 ||
            (this.playTimerDuration > 0 && this.playTimer <= 0)
          ) {
            this.classicStep = 2;
            this.startDescent();
          }
        }
      }
    } else if (this.phase === 'DESCENDING') {
      this.targetOpenRatio = 1.0;
      this.anchorY = Math.max(
        C.craneMinDropY,
        this.anchorY - DESCENT_SPEED * frameDt,
      );

      // Manual stop on 2nd Catch button press (after brief grace time)
      if (this.phaseTimer > 0.35 && input.catchJustPressed) {
        this.beginClosing();
      } else if (this.anchorY <= C.craneMinDropY + 0.002) {
        this.beginClosing();
      } else {
        // Slack-cable contact detection: head downward motion actually stalled above anchorY
        const headY = this.headBody.translation().y;
        const headVelY = this.headBody.linvel().y;
        if (
          this.phaseTimer > 0.30 &&
          headY - this.anchorY > 0.042 &&
          headVelY > -0.05
        ) {
          this.slackTimer += frameDt;
          if (this.slackTimer >= 0.10) {
            this.anchorY = Math.max(C.craneMinDropY, headY - 0.005);
            this.beginClosing();
          }
        } else {
          this.slackTimer = Math.max(0, this.slackTimer - frameDt * 2);
        }
      }
    } else if (this.phase === 'CLOSING') {
      this.targetOpenRatio = 0.0;
      // Gently ease upward if near floor so closing tips skim cleanly without jamming
      if (this.anchorY < 0.278) {
        this.anchorY = Math.min(0.278, this.anchorY + 0.06 * frameDt);
      }
      if (this.phaseTimer >= 0.65) {
        const hv = this.headBody.linvel();
        if (Math.hypot(hv.x, hv.z) < 0.02) {
          this.headBody.applyImpulse({ x: 0.035, y: 0, z: -0.025 }, true);
        }
        this.setPhase('LIFTING');
      }
    } else if (this.phase === 'LIFTING') {
      this.targetOpenRatio = 0.0;
      if (!this.topPauseActive) {
        this.anchorY = Math.min(C.craneHomeY, this.anchorY + LIFT_SPEED * frameDt);
        if (this.anchorY >= C.craneHomeY - 0.003) {
          this.anchorY = C.craneHomeY;
          this.topPauseActive = true;
          this.topPauseTimer = 0;
          // Mechanical top-stopper rebound shock
          this.callbacks.onTopStopShock?.();
          this.headBody.applyImpulse({ x: 0.05, y: -0.58, z: -0.04 }, true);
        }
      } else {
        this.topPauseTimer += frameDt;
        if (this.topPauseTimer >= 0.16) {
          this.topPauseActive = false;
          // Gantry start-up horizontal jerk opposite return direction
          const dx = C.chuteDropX - this.anchorX;
          const dz = C.chuteDropZ - this.anchorZ;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.01) {
            this.headBody.applyImpulse(
              {
                x: -(dx / dist) * 0.22,
                y: -0.14,
                z: -(dz / dist) * 0.22,
              },
              true,
            );
          }
          this.setPhase('RETURNING');
        }
      }
    } else if (this.phase === 'RETURNING') {
      this.targetOpenRatio = 0.0;
      const dx = C.chuteDropX - this.anchorX;
      const dz = C.chuteDropZ - this.anchorZ;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.008) {
        this.anchorX = C.chuteDropX;
        this.anchorZ = C.chuteDropZ;
        this.callbacks.onClawActuate?.(false);
        this.setPhase('RELEASING');
      } else {
        const step = Math.min(dist, RETURN_SPEED * frameDt);
        this.anchorX += (dx / dist) * step;
        this.anchorZ += (dz / dist) * step;
      }
    } else if (this.phase === 'RELEASING') {
      this.targetOpenRatio = 0.92;
      if (this.phaseTimer >= 0.95) {
        this.callbacks.onClawActuate?.(true);
        this.setPhase('RESETTING');
      }
    } else if (this.phase === 'RESETTING') {
      this.targetOpenRatio = CRANE_GEOMETRY.restOpenRatio;
      if (this.phaseTimer >= 0.45) {
        this.activePlay = false;
        if (this.credits > 0) {
          this.beginPlayIfCreditsAvailable();
        } else {
          this.setPhase('IDLE');
        }
      }
    }

    const invDt = frameDt > 1e-5 ? 1 / frameDt : 0;
    this.motorVelX = (this.anchorX - this.prevAnchorX) * invDt;
    this.motorVelZ = (this.anchorZ - this.prevAnchorZ) * invDt;
    this.motorVelY = (this.anchorY - this.prevAnchorY) * invDt;
  }

  private startDescent(): void {
    this.callbacks.onClawActuate?.(false);
    this.setPhase('DESCENDING');
  }

  private beginClosing(): void {
    this.callbacks.onClawActuate?.(true);
    this.setPhase('CLOSING');
  }

  public stepPhysics(): void {
    // 1. Pendulum horizontal suspension + crisp vertical winch
    const pos = this.headBody.translation();
    const vel = this.headBody.linvel();
    const mass = this.headBody.mass();

    let kpXZ = 65;
    let kdXZ = 6.2;
    if (
      this.phase === 'LIFTING' ||
      this.phase === 'RETURNING' ||
      this.phase === 'RELEASING'
    ) {
      kpXZ = 28;
      kdXZ = 1.65;
    } else if (this.phase === 'CLOSING') {
      kpXZ = 45;
      kdXZ = 4.2;
    } else if (this.phase === 'DESCENDING') {
      kpXZ = 52;
      kdXZ = 5.0;
    }

    const maxForceXZ = 120;
    const fx = THREE.MathUtils.clamp(
      ((this.anchorX - pos.x) * kpXZ - vel.x * kdXZ) * mass,
      -maxForceXZ,
      maxForceXZ,
    );
    const fz = THREE.MathUtils.clamp(
      ((this.anchorZ - pos.z) * kpXZ - vel.z * kdXZ) * mass,
      -maxForceXZ,
      maxForceXZ,
    );

    const kpY = 280;
    const kdY = 28;
    const maxForceY = 180;
    let totalClawMass = 0;
    for (const cb of this.clawBodies) {
      totalClawMass += cb.mass();
    }
    const clawGravityComp = totalClawMass * 0.35 * 9.81;
    const fy = THREE.MathUtils.clamp(
      ((this.anchorY - pos.y) * kpY + (this.motorVelY - vel.y) * kdY) * mass +
        clawGravityComp,
      -maxForceY,
      maxForceY,
    );

    this.headBody.resetForces(true);
    this.headBody.addForce({ x: fx, y: fy, z: fz }, true);

    // 2. Cable-aligned rotational pendulum (stable explicit PD gains, zero idle jitter)
    const hRot = this.headBody.rotation();
    _qHead.set(hRot.x, hRot.y, hRot.z, hRot.w);

    const cableLen = Math.max(0.24, CABINET_CONFIG.ceilingY - 0.04 - pos.y);
    const targetPitchX = THREE.MathUtils.clamp(-(pos.z - this.anchorZ) / cableLen, -0.18, 0.18);
    const targetRollZ = THREE.MathUtils.clamp((pos.x - this.anchorX) / cableLen, -0.18, 0.18);
    _qTarget.setFromEuler(_euler.set(targetPitchX, 0, targetRollZ, 'XYZ'));

    _qHeadInv.copy(_qHead).invert();
    _qErr.copy(_qTarget).multiply(_qHeadInv);
    if (_qErr.w < 0) {
      _qErr.set(-_qErr.x, -_qErr.y, -_qErr.z, -_qErr.w);
    }

    const angVel = this.headBody.angvel();
    const kRotXZ = 2.4;
    const dRotXZ = 0.14;
    const kRotY = 1.4;
    const dRotY = 0.12;
    this.headBody.resetTorques(true);
    this.headBody.addTorque(
      {
        x: THREE.MathUtils.clamp(_qErr.x * 2 * kRotXZ - angVel.x * dRotXZ, -2.4, 2.4),
        y: THREE.MathUtils.clamp(_qErr.y * 2 * kRotY - angVel.y * dRotY, -2.4, 2.4),
        z: THREE.MathUtils.clamp(_qErr.z * 2 * kRotXZ - angVel.z * dRotXZ, -2.4, 2.4),
      },
      true,
    );

    // 3. Three-stage revolute claw torque drives (CLOSING -> LIFTING -> RETURNING)
    const tuning = STRENGTH_PRESETS[this.armStrength];
    let maxTorque = tuning.closeTorqueMax;
    if (this.phase === 'LIFTING') {
      maxTorque = tuning.liftTorqueMax;
    } else if (this.phase === 'RETURNING') {
      maxTorque = tuning.carryTorqueMax;
    }

    const targetAngle =
      this.targetOpenRatio === 0.0
        ? -0.34
        : THREE.MathUtils.lerp(
            CRANE_GEOMETRY.closedAngle,
            CRANE_GEOMETRY.openAngle,
            this.targetOpenRatio,
          );

    for (let i = 0; i < this.clawBodies.length; i++) {
      this.driveClaw(this.clawBodies[i], this.clawLocalAxes[i], targetAngle, maxTorque);
    }
  }

  private driveClaw(
    clawBody: RAPIER.RigidBody,
    localAxis: THREE.Vector3,
    targetAngle: number,
    maxTorque: number,
  ): void {
    const cRot = clawBody.rotation();
    _qClaw.set(cRot.x, cRot.y, cRot.z, cRot.w);

    // qRel = inv(qHead) * qClaw
    _qRel.copy(_qHeadInv).multiply(_qClaw);
    if (_qRel.w < 0) {
      _qRel.set(-_qRel.x, -_qRel.y, -_qRel.z, -_qRel.w);
    }
    const sinHalf =
      _qRel.x * localAxis.x + _qRel.y * localAxis.y + _qRel.z * localAxis.z;
    const angle = 2 * Math.atan2(sinHalf, _qRel.w);

    _worldAxis.copy(localAxis).applyQuaternion(_qHead).normalize();
    const hAng = this.headBody.angvel();
    const cAng = clawBody.angvel();
    const relVel =
      (cAng.x - hAng.x) * _worldAxis.x +
      (cAng.y - hAng.y) * _worldAxis.y +
      (cAng.z - hAng.z) * _worldAxis.z;

    const kp = 4.2;
    const kd = 0.11;
    const torqueMag = THREE.MathUtils.clamp(
      (targetAngle - angle) * kp - relVel * kd,
      -maxTorque,
      maxTorque,
    );

    const tx = _worldAxis.x * torqueMag;
    const ty = _worldAxis.y * torqueMag;
    const tz = _worldAxis.z * torqueMag;

    clawBody.resetTorques(true);
    clawBody.addTorque({ x: tx, y: ty, z: tz }, true);
    this.headBody.addTorque({ x: -tx, y: -ty, z: -tz }, true);
  }

  public getTelemetry(): CraneTelemetry {
    return {
      phase: this.phase,
      anchorX: this.anchorX,
      anchorY: this.anchorY,
      anchorZ: this.anchorZ,
      motorVelX: this.motorVelX,
      motorVelZ: this.motorVelZ,
      motorVelY: this.motorVelY,
      clawsClosing: this.phase === 'CLOSING' || this.phase === 'LIFTING',
      clawsOpening: this.phase === 'DESCENDING' || this.phase === 'RELEASING',
      classicStep: this.classicStep,
      playTimer: this.playTimer,
      playTimerMax: this.playTimerDuration,
    };
  }
}
