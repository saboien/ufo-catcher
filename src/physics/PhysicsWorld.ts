import RAPIER from '@dimforge/rapier3d-compat';

/**
 * Interior playfield & chute dimensions (1 unit = 1 meter).
 * Shared between physics colliders, crane limits, and 3D cabinet mesh.
 */
export const CABINET_CONFIG = {
  playMinX: -0.80,
  playMaxX: 0.80,
  playMinZ: -0.42,
  playMaxZ: 0.42,
  floorY: 0.0,
  ceilingY: 0.92,

  // Front-left drop chute hole: X in [-0.80, -0.38], Z in [+0.06, +0.42]
  chuteMaxX: -0.38,
  chuteMinZ: 0.06,
  chuteDropX: -0.58,
  chuteDropZ: 0.24,
  chuteBarrierHeight: 0.095,
  chuteBarrierThickness: 0.016,
  chuteFloorWinY: -0.22,
  chuteDespawnY: -0.60,

  // Crane travel bounds inside glass (clearance for 3-claw radial footprint)
  craneMinX: -0.58,
  craneMaxX: 0.58,
  craneMinZ: -0.22,
  craneMaxZ: 0.27,
  craneHomeY: 0.70,
  craneMinDropY: 0.245,
} as const;

// 16-bit membership + 16-bit filter mask helper for Rapier InteractionGroups
export function makeInteractionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const COLLISION_GROUP = {
  CABINET: 0x0001,
  PRIZE: 0x0002,
  CRANE_HEAD: 0x0004,
  CLAW: 0x0008,
} as const;

export const INTERACTION = {
  CABINET: makeInteractionGroups(
    COLLISION_GROUP.CABINET,
    COLLISION_GROUP.PRIZE | COLLISION_GROUP.CRANE_HEAD | COLLISION_GROUP.CLAW,
  ),
  PRIZE: makeInteractionGroups(
    COLLISION_GROUP.PRIZE,
    COLLISION_GROUP.CABINET |
      COLLISION_GROUP.PRIZE |
      COLLISION_GROUP.CRANE_HEAD |
      COLLISION_GROUP.CLAW,
  ),
  CRANE_HEAD: makeInteractionGroups(
    COLLISION_GROUP.CRANE_HEAD,
    COLLISION_GROUP.CABINET | COLLISION_GROUP.PRIZE,
  ),
  // Claws collide with prizes and cabinet, NOT with crane head or each other
  CLAW: makeInteractionGroups(
    COLLISION_GROUP.CLAW,
    COLLISION_GROUP.CABINET | COLLISION_GROUP.PRIZE,
  ),
} as const;

export type ImpactCallback = (intensity: number, colliderHandle: number) => void;

export class PhysicsWorld {
  public readonly world: RAPIER.World;
  public readonly eventQueue: RAPIER.EventQueue;

  private readonly fixedDt = 1 / 120;
  private accumulator = 0;
  private readonly maxSubsteps = 8;
  private readonly impactListeners = new Set<ImpactCallback>();
  private readonly cabinetColliders = new Set<number>();

  private constructor(world: RAPIER.World) {
    this.world = world;
    this.world.timestep = this.fixedDt;
    this.world.numSolverIterations = 8;
    this.world.numAdditionalFrictionIterations = 6;
    this.world.numInternalPgsIterations = 2;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.buildCabinetColliders();
  }

