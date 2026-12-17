import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { PrizeKind, PrizeMetadata, StagePreset } from '../types';
import { CABINET_CONFIG, INTERACTION, PhysicsWorld } from './PhysicsWorld';

export interface ActivePrize {
  meta: PrizeMetadata;
  body: RAPIER.RigidBody;
  mesh: THREE.Group;
  wonTriggered: boolean;
}

const MAX_PRIZES = 80;

const _tmpVec = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();

function createPlushBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 100 + Math.floor(Math.random() * 140);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createPlushFaceTexture(baseColor: string, cheekColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle plush fiber speckles
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Front face centered at UV (0.5, 0.5) -> SphereGeometry phiStart=0 puts +Z at U=0.25 or U=0.5 depending on rotation
  // We place the face at x=256, y=256 and orient the head sphere so UV(0.5,0.5) faces +Z.
  const cx = 256;
  const cy = 262;

  // Muzzle oval
  ctx.fillStyle = '#fff5ea';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 28, 46, 34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheeks
  ctx.fillStyle = cheekColor;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(cx - 58, cy + 16, 20, 13, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + 58, cy + 16, 20, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Glossy eyes
  for (const ex of [cx - 38, cx + 38]) {
    ctx.fillStyle = '#1b1412';
    ctx.beginPath();
    ctx.arc(ex, cy - 8, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex - 4, cy - 13, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex + 4, cy - 3, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose & mouth
  ctx.fillStyle = '#3b241c';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 16, 11, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3b241c';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - 10, cy + 29, 10, 0.1 * Math.PI, 0.9 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 10, cy + 29, 10, 0.1 * Math.PI, 0.9 * Math.PI);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCushionTexture(bg: string, stripe: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Cute pastel polka dots
  ctx.fillStyle = stripe;
  ctx.globalAlpha = 0.28;
  for (let y = 32; y < 512; y += 64) {
    for (let x = 32; x < 512; x += 64) {
      ctx.beginPath();
      ctx.arc(x + ((y / 64) % 2) * 32, y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // Sleeping kawaii face on top
  ctx.strokeStyle = '#3a2a28';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(210, 240, 20, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(302, 240, 20, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  ctx.fillStyle = '#ff87a2';
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.ellipse(180, 265, 22, 12, 0, 0, Math.PI * 2);
  ctx.ellipse(332, 265, 22, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  ctx.arc(256, 268, 12, 0.1 * Math.PI, 0.9 * Math.PI);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFigureBoxMaterials(variant: number): THREE.MeshStandardMaterial[] {
  const palettes = [
    {
      title: 'STARLIGHT ALICE',
      sub: 'プレミアムフィギュア',
      accent: '#ff3d9a',
      bg1: '#1a1033',
      bg2: '#552288',
    },
    {
      title: 'AZURE KNIGHT',
      sub: 'EXスケールフィギュア',
      accent: '#00d8ff',
      bg1: '#0a1b2e',
      bg2: '#144c7a',
    },
    {
      title: 'CYBER NEKO',
      sub: '限定カラーVer.',
      accent: '#ffd000',
      bg1: '#1c1824',
      bg2: '#6b2548',
    },
  ];
  const p = palettes[variant % palettes.length];

  const makeFace = (drawFn: (ctx: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    drawFn(ctx);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.24,
      metalness: 0.08,
    });
  };

  const frontMat = makeFace((ctx) => {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, p.bg1);
    grad.addColorStop(1, p.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Metallic border
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, 476, 476);

    // Clear display window graphic
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(58, 92, 396, 275);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 4;
    ctx.strokeRect(58, 92, 396, 275);

    // Stylized figure silhouette
    ctx.fillStyle = p.accent;
    ctx.beginPath();
    ctx.arc(256, 175, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(256, 215);
    ctx.lineTo(185, 355);
    ctx.lineTo(327, 355);
    ctx.closePath();
    ctx.fill();

    // Shine streak across window
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(95, 92);
    ctx.lineTo(155, 92);
    ctx.lineTo(75, 367);
    ctx.lineTo(58, 367);
    ctx.closePath();
    ctx.fill();

    // Title banner
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.title, 256, 65);

    ctx.fillStyle = p.accent;
    ctx.fillRect(58, 385, 396, 46);
    ctx.fillStyle = '#0e0c15';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(p.sub, 256, 417);

    ctx.fillStyle = '#ddd';
    ctx.font = '18px sans-serif';
    ctx.fillText('AMUSEMENT PRIZE ONLY', 256, 466);
  });

  const sideMat = makeFace((ctx) => {
    ctx.fillStyle = p.bg1;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = p.accent;
    ctx.fillRect(0, 0, 44, 512);
    ctx.fillRect(468, 0, 44, 512);
    ctx.save();
    ctx.translate(256, 256);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.title, 0, 14);
    ctx.restore();
  });

  const topMat = makeFace((ctx) => {
    ctx.fillStyle = p.bg2;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 24, 464, 464);
    ctx.fillStyle = p.accent;
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PRIZE', 256, 230);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('UFO CATCHER', 256, 290);
  });

  const backMat = makeFace((ctx) => {
    ctx.fillStyle = p.bg1;
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(48, 360, 170, 96);
    ctx.fillStyle = '#111111';
    for (let x = 62; x < 204; x += 9) {
      ctx.fillRect(x, 374, (x % 3) + 2, 68);
    }
    ctx.fillStyle = '#ccc';
    ctx.font = '20px sans-serif';
    ctx.fillText('対象年齢 15歳以上', 50, 110);
    ctx.fillText('非売品 / NOT FOR SALE', 50, 148);
  });

  // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z
  return [sideMat, sideMat, topMat, topMat, frontMat, backMat];
}

function createSnackTinTexture(variant: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const isGold = variant % 2 === 0;
  ctx.fillStyle = isGold ? '#d92838' : '#1b5fd1';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = '#ffd24c';
  ctx.fillRect(0, 26, 512, 18);
  ctx.fillRect(0, 212, 512, 18);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isGold ? 'ARCADE CRUNCH' : 'GALAXY CHOCO', 256, 118);
  ctx.fillStyle = '#ffd24c';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('プレミアムアソート缶', 256, 168);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PrizeFactory {
  private readonly world: RAPIER.World;
  private readonly scene: THREE.Scene;
  private readonly plushBumpTex: THREE.CanvasTexture;
  private readonly plushFaceCache = new Map<string, THREE.CanvasTexture>();
  private readonly cushionTexCache = new Map<string, THREE.CanvasTexture>();
  private readonly figureBoxMatCache = new Map<number, THREE.MeshStandardMaterial[]>();
  private readonly snackTinTexCache = new Map<number, THREE.CanvasTexture>();
  private readonly prizes: ActivePrize[] = [];
  private nextId = 1;
  private onPrizeWon?: (meta: PrizeMetadata) => void;

  constructor(
    physicsWorld: PhysicsWorld,
    scene: THREE.Scene,
    onPrizeWon?: (meta: PrizeMetadata) => void,
  ) {
    this.world = physicsWorld.world;
    this.scene = scene;
    this.onPrizeWon = onPrizeWon;
    this.plushBumpTex = createPlushBumpTexture();
  }

  private getPlushFaceTexture(baseColor: string, cheekColor: string): THREE.CanvasTexture {
    const key = `${baseColor}|${cheekColor}`;
    let tex = this.plushFaceCache.get(key);
    if (!tex) {
      tex = createPlushFaceTexture(baseColor, cheekColor);
      this.plushFaceCache.set(key, tex);
    }
    return tex;
  }

  private getCushionTexture(bg: string, stripe: string): THREE.CanvasTexture {
    const key = `${bg}|${stripe}`;
    let tex = this.cushionTexCache.get(key);
    if (!tex) {
      tex = createCushionTexture(bg, stripe);
      this.cushionTexCache.set(key, tex);
    }
    return tex;
  }

  private getFigureBoxMaterials(variant: number): THREE.MeshStandardMaterial[] {
    const key = variant % 3;
    let mats = this.figureBoxMatCache.get(key);
    if (!mats) {
      mats = createFigureBoxMaterials(key);
      this.figureBoxMatCache.set(key, mats);
    }
    return mats;
  }

  private getSnackTinTexture(variant: number): THREE.CanvasTexture {
    const key = variant % 2;
    let tex = this.snackTinTexCache.get(key);
    if (!tex) {
      tex = createSnackTinTexture(key);
      this.snackTinTexCache.set(key, tex);
    }
    return tex;
  }

  public clearAll(): void {
    for (const p of this.prizes) {
      this.world.removeRigidBody(p.body);
      this.scene.remove(p.mesh);
    }
    this.prizes.length = 0;
  }

  private getPoolForPreset(preset: StagePreset): PrizeKind[] {
    const mixPool: PrizeKind[] = [
      'bear',
      'figureBox',
      'bunny',
      'capsule',
      'cushion',
      'snackTin',
      'bear',
      'figureBox',
      'capsule',
      'bunny',
      'cushion',
      'figureBox',
      'snackTin',
      'bear',
      'capsule',
      'bunny',
      'cushion',
    ];

    const plushPool: PrizeKind[] = [
      'bear',
      'bunny',
      'cushion',
      'bear',
      'bunny',
      'cushion',
      'bear',
      'bunny',
      'bear',
      'cushion',
      'bunny',
      'bear',
      'cushion',
      'bunny',
      'bear',
      'bunny',
      'cushion',
    ];

    const boxPool: PrizeKind[] = [
      'figureBox',
      'snackTin',
      'figureBox',
      'capsule',
      'figureBox',
      'snackTin',
      'figureBox',
      'figureBox',
      'snackTin',
      'capsule',
      'figureBox',
      'snackTin',
      'figureBox',
      'capsule',
      'figureBox',
      'snackTin',
      'figureBox',
    ];

    return preset === 'plush' ? plushPool : preset === 'box' ? boxPool : mixPool;
  }

  public spawnPreset(preset: StagePreset): void {
    this.clearAll();

    // Curated positions avoiding chute hole (X < -0.34 && Z > 0.03) and center megaBear slot
    const slots: { x: number; y: number; z: number; yaw: number }[] = [
      // Right next to chute barrier (tempting targets!)
      { x: -0.26, y: 0.09, z: 0.24, yaw: 0.4 },
      { x: -0.25, y: 0.09, z: 0.02, yaw: -0.3 },
      { x: -0.56, y: 0.09, z: -0.06, yaw: 0.2 },
      // Front & right-front
      { x: -0.08, y: 0.09, z: 0.24, yaw: -0.5 },
      { x: 0.38, y: 0.09, z: 0.24, yaw: 0.6 },
      { x: 0.60, y: 0.09, z: 0.18, yaw: 0.5 },
      // Mid row
      { x: -0.08, y: 0.09, z: -0.02, yaw: 0.8 },
      { x: 0.40, y: 0.09, z: -0.02, yaw: 0.3 },
      { x: 0.62, y: 0.09, z: -0.04, yaw: -0.4 },
      // Back row
      { x: -0.62, y: 0.09, z: -0.24, yaw: 0.5 },
      { x: -0.36, y: 0.09, z: -0.25, yaw: -0.4 },
      { x: -0.10, y: 0.09, z: -0.24, yaw: 0.2 },
      { x: 0.15, y: 0.09, z: -0.25, yaw: -0.6 },
      { x: 0.39, y: 0.09, z: -0.24, yaw: 0.1 },
      { x: 0.62, y: 0.09, z: -0.25, yaw: -0.3 },
      // Elevated second-layer prize
      { x: 0.48, y: 0.23, z: -0.14, yaw: -0.35 },
    ];

    const pool = this.getPoolForPreset(preset);

    slots.forEach((slot, i) => {
      const kind = pool[i % pool.length];
      this.spawnPrize(kind, slot.x, slot.y, slot.z, slot.yaw, i);
    });

    // Oversized boss prize with hookable hollow tag loop
    this.spawnPrize('megaBear', 0.14, 0.16, 0.04, 0.15, 0);
  }

  public refillPrizes(preset: StagePreset, count = 6): number {
    const available = Math.max(0, MAX_PRIZES - this.prizes.length);
    const toSpawn = Math.min(count, available);
    if (toSpawn <= 0) return 0;

    const pool = this.getPoolForPreset(preset);
    const hasMegaBear = this.prizes.some((p) => p.meta.kind === 'megaBear' && !p.wonTriggered);
    let spawned = 0;

    for (let i = 0; i < toSpawn; i++) {
      let x = 0;
      let z = 0;
      for (let attempt = 0; attempt < 20; attempt++) {
        x = -0.62 + Math.random() * 1.24;
        z = -0.26 + Math.random() * 0.50;
        if (!(x < -0.30 && z > 0.0)) break;
      }
      if (x < -0.30 && z > 0.0) {
        x = 0.05 + Math.random() * 0.50;
      }

      // Drop cleanly above the highest nearby prize so refills stack into a mountain
      let localTopY = 0;
      for (const existing of this.prizes) {
        if (existing.wonTriggered) continue;
        const ep = existing.body.translation();
        if (Math.hypot(ep.x - x, ep.z - z) < 0.20) {
          localTopY = Math.max(localTopY, ep.y);
        }
      }
      const y = Math.min(
        CABINET_CONFIG.craneHomeY - 0.12,
        Math.max(0.32, localTopY + 0.14 + (i % 2) * 0.03),
      );
      const yaw = Math.random() * Math.PI * 2;
      const variant = this.nextId + i;
      const spawnBoss = i === 0 && !hasMegaBear;
      const kind: PrizeKind = spawnBoss ? 'megaBear' : pool[variant % pool.length];
      this.spawnPrize(kind, x, y, z, yaw, variant);
      spawned++;
    }

    return spawned;
  }

  private spawnPrize(
    kind: PrizeKind,
    x: number,
    y: number,
    z: number,
    yaw: number,
    variant: number,
  ): void {
    const id = this.nextId++;
    const quat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      yaw,
    );

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setLinearDamping(0.65)
      .setAngularDamping(1.1);
    const body = this.world.createRigidBody(bodyDesc);

    const mesh = new THREE.Group();
    let meta: PrizeMetadata;

    switch (kind) {
      case 'bear':
        meta = this.buildBear(id, variant, body, mesh);
        break;
      case 'bunny':
        meta = this.buildBunny(id, variant, body, mesh);
        break;
      case 'figureBox':
        meta = this.buildFigureBox(id, variant, body, mesh);
        break;
      case 'capsule':
        meta = this.buildCapsule(id, variant, body, mesh);
        break;
      case 'cushion':
        meta = this.buildCushion(id, variant, body, mesh);
        break;
      case 'snackTin':
        meta = this.buildSnackTin(id, variant, body, mesh);
        break;
      case 'megaBear':
        meta = this.buildMegaBear(id, body, mesh);
        break;
    }

    mesh.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    mesh.position.set(x, y, z);
    mesh.quaternion.copy(quat);
    this.scene.add(mesh);

    this.prizes.push({ meta, body, mesh, wonTriggered: false });
  }

  private configurePrizeCollider(
    desc: RAPIER.ColliderDesc,
    mass: number,
    friction: number,
    restitution: number,
  ): RAPIER.ColliderDesc {
    return desc
      .setMass(mass)
      .setFriction(friction)
      .setRestitution(restitution)
      .setCollisionGroups(INTERACTION.PRIZE)
      .setSolverGroups(INTERACTION.PRIZE)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(5.5);
  }

  /**
   * Attaches a large physically hollow U-frame hanging loop (ペラ輪 / 大きめタグ)
   * with a ~5.6 x 5.2 cm opening exclusively to oversized boss prizes so a
   * well-aimed claw tip can hook inside it and drag/lift the prize.
   */
  private attachHookTag(
    body: RAPIER.RigidBody,
    group: THREE.Group,
    baseX: number,
    baseY: number,
    baseZ: number,
    accentColor: string,
  ): void {
    const holeW = 0.056;
    const holeH = 0.052;
    const barHalf = 0.0038;
    const barHalfZ = 0.0042;

    const loopMat = new THREE.MeshPhysicalMaterial({
      color: '#f8fafc',
      roughness: 0.25,
      metalness: 0.05,
      clearcoat: 0.6,
    });
    const flagMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.45,
      metalness: 0.1,
    });

    const postOffsets = [-(holeW / 2 + barHalf), holeW / 2 + barHalf];
    for (const dx of postOffsets) {
      const postMesh = new THREE.Mesh(
        new THREE.BoxGeometry(barHalf * 2, holeH, barHalfZ * 2),
        loopMat,
      );
      postMesh.position.set(baseX + dx, baseY + holeH / 2, baseZ);
      group.add(postMesh);

      this.world.createCollider(
        this.configurePrizeCollider(
          RAPIER.ColliderDesc.cuboid(barHalf, holeH / 2, barHalfZ).setTranslation(
            baseX + dx,
            baseY + holeH / 2,
            baseZ,
          ),
          0.0025,
          0.48,
          0.05,
        ),
        body,
      );
    }

    // Top cross-bar leaving the interior hole physically open
    const topW = holeW + barHalf * 4;
    const topMesh = new THREE.Mesh(
      new THREE.BoxGeometry(topW, barHalf * 2, barHalfZ * 2),
      loopMat,
    );
    topMesh.position.set(baseX, baseY + holeH + barHalf, baseZ);
    group.add(topMesh);

    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.cuboid(topW / 2, barHalf, barHalfZ).setTranslation(
          baseX,
          baseY + holeH + barHalf,
          baseZ,
        ),
        0.0025,
        0.48,
        0.05,
      ),
      body,
    );

    // Small decorative colored price/prize flag on outer side (does not block hole)
    const flagMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.020, 0.018, 0.0025),
      flagMat,
    );
    flagMesh.position.set(
      baseX + holeW / 2 + barHalf * 2 + 0.010,
      baseY + holeH * 0.58,
      baseZ,
    );
    group.add(flagMesh);
  }

  private buildBear(
    id: number,
    variant: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const colors = [
      { fur: '#b87642', belly: '#f6dec6', cheek: '#ff7a90', name: 'ふわふわクマぬいぐるみ' },
      { fur: '#f2e8dc', belly: '#ffffff', cheek: '#ff8da8', name: 'ミルクベアーぬいぐるみ' },
      { fur: '#6c4936', belly: '#e4c7ad', cheek: '#ff748c', name: 'チョコベアーぬいぐるみ' },
    ];
    const pal = colors[variant % colors.length];

    const furMat = new THREE.MeshStandardMaterial({
      color: pal.fur,
      roughness: 0.92,
      metalness: 0.0,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.004,
    });
    const bellyMat = new THREE.MeshStandardMaterial({
      color: pal.belly,
      roughness: 0.9,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.003,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.getPlushFaceTexture(pal.fur, pal.cheek),
      roughness: 0.88,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.003,
    });

    // Body
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 16), furMat);
    torso.scale.set(1.0, 1.15, 0.9);
    torso.position.set(0, -0.012, 0);
    group.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 14), bellyMat);
    belly.scale.set(0.95, 1.1, 0.55);
    belly.position.set(0, -0.014, 0.035);
    group.add(belly);

    // Head (rotated -PI/2 around Y so UV center 0.5 faces +Z)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.048, 22, 18), faceMat);
    head.rotation.y = -Math.PI / 2;
    head.position.set(0, 0.064, 0.005);
    group.add(head);

    // Ears
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.02, 14, 12), furMat);
      ear.position.set(sx * 0.038, 0.104, 0.002);
      group.add(ear);

      // Arms
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.03, 6, 10), furMat);
      arm.rotation.z = sx * 0.65;
      arm.position.set(sx * 0.054, 0.012, 0.014);
      group.add(arm);

      // Legs
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.026, 6, 10), furMat);
      leg.rotation.x = Math.PI / 2 - 0.3;
      leg.position.set(sx * 0.032, -0.056, 0.032);
      group.add(leg);
    }

    // Bowtie accent
    const bowMat = new THREE.MeshStandardMaterial({ color: '#e63962', roughness: 0.45 });
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.016, 0.014), bowMat);
    bow.position.set(0, 0.028, 0.048);
    group.add(bow);

    // Physics colliders
    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.capsule(0.028, 0.052).setTranslation(0, -0.01, 0),
        0.16,
        0.92,
        0.04,
      ),
      body,
    );
    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.ball(0.048).setTranslation(0, 0.064, 0.005),
        0.08,
        0.92,
        0.04,
      ),
      body,
    );

    return {
      id,
      kind: 'bear',
      name: pal.name,
      rarity: '★3 PLUSH',
      colorHex: pal.fur,
      points: 300,
    };
  }

  private buildBunny(
    id: number,
    variant: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const colors = [
      { fur: '#f9b7d0', cheek: '#ff5e8e', name: 'さくらウサギぬいぐるみ' },
      { fur: '#bcecd8', cheek: '#ff85a2', name: 'ミントバニーぬいぐるみ' },
    ];
    const pal = colors[variant % colors.length];

    const furMat = new THREE.MeshStandardMaterial({
      color: pal.fur,
      roughness: 0.92,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.004,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.getPlushFaceTexture(pal.fur, pal.cheek),
      roughness: 0.88,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.003,
    });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.052, 20, 16), furMat);
    torso.scale.set(0.95, 1.15, 0.9);
    torso.position.set(0, -0.014, 0);
    group.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 22, 18), faceMat);
    head.rotation.y = -Math.PI / 2;
    head.position.set(0, 0.06, 0.004);
    group.add(head);

    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.056, 6, 10), furMat);
      ear.rotation.z = sx * -0.18;
      ear.rotation.x = 0.14;
      ear.position.set(sx * 0.024, 0.125, -0.002);
      group.add(ear);

      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.017, 12, 10), furMat);
      paw.position.set(sx * 0.046, 0.004, 0.024);
      group.add(paw);
    }

    const tail = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 12, 10),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }),
    );
    tail.position.set(0, -0.036, -0.048);
    group.add(tail);

    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.capsule(0.026, 0.049).setTranslation(0, -0.012, 0),
        0.15,
        0.92,
        0.04,
      ),
      body,
    );
    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.ball(0.045).setTranslation(0, 0.06, 0.004),
        0.08,
        0.92,
        0.04,
      ),
      body,
    );

    return {
      id,
      kind: 'bunny',
      name: pal.name,
      rarity: '★3 PLUSH',
      colorHex: pal.fur,
      points: 320,
    };
  }

  private buildFigureBox(
    id: number,
    variant: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const w = 0.105;
    const h = 0.145;
    const d = 0.078;
    const mats = this.getFigureBoxMaterials(variant);
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    group.add(box);

    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.roundCuboid(w / 2 - 0.004, h / 2 - 0.004, d / 2 - 0.004, 0.004),
        0.34,
        0.58,
        0.06,
      ),
      body,
    );
    const colors = ['#ff3d9a', '#00d8ff', '#ffd000'];

    const names = [
      '星屑のアリス フィギュア',
      '蒼穹のナイト フィギュア',
      'サイバーネコ 限定フィギュア',
    ];

    return {
      id,
      kind: 'figureBox',
      name: names[variant % names.length],
      rarity: '★5 FIGURE',
      colorHex: colors[variant % colors.length],
      points: 800,
    };
  }

  private buildCapsule(
    id: number,
    variant: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const r = 0.056;
    const bottomColors = ['#ff3b7f', '#22c55e', '#f59e0b', '#38bdf8'];
    const c = bottomColors[variant % bottomColors.length];

    const bottom = new THREE.Mesh(
      new THREE.SphereGeometry(r, 22, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      }),
    );
    group.add(bottom);

    const top = new THREE.Mesh(
      new THREE.SphereGeometry(r, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.08,
        transmission: 0.72,
        transparent: true,
        opacity: 0.58,
        ior: 1.45,
      }),
    );
    group.add(top);

    // Glowing inner star/gem
    const inner = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.025, 0),
      new THREE.MeshStandardMaterial({
        color: '#fff176',
        emissive: c,
        emissiveIntensity: 0.8,
        roughness: 0.2,
        metalness: 0.4,
      }),
    );
    inner.position.y = 0.012;
    group.add(inner);

    // Mid ring seam
    const seam = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.99, 0.003, 8, 24),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3 }),
    );
    seam.rotation.x = Math.PI / 2;
    group.add(seam);

    this.world.createCollider(
      this.configurePrizeCollider(RAPIER.ColliderDesc.ball(r), 0.22, 0.52, 0.15),
      body,
    );

    return {
      id,
      kind: 'capsule',
      name: 'プレミアムビッグカプセル',
      rarity: '★4 CAPSULE',
      colorHex: c,
      points: 500,
    };
  }

  private buildCushion(
    id: number,
    variant: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const pal =
      variant % 2 === 0
        ? { bg: '#ffe3ec', dot: '#ff85a2', name: 'もちもちマカロンクッション' }
        : { bg: '#dcf4ff', dot: '#5ec8f2', name: 'もちもちソーダクッション' };

    const mat = new THREE.MeshStandardMaterial({
      map: this.getCushionTexture(pal.bg, pal.dot),
      roughness: 0.85,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.002,
    });

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.068, 22, 16), mat);
    mesh.scale.set(1.05, 0.62, 1.05);
    group.add(mesh);

    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.roundCylinder(0.024, 0.056, 0.018),
        0.24,
        0.88,
        0.04,
      ),
      body,
    );

    return {
      id,
      kind: 'cushion',
      name: pal.name,
      rarity: '★3 CUSHION',
      colorHex: pal.dot,
      points: 350,
    };
  }

  private buildSnackTin(
    id: number,
    variant: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const r = 0.052;
    const h = 0.115;

    const labelMat = new THREE.MeshStandardMaterial({
      map: this.getSnackTinTexture(variant),
      roughness: 0.26,
      metalness: 0.55,
    });
    const lidMat = new THREE.MeshStandardMaterial({
      color: '#f3d27a',
      roughness: 0.22,
      metalness: 0.82,
    });

    const tin = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 24),
      [labelMat, lidMat, lidMat],
    );
    group.add(tin);

    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.roundCylinder(h / 2 - 0.003, r - 0.003, 0.003),
        0.38,
        0.55,
        0.08,
      ),
      body,
    );

    return {
      id,
      kind: 'snackTin',
      name: variant % 2 === 0 ? 'アーケードクランチ缶' : 'ギャラクシーチョコ缶',
      rarity: '★4 SNACK',
      colorHex: variant % 2 === 0 ? '#d92838' : '#1b5fd1',
      points: 450,
    };
  }

  private buildMegaBear(
    id: number,
    body: RAPIER.RigidBody,
    group: THREE.Group,
  ): PrizeMetadata {
    const furColor = '#e5a93c';
    const bellyColor = '#fff4db';
    const cheekColor = '#ff5e8e';

    const furMat = new THREE.MeshStandardMaterial({
      color: furColor,
      roughness: 0.9,
      metalness: 0.02,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.005,
    });
    const bellyMat = new THREE.MeshStandardMaterial({
      color: bellyColor,
      roughness: 0.88,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.003,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: this.getPlushFaceTexture(furColor, cheekColor),
      roughness: 0.86,
      bumpMap: this.plushBumpTex,
      bumpScale: 0.003,
    });

    // Oversized plush body (~24cm wide x ~28cm tall, 0.78kg)
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.102, 24, 18), furMat);
    torso.scale.set(1.12, 1.14, 0.96);
    torso.position.set(0, -0.015, 0);
    group.add(torso);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.068, 18, 14), bellyMat);
    belly.scale.set(1.0, 1.1, 0.55);
    belly.position.set(0, -0.02, 0.066);
    group.add(belly);

    // Big kawaii head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.080, 24, 20), faceMat);
    head.rotation.y = -Math.PI / 2;
    head.position.set(0, 0.112, 0.008);
    group.add(head);

    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), furMat);
      ear.position.set(sx * 0.062, 0.175, 0.004);
      group.add(ear);

      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.055, 6, 12), furMat);
      arm.rotation.z = sx * 0.62;
      arm.position.set(sx * 0.098, 0.018, 0.024);
      group.add(arm);

      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.048, 6, 12), furMat);
      leg.rotation.x = Math.PI / 2 - 0.3;
      leg.position.set(sx * 0.056, -0.105, 0.056);
      group.add(leg);
    }

    // Royal crimson ribbon bowtie
    const bowMat = new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.38 });
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.026, 0.022), bowMat);
    bow.position.set(0, 0.048, 0.088);
    group.add(bow);

    // Metallic golden crown tilted slightly on left side of head
    const crownGroup = new THREE.Group();
    crownGroup.position.set(-0.032, 0.188, 0.01);
    crownGroup.rotation.z = 0.22;
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffd43b',
      roughness: 0.22,
      metalness: 0.85,
    });
    const crownBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.022, 0.024, 12),
      crownMat,
    );
    crownGroup.add(crownBase);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const jewel = new THREE.Mesh(
        new THREE.SphereGeometry(0.006, 8, 8),
        new THREE.MeshStandardMaterial({
          color: k % 2 === 0 ? '#ff2a85' : '#00e5ff',
          emissive: k % 2 === 0 ? '#ff2a85' : '#00e5ff',
          emissiveIntensity: 0.6,
        }),
      );
      jewel.position.set(Math.cos(a) * 0.023, 0.014, Math.sin(a) * 0.023);
      crownGroup.add(jewel);
    }
    group.add(crownGroup);

    // Heavy physics colliders (too wide/heavy to lift normally; must hook tag or drag!)
    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.capsule(0.045, 0.098).setTranslation(0, -0.015, 0),
        0.56,
        0.78,
        0.04,
      ),
      body,
    );
    this.world.createCollider(
      this.configurePrizeCollider(
        RAPIER.ColliderDesc.ball(0.078).setTranslation(0, 0.112, 0.008),
        0.22,
        0.78,
        0.04,
      ),
      body,
    );

    // Large hollow hook tag mounted exclusively on this giant boss prize
    this.attachHookTag(body, group, 0.028, 0.182, 0.0, '#e11d48');

    return {
      id,
      kind: 'megaBear',
      name: '特大キングベアーぬいぐるみ',
      rarity: '★6 MEGA',
      colorHex: '#f59e0b',
      points: 2000,
    };
  }

  public updateAndCheckWins(): void {
    for (let i = this.prizes.length - 1; i >= 0; i--) {
      const p = this.prizes[i];
      const pos = p.body.translation();
      const rot = p.body.rotation();

      _tmpVec.set(pos.x, pos.y, pos.z);
      _tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
      p.mesh.position.copy(_tmpVec);
      p.mesh.quaternion.copy(_tmpQuat);

      if (!p.wonTriggered && pos.y < CABINET_CONFIG.chuteFloorWinY) {
        p.wonTriggered = true;
        this.onPrizeWon?.(p.meta);
      }

      if (pos.y < CABINET_CONFIG.chuteDespawnY) {
        this.world.removeRigidBody(p.body);
        this.scene.remove(p.mesh);
        this.prizes.splice(i, 1);
      }
    }
  }

  public hasCarriedPrize(headPos: { x: number; y: number; z: number }): boolean {
    if (headPos.y <= 0.36) return false;
    for (const p of this.prizes) {
      if (p.wonTriggered) continue;
      const pos = p.body.translation();
      if (pos.y <= 0.165) continue;
      const dy = headPos.y - pos.y;
      if (dy < 0.05 || dy > 0.30) continue;
      const distXZ = Math.hypot(pos.x - headPos.x, pos.z - headPos.z);
      if (distXZ < 0.145) {
        return true;
      }
    }
    return false;
  }

  public getRemainingCount(): number {
    return this.prizes.length;
  }
}
