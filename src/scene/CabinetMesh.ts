import * as THREE from 'three';
import { CABINET_CONFIG } from '../physics/PhysicsWorld';
import { CameraPreset } from '../types';

function createMarqueeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 256);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.5, '#2b124c');
  grad.addColorStop(1, '#0d1b3e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 256);

  // Neon stripes
  ctx.fillStyle = '#ff2a85';
  ctx.fillRect(0, 10, 1024, 10);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(0, 236, 1024, 10);

  // Title glow
  ctx.save();
  ctx.shadowColor = '#ff2a85';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('UFO CATCHER NEO', 512, 138);
  ctx.restore();

  ctx.fillStyle = '#00e5ff';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('★ 1 PLAY ¥100 ★  REAL 3D PHYSICS ARCADE', 512, 202);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlayfieldFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 512, 512);

  const tile = 64;
  for (let y = 0; y < 512; y += tile) {
    for (let x = 0; x < 512; x += tile) {
      if (((x / tile + y / tile) & 1) === 0) {
        ctx.fillStyle = '#e0ecff';
        ctx.fillRect(x, y, tile, tile);
      }
    }
  }

  // Subtle decorative star pattern
  ctx.fillStyle = 'rgba(255, 77, 148, 0.14)';
  for (let y = 32; y < 512; y += 128) {
    for (let x = 32; x < 512; x += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBackMirrorDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1e1b4b');
  g.addColorStop(0.5, '#312e81');
  g.addColorStop(1, '#1e293b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Soft vertical arcade mirror light streaks
  for (let x = 40; x < 512; x += 96) {
    const sg = ctx.createLinearGradient(x - 24, 0, x + 24, 0);
    sg.addColorStop(0, 'rgba(255,255,255,0)');
    sg.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(x - 24, 0, 48, 512);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.font = 'bold 44px "Hiragino Maru Gothic ProN", "Yu Gothic UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('くれーんげーむ', 256, 250);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CabinetMesh {
  public readonly group = new THREE.Group();

  private readonly stickPivot = new THREE.Group();
  private readonly catchBtnCap: THREE.Mesh;
  private readonly camBtnCap: THREE.Mesh;
  private readonly catchBtnMat: THREE.MeshStandardMaterial;
  private readonly sideLedMats: THREE.MeshStandardMaterial[] = [];
  private readonly chuteGlowLight: THREE.PointLight;
  private readonly creditCanvas: HTMLCanvasElement;
  private readonly creditCtx: CanvasRenderingContext2D;
  private readonly creditTex: THREE.CanvasTexture;
  private readonly frontGlass: THREE.Mesh;
  private readonly leftGlass: THREE.Mesh;
  private readonly rightGlass: THREE.Mesh;
  private readonly leftFullPanel: THREE.Mesh;
  private readonly rightFullPanel: THREE.Mesh;
  private readonly ceilingFullPanel: THREE.Mesh;

  private lastDrawnCredits = -1;
  private celebrationTimer = 0;

  constructor(scene: THREE.Scene) {
    const C = CABINET_CONFIG;
    const playW = C.playMaxX - C.playMinX; // 1.20
    const playD = C.playMaxZ - C.playMinZ; // 0.84

    const whiteBodyMat = new THREE.MeshStandardMaterial({
      color: '#f5f7fb',
      roughness: 0.25,
      metalness: 0.12,
    });
    const pinkTrimMat = new THREE.MeshStandardMaterial({
      color: '#ff2f87',
      roughness: 0.28,
      metalness: 0.18,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.15,
      metalness: 0.92,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: '#1e2433',
      roughness: 0.45,
      metalness: 0.6,
    });

    // 1. Playfield Floor (split around drop chute to match physics 1:1)
    const floorMat = new THREE.MeshStandardMaterial({
      map: createPlayfieldFloorTexture(),
      roughness: 0.42,
      metalness: 0.05,
    });

    const rightW = C.playMaxX - C.chuteMaxX;
    const rightSlab = new THREE.Mesh(
      new THREE.BoxGeometry(rightW, 0.06, playD),
      floorMat,
    );
    rightSlab.position.set(C.chuteMaxX + rightW / 2, C.floorY - 0.03, 0);
    rightSlab.receiveShadow = true;
    this.group.add(rightSlab);

    const leftW = C.chuteMaxX - C.playMinX;
    const backD = C.chuteMinZ - C.playMinZ;
    const backLeftSlab = new THREE.Mesh(
      new THREE.BoxGeometry(leftW, 0.06, backD),
      floorMat,
    );
    backLeftSlab.position.set(
      C.playMinX + leftW / 2,
      C.floorY - 0.03,
      C.playMinZ + backD / 2,
    );
    backLeftSlab.receiveShadow = true;
    this.group.add(backLeftSlab);

    // 2. Transparent Acrylic Drop Chute Barrier & Funnel
    const acrylicMat = new THREE.MeshPhysicalMaterial({
      color: '#dff4ff',
      roughness: 0.08,
      metalness: 0.0,
      transparent: true,
      opacity: 0.42,
      reflectivity: 0.9,
      clearcoat: 1.0,
    });

    const chuteD = C.playMaxZ - C.chuteMinZ;
    const chuteW = C.chuteMaxX - C.playMinX;
    const barH = C.chuteBarrierHeight;
    const barT = C.chuteBarrierThickness;

    const rightBarrier = new THREE.Mesh(
      new THREE.BoxGeometry(barT, barH, chuteD),
      acrylicMat,
    );
    rightBarrier.position.set(
      C.chuteMaxX + barT / 2,
      C.floorY + barH / 2,
      C.chuteMinZ + chuteD / 2,
    );
    this.group.add(rightBarrier);

    const backBarrier = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, barH, barT),
      acrylicMat,
    );
    backBarrier.position.set(
      C.playMinX + chuteW / 2,
      C.floorY + barH / 2,
      C.chuteMinZ - barT / 2,
    );
    this.group.add(backBarrier);

    // Glowing drop chute rim strip
    const chuteRimMat = new THREE.MeshStandardMaterial({
      color: '#00e5ff',
      emissive: '#00c8ff',
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const rimRight = new THREE.Mesh(
      new THREE.BoxGeometry(barT * 1.1, 0.012, chuteD),
      chuteRimMat,
    );
    rimRight.position.set(
      C.chuteMaxX + barT / 2,
      C.floorY + barH + 0.004,
      C.chuteMinZ + chuteD / 2,
    );
    this.group.add(rimRight);

    const rimBack = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.012, barT * 1.1),
      chuteRimMat,
    );
    rimBack.position.set(
      C.playMinX + chuteW / 2,
      C.floorY + barH + 0.004,
      C.chuteMinZ - barT / 2,
    );
    this.group.add(rimBack);

    // Chute interior funnel box & win sensor light
    const funnelMat = new THREE.MeshStandardMaterial({
      color: '#1b2234',
      roughness: 0.5,
      side: THREE.BackSide,
    });
    const funnelBox = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.55, chuteD),
      funnelMat,
    );
    funnelBox.position.set(C.chuteDropX, -0.28, C.chuteDropZ);
    this.group.add(funnelBox);

    this.chuteGlowLight = new THREE.PointLight('#00e5ff', 0.9, 0.9, 1.5);
    this.chuteGlowLight.position.set(C.chuteDropX, -0.14, C.chuteDropZ);
    this.group.add(this.chuteGlowLight);

    // 3. Lower Cabinet Base Pedestal & Prize Retrieval Door
    const baseH = 0.86;
    const baseBox = new THREE.Mesh(
      new THREE.BoxGeometry(playW + 0.14, baseH, playD + 0.14),
      whiteBodyMat,
    );
    baseBox.position.set(0, C.floorY - baseH / 2 - 0.06, 0);
    baseBox.receiveShadow = true;
    this.group.add(baseBox);

    // Pink accent belt around base
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(playW + 0.155, 0.11, playD + 0.155),
      pinkTrimMat,
    );
    belt.position.set(0, C.floorY - 0.09, 0);
    this.group.add(belt);

    // Front prize retrieval flap (under the drop chute)
    const flapFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.34, 0.04),
      darkMetalMat,
    );
    flapFrame.position.set(C.chuteDropX, C.floorY - 0.52, C.playMaxZ + 0.075);
    this.group.add(flapFrame);

    const flapAcrylic = new THREE.Mesh(
      new THREE.BoxGeometry(0.30, 0.28, 0.02),
      acrylicMat,
    );
    flapAcrylic.position.set(C.chuteDropX, C.floorY - 0.52, C.playMaxZ + 0.088);
    this.group.add(flapAcrylic);

    // 4. Corner Chrome Pillars & Side LED Light Strips
    const pillarH = C.ceilingY + 0.14;
    const pillarY = C.floorY + pillarH / 2 - 0.04;
    const corners: [number, number][] = [
      [C.playMinX - 0.035, C.playMinZ - 0.035],
      [C.playMaxX + 0.035, C.playMinZ - 0.035],
      [C.playMinX - 0.035, C.playMaxZ + 0.035],
      [C.playMaxX + 0.035, C.playMaxZ + 0.035],
    ];
    for (const [cx, cz] of corners) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, pillarH, 0.07),
        chromeMat,
      );
      pillar.position.set(cx, pillarY, cz);
      this.group.add(pillar);
    }

    // Animated LED light strips on front two pillars
    for (let idx = 0; idx < 2; idx++) {
      const ledMat = new THREE.MeshStandardMaterial({
        color: '#ff2a85',
        emissive: '#ff2a85',
        emissiveIntensity: 1.5,
      });
      this.sideLedMats.push(ledMat);
      const sx = idx === 0 ? C.playMinX - 0.035 : C.playMaxX + 0.035;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, pillarH - 0.12, 0.014),
        ledMat,
      );
      strip.position.set(sx, pillarY, C.playMaxZ + 0.072);
      this.group.add(strip);
    }

    // 5. Back Wall & Overhead Marquee Canopy
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(playW + 0.04, pillarH, 0.04),
      new THREE.MeshStandardMaterial({
        map: createBackMirrorDecalTexture(),
        roughness: 0.2,
        metalness: 0.35,
      }),
    );
    backWall.position.set(0, pillarY, C.playMinZ - 0.025);
    backWall.receiveShadow = true;
    this.group.add(backWall);

    // Top Canopy Housing
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(playW + 0.16, 0.24, playD + 0.16),
      whiteBodyMat,
    );
    canopy.position.set(0, C.ceilingY + 0.14, 0);
    this.group.add(canopy);

    // Illuminated Marquee Sign
    const marqueeMat = new THREE.MeshStandardMaterial({
      map: createMarqueeTexture(),
      emissiveMap: createMarqueeTexture(),
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.72,
      roughness: 0.18,
    });
    const marquee = new THREE.Mesh(
      new THREE.BoxGeometry(playW + 0.02, 0.20, 0.03),
      marqueeMat,
    );
    marquee.position.set(0, C.ceilingY + 0.14, C.playMaxZ + 0.072);
    this.group.add(marquee);

    // 6. Realistic Reflective Glass Panels (Front, Left, Right)
    // Placed slightly outside interior bounds with subtle specular & zero shadow casting
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#e8f6ff',
      roughness: 0.04,
      metalness: 0.05,
      transparent: true,
      opacity: 0.12,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
    });

    const glassH = C.ceilingY - C.floorY;
    const glassY = C.floorY + glassH / 2;

    const frontGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(playW, glassH),
      glassMat,
    );
    frontGlass.position.set(0, glassY, C.playMaxZ + 0.004);
    this.frontGlass = frontGlass;
    this.group.add(frontGlass);

    const leftGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(playD, glassH),
      glassMat,
    );
    leftGlass.rotation.y = Math.PI / 2;
    leftGlass.position.set(C.playMinX - 0.004, glassY, 0);
    this.leftGlass = leftGlass;
    this.group.add(leftGlass);

    const rightGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(playD, glassH),
      glassMat,
    );
    rightGlass.rotation.y = -Math.PI / 2;
    rightGlass.position.set(C.playMaxX + 0.004, glassY, 0);
    this.rightGlass = rightGlass;
    this.group.add(rightGlass);

    // Interior enclosure panels for Full-Screen Machine Mode (hidden in normal mode)
    const fullSideMat = new THREE.MeshStandardMaterial({
      color: '#dce8ff',
      roughness: 0.42,
      metalness: 0.08,
    });
    const fullCeilingMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#eef6ff'),
      emissiveIntensity: 0.35,
      roughness: 0.3,
    });

    this.leftFullPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(playD + 0.12, glassH + 0.12),
      fullSideMat,
    );
    this.leftFullPanel.rotation.y = Math.PI / 2;
    this.leftFullPanel.position.set(C.playMinX - 0.008, glassY, 0);
    this.leftFullPanel.visible = false;
    this.group.add(this.leftFullPanel);

    this.rightFullPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(playD + 0.12, glassH + 0.12),
      fullSideMat,
    );
    this.rightFullPanel.rotation.y = -Math.PI / 2;
    this.rightFullPanel.position.set(C.playMaxX + 0.008, glassY, 0);
    this.rightFullPanel.visible = false;
    this.group.add(this.rightFullPanel);

    this.ceilingFullPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(playW + 0.12, playD + 0.12),
      fullCeilingMat,
    );
    this.ceilingFullPanel.rotation.x = Math.PI / 2;
    this.ceilingFullPanel.position.set(0, C.ceilingY + 0.01, 0);
    this.ceilingFullPanel.visible = false;
    this.group.add(this.ceilingFullPanel);

    // 7. Interactive 3D Control Panel Deck (front console)
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.09, 0.22),
      whiteBodyMat,
    );
    deck.position.set(0.16, C.floorY - 0.095, C.playMaxZ + 0.15);
    deck.rotation.x = 0.16;
    this.group.add(deck);

    const deckTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.015, 0.19),
      darkMetalMat,
    );
    deckTop.position.set(0.16, C.floorY - 0.048, C.playMaxZ + 0.152);
    deckTop.rotation.x = 0.16;
    this.group.add(deckTop);

    // 3D Arcade Joystick (Sanwa ball-top) that tilts live with user input
    const stickBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.04, 0.012, 20),
      darkMetalMat,
    );
    stickBase.position.set(0.02, C.floorY - 0.04, C.playMaxZ + 0.155);
    stickBase.rotation.x = 0.16;
    this.group.add(stickBase);

    this.stickPivot.position.set(0.02, C.floorY - 0.04, C.playMaxZ + 0.155);
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.065, 12),
      chromeMat,
    );
    shaft.position.y = 0.032;
    this.stickPivot.add(shaft);

    const ballTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 20, 16),
      new THREE.MeshPhysicalMaterial({
        color: '#ff2255',
        roughness: 0.12,
        clearcoat: 1.0,
      }),
    );
    ballTop.position.y = 0.068;
    this.stickPivot.add(ballTop);
    this.group.add(this.stickPivot);

    // Arcade Catch Button & Camera Button
    const makeButton = (x: number, color: string) => {
      const bezel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.03, 0.012, 20),
        darkMetalMat,
      );
      bezel.position.set(x, C.floorY - 0.042, C.playMaxZ + 0.16);
      bezel.rotation.x = 0.16;
      this.group.add(bezel);

      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.45,
        roughness: 0.2,
      });
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.016, 20),
        mat,
      );
      cap.position.set(x, C.floorY - 0.034, C.playMaxZ + 0.16);
      cap.rotation.x = 0.16;
      this.group.add(cap);
      return { cap, mat };
    };

    const catchBtn = makeButton(0.20, '#ff2e63');
    this.catchBtnCap = catchBtn.cap;
    this.catchBtnMat = catchBtn.mat;

    const camBtn = makeButton(0.285, '#00c8ff');
    this.camBtnCap = camBtn.cap;

    // 7-Segment LED Credit Display on Console
    this.creditCanvas = document.createElement('canvas');
    this.creditCanvas.width = 256;
    this.creditCanvas.height = 96;
    this.creditCtx = this.creditCanvas.getContext('2d')!;
    this.creditTex = new THREE.CanvasTexture(this.creditCanvas);
    this.creditTex.colorSpace = THREE.SRGBColorSpace;

    const ledPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.11, 0.042),
      new THREE.MeshBasicMaterial({ map: this.creditTex }),
    );
    ledPanel.position.set(0.39, C.floorY - 0.034, C.playMaxZ + 0.145);
    ledPanel.rotation.x = -Math.PI / 2 + 0.16;
    this.group.add(ledPanel);

    // Coin Slot Plate
    const coinPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.13, 0.025),
      chromeMat,
    );
    coinPlate.position.set(-0.08, C.floorY - 0.22, C.playMaxZ + 0.075);
    this.group.add(coinPlate);

    const coinSlot = new THREE.Mesh(
      new THREE.BoxGeometry(0.01, 0.04, 0.01),
      darkMetalMat,
    );
    coinSlot.position.set(-0.08, C.floorY - 0.21, C.playMaxZ + 0.088);
    this.group.add(coinSlot);

    this.drawCredits(3);
    scene.add(this.group);
  }

  public setFullMachineMode(enabled: boolean, preset: CameraPreset): void {
    if (!enabled) {
      this.frontGlass.visible = true;
      this.leftGlass.visible = true;
      this.rightGlass.visible = true;
      this.leftFullPanel.visible = false;
      this.rightFullPanel.visible = false;
      this.ceilingFullPanel.visible = false;
      return;
    }

    this.frontGlass.visible = preset === 'side';
    this.leftGlass.visible = false;
    this.rightGlass.visible = false;
    this.leftFullPanel.visible = true;
    this.rightFullPanel.visible = preset !== 'side';
    this.ceilingFullPanel.visible = true;
  }

  public triggerCelebration(): void {
    this.celebrationTimer = 3.2;
  }

  private drawCredits(credits: number): void {
    if (this.lastDrawnCredits === credits) return;
    this.lastDrawnCredits = credits;
    const ctx = this.creditCtx;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 92);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CREDIT', 128, 28);

    ctx.fillStyle = credits > 0 ? '#ff3b5c' : '#64748b';
    ctx.font = 'bold 52px monospace';
    ctx.fillText(String(credits).padStart(2, '0'), 128, 80);
    this.creditTex.needsUpdate = true;
  }

  public update(
    dt: number,
    timeSec: number,
    moveX: number,
    moveZ: number,
    catchHeld: boolean,
    camHeld: boolean,
    credits: number,
  ): void {
    this.drawCredits(credits);

    // Live 3D Joystick tilt & button depression
    const targetTiltZ = -moveX * 0.34;
    const targetTiltX = 0.16 + moveZ * 0.34;
    this.stickPivot.rotation.z = THREE.MathUtils.lerp(
      this.stickPivot.rotation.z,
      targetTiltZ,
      Math.min(1, dt * 18),
    );
    this.stickPivot.rotation.x = THREE.MathUtils.lerp(
      this.stickPivot.rotation.x,
      targetTiltX,
      Math.min(1, dt * 18),
    );

    const catchY = catchHeld ? CABINET_CONFIG.floorY - 0.041 : CABINET_CONFIG.floorY - 0.034;
    this.catchBtnCap.position.y = catchY;
    this.catchBtnMat.emissiveIntensity = catchHeld ? 1.5 : 0.55;

    const camY = camHeld ? CABINET_CONFIG.floorY - 0.041 : CABINET_CONFIG.floorY - 0.034;
    this.camBtnCap.position.y = camY;

    // LED celebration or gentle arcade pulse
    if (this.celebrationTimer > 0) {
      this.celebrationTimer = Math.max(0, this.celebrationTimer - dt);
      const hue = (timeSec * 1.8) % 1;
      for (let i = 0; i < this.sideLedMats.length; i++) {
        this.sideLedMats[i].emissive.setHSL((hue + i * 0.35) % 1, 1.0, 0.55);
        this.sideLedMats[i].emissiveIntensity = 2.6;
      }
      this.chuteGlowLight.color.setHSL(hue, 1.0, 0.55);
      this.chuteGlowLight.intensity = 2.8;
    } else {
      const pulse = 0.8 + 0.35 * Math.sin(timeSec * 2.2);
      this.sideLedMats[0].emissive.set('#ff2a85');
      this.sideLedMats[1].emissive.set('#00d4ff');
      for (const m of this.sideLedMats) {
        m.emissiveIntensity = pulse;
      }
      this.chuteGlowLight.color.set('#00e5ff');
      this.chuteGlowLight.intensity = 0.85;
    }
  }
}