  public static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    return new PhysicsWorld(world);
  }

  public onImpact(cb: ImpactCallback): () => void {
    this.impactListeners.add(cb);
    return () => this.impactListeners.delete(cb);
  }

  private addStaticCuboid(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    friction = 0.45,
    restitution = 0.08,
  ): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setFriction(friction)
      .setRestitution(restitution)
      .setCollisionGroups(INTERACTION.CABINET)
      .setSolverGroups(INTERACTION.CABINET);
    const col = this.world.createCollider(desc);
    this.cabinetColliders.add(col.handle);
    return col;
  }

  private buildCabinetColliders(): void {
    const C = CABINET_CONFIG;
    const floorHalfT = 0.05;
    const floorCenterY = C.floorY - floorHalfT;

    // 1. Floor split into two non-overlapping slabs around the front-left drop chute
    // Right slab: X in [chuteMaxX, playMaxX], Z in [playMinZ, playMaxZ]
    const rightW = C.playMaxX - C.chuteMaxX;
    const fullD = C.playMaxZ - C.playMinZ;
    this.addStaticCuboid(
      C.chuteMaxX + rightW / 2,
      floorCenterY,
      (C.playMinZ + C.playMaxZ) / 2,
      rightW / 2,
      floorHalfT,
      fullD / 2,
      0.55,
      0.05,
    );

    // Back-left slab: X in [playMinX, chuteMaxX], Z in [playMinZ, chuteMinZ]
    const leftW = C.chuteMaxX - C.playMinX;
    const backD = C.chuteMinZ - C.playMinZ;
    this.addStaticCuboid(
      C.playMinX + leftW / 2,
      floorCenterY,
      C.playMinZ + backD / 2,
      leftW / 2,
      floorHalfT,
      backD / 2,
      0.55,
      0.05,
    );

    // 2. Transparent acrylic drop chute barrier walls (smooth low-medium friction)
    const barHalfH = C.chuteBarrierHeight / 2;
    const barHalfT = C.chuteBarrierThickness / 2;
    const barCenterY = C.floorY + barHalfH;
    const chuteD = C.playMaxZ - C.chuteMinZ;
    const chuteW = C.chuteMaxX - C.playMinX;

    // Right edge of chute (along Z)
    this.addStaticCuboid(
      C.chuteMaxX + barHalfT,
      barCenterY,
      C.chuteMinZ + chuteD / 2,
      barHalfT,
      barHalfH,
      chuteD / 2,
      0.32,
      0.05,
    );

    // Back edge of chute (along X)
    this.addStaticCuboid(
      C.playMinX + chuteW / 2,
      barCenterY,
      C.chuteMinZ - barHalfT,
      chuteW / 2,
      barHalfH,
      barHalfT,
      0.32,
      0.05,
    );

    // 3. Outer cabinet enclosure walls (thick so fast objects never tunnel)
    const wallT = 0.10;
    const wallHalfT = wallT / 2;
    const wallHeight = 1.45;
    const wallHalfH = wallHeight / 2;
    const wallCenterY = C.floorY + wallHalfH - 0.1;
    const fullW = C.playMaxX - C.playMinX;

    // Left glass
    this.addStaticCuboid(
      C.playMinX - wallHalfT,
      wallCenterY,
      0,
      wallHalfT,
      wallHalfH,
      fullD / 2 + wallT,
      0.2,
      0.1,
    );
    // Right glass
    this.addStaticCuboid(
      C.playMaxX + wallHalfT,
      wallCenterY,
      0,
      wallHalfT,
      wallHalfH,
      fullD / 2 + wallT,
      0.2,
      0.1,
    );
    // Back mirror wall
    this.addStaticCuboid(
      0,
      wallCenterY,
      C.playMinZ - wallHalfT,
      fullW / 2 + wallT,
      wallHalfH,
      wallHalfT,
      0.25,
      0.1,
    );
    // Front glass
    this.addStaticCuboid(
      0,
      wallCenterY,
      C.playMaxZ + wallHalfT,
      fullW / 2 + wallT,
      wallHalfH,
      wallHalfT,
      0.2,
      0.1,
    );

    // 4. Chute funnel walls below Y=0 down to Y=-0.65 so won prizes drop straight down
    const funnelH = 0.65;
    const funnelCenterY = -funnelH / 2;
    // Right funnel wall
    this.addStaticCuboid(
      C.chuteMaxX + barHalfT,
      funnelCenterY,
      C.chuteMinZ + chuteD / 2,
      barHalfT,
      funnelH / 2,
      chuteD / 2,
      0.25,
      0.05,
    );
    // Back funnel wall
    this.addStaticCuboid(
      C.playMinX + chuteW / 2,
      funnelCenterY,
      C.chuteMinZ - barHalfT,
      chuteW / 2,
      funnelH / 2,
      barHalfT,
      0.25,
      0.05,
    );
    // Left funnel wall
    this.addStaticCuboid(
      C.playMinX - wallHalfT,
      funnelCenterY,
      C.chuteMinZ + chuteD / 2,
      wallHalfT,
      funnelH / 2,
      chuteD / 2 + wallT,
      0.25,
      0.05,
    );
    // Front funnel wall
    this.addStaticCuboid(
      C.playMinX + chuteW / 2,
      funnelCenterY,
      C.playMaxZ + wallHalfT,
      chuteW / 2 + wallT,
      funnelH / 2,
      wallHalfT,
      0.25,
      0.05,
    );
  }

  public step(deltaSec: number, onSubstep: (dt: number) => void): void {
    const clampedDelta = Math.min(deltaSec, 0.05);
    this.accumulator += clampedDelta;

    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSubsteps) {
      onSubstep(this.fixedDt);
      this.world.step(this.eventQueue);
      this.drainContactEvents();
      this.accumulator -= this.fixedDt;
      steps++;
    }

    // Prevent spiral of death on slow frames
    if (steps >= this.maxSubsteps) {
      this.accumulator = 0;
    }
  }

  private drainContactEvents(): void {
    this.eventQueue.drainContactForceEvents((ev) => {
      const mag = ev.totalForceMagnitude();
      if (mag > 6.5) {
        const intensity = Math.min(1, (mag - 6.5) / 45);
        const h1 = ev.collider1();
        const h2 = ev.collider2();
        const target = this.cabinetColliders.has(h1) ? h2 : h1;
        for (const cb of this.impactListeners) {
          cb(intensity, target);
        }
      }
    });
  }

  public dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
