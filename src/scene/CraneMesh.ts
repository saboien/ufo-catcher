import * as THREE from 'three';
import { CRANE_GEOMETRY, CranePhysics } from '../physics/CranePhysics';
import { CABINET_CONFIG } from '../physics/PhysicsWorld';
import { CranePhase } from '../types';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function createSegmentMesh(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
): THREE.Mesh {
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(radius, radius, len, 14);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  _dir.copy(b).sub(a).normalize();
  mesh.quaternion.setFromUnitVectors(_up, _dir);
  mesh.castShadow = true;
  return mesh;
}

export class CraneMesh {
  private readonly gantryBridge: THREE.Group;
  private readonly trolley: THREE.Group;
  private readonly cableMesh: THREE.Mesh;
  private readonly headGroup = new THREE.Group();
  private readonly clawGroups: THREE.Group[] = [];
  private readonly domeRingMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    const C = CABINET_CONFIG;
    const playW = C.playMaxX - C.playMinX;
    const playD = C.playMaxZ - C.playMinZ;
    const railY = C.ceilingY - 0.04;

    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e5ebf5',
      roughness: 0.14,
      metalness: 0.94,
    });
    const brushedMat = new THREE.MeshStandardMaterial({
      color: '#b8c4d6',
      roughness: 0.32,
      metalness: 0.85,
    });
    const slipTipMat = new THREE.MeshPhysicalMaterial({
      color: '#fda4af',
      roughness: 0.30,
      metalness: 0.04,
      clearcoat: 0.45,
      clearcoatRoughness: 0.25,
    });
    const darkHousingMat = new THREE.MeshStandardMaterial({
      color: '#1f2937',
      roughness: 0.4,
      metalness: 0.5,
    });

    // 1. Fixed Overhead Z-Rails
    for (const rx of [C.playMinX + 0.04, C.playMaxX - 0.04]) {
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, playD, 16),
        chromeMat,
      );
      rail.rotation.x = Math.PI / 2;
      rail.position.set(rx, railY, 0);
      scene.add(rail);
    }

    // 2. Moving Gantry Bridge (along Z)
    this.gantryBridge = new THREE.Group();
    this.gantryBridge.position.set(0, railY, C.chuteDropZ);
    for (const rz of [-0.028, 0.028]) {
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, playW - 0.06, 14),
        chromeMat,
      );
      bar.rotation.z = Math.PI / 2;
      bar.position.z = rz;
      this.gantryBridge.add(bar);
    }
    for (const sx of [C.playMinX + 0.04, C.playMaxX - 0.04]) {
      const endCar = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.036, 0.095),
        darkHousingMat,
      );
      endCar.position.x = sx;
      this.gantryBridge.add(endCar);
    }
    scene.add(this.gantryBridge);

    // 3. Moving Trolley (along X)
    this.trolley = new THREE.Group();
    this.trolley.position.set(C.chuteDropX, railY - 0.015, C.chuteDropZ);
    const trolleyBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.06, 0.085),
      darkHousingMat,
    );
    this.trolley.add(trolleyBody);
    const pulley = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.024, 16),
      chromeMat,
    );
    pulley.rotation.x = Math.PI / 2;
    pulley.position.y = -0.03;
    this.trolley.add(pulley);
    scene.add(this.trolley);

    // 4. Dynamic Braided Steel Cable
    this.cableMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0028, 0.0028, 1, 8),
      chromeMat,
    );
    scene.add(this.cableMesh);

    // 5. UFO Head Unit
    const headBase = new THREE.Mesh(
      new THREE.CylinderGeometry(
        CRANE_GEOMETRY.headRadius * 0.92,
        CRANE_GEOMETRY.headRadius,
        CRANE_GEOMETRY.headHeight * 0.65,
        28,
      ),
      chromeMat,
    );
    headBase.castShadow = true;
    this.headGroup.add(headBase);

    const domeCap = new THREE.Mesh(
      new THREE.SphereGeometry(
        CRANE_GEOMETRY.headRadius * 0.9,
        24,
        14,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2,
      ),
      new THREE.MeshPhysicalMaterial({
        color: '#f8fafc',
        roughness: 0.1,
        metalness: 0.1,
        clearcoat: 1.0,
      }),
    );
    domeCap.position.y = CRANE_GEOMETRY.headHeight * 0.3;
    this.headGroup.add(domeCap);

    this.domeRingMat = new THREE.MeshStandardMaterial({
      color: '#00e5ff',
      emissive: '#00e5ff',
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    const ledRing = new THREE.Mesh(
      new THREE.TorusGeometry(CRANE_GEOMETRY.headRadius * 0.96, 0.006, 10, 32),
      this.domeRingMat,
    );
    ledRing.rotation.x = Math.PI / 2;
    ledRing.position.y = CRANE_GEOMETRY.headHeight * 0.28;
    this.headGroup.add(ledRing);

    // Hinge pins & mounting clevises for 3 radial claws
    for (const yaw of CRANE_GEOMETRY.clawYaws) {
      const mount = new THREE.Group();
      mount.rotation.y = yaw;

      const clevis = new THREE.Mesh(
        new THREE.BoxGeometry(0.024, 0.036, 0.026),
        darkHousingMat,
      );
      clevis.position.set(
        CRANE_GEOMETRY.hingeRadius,
        CRANE_GEOMETRY.hingeOffsetY + 0.015,
        0,
      );
      mount.add(clevis);

      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 12),
        chromeMat,
      );
      pin.rotation.x = Math.PI / 2;
      pin.position.set(
        CRANE_GEOMETRY.hingeRadius,
        CRANE_GEOMETRY.hingeOffsetY,
        0,
      );
      mount.add(pin);

      this.headGroup.add(mount);
    }
    scene.add(this.headGroup);

    // 6. Three 120°-Radial Articulated Stainless Claws (1:1 with CranePhysics)
    for (const yaw of CRANE_GEOMETRY.clawYaws) {
      const clawGroup = new THREE.Group();
      this.buildRadialClawGeometry(clawGroup, yaw, brushedMat, slipTipMat);
      this.clawGroups.push(clawGroup);
      scene.add(clawGroup);
    }
  }

  private buildRadialClawGeometry(
    group: THREE.Group,
    yaw: number,
    metalMat: THREE.Material,
    tipMat: THREE.Material,
  ): void {
    const pts = CRANE_GEOMETRY.profile;
    const armWrapper = new THREE.Group();
    armWrapper.rotation.y = yaw;

    // Upper segment
    _vA.set(pts[0].x, pts[0].y, 0);
    _vB.set(pts[1].x, pts[1].y, 0);
    armWrapper.add(createSegmentMesh(_vA, _vB, CRANE_GEOMETRY.armRadius, metalMat));

    // Elbow joint sphere
    const elbow = new THREE.Mesh(
      new THREE.SphereGeometry(CRANE_GEOMETRY.armRadius * 1.15, 12, 10),
      metalMat,
    );
    elbow.position.copy(_vB);
    armWrapper.add(elbow);

    // Lower segment
    _vA.set(pts[1].x, pts[1].y, 0);
    _vB.set(pts[2].x, pts[2].y, 0);
    armWrapper.add(createSegmentMesh(_vA, _vB, CRANE_GEOMETRY.armRadius, metalMat));

    // Smooth vinyl/silicone slip tip sleeve
    _vA.set(pts[2].x, pts[2].y, 0);
    _vB.set(pts[3].x, pts[3].y, 0);
    armWrapper.add(createSegmentMesh(_vA, _vB, CRANE_GEOMETRY.tipRadius, tipMat));

    const tipBall = new THREE.Mesh(
      new THREE.SphereGeometry(CRANE_GEOMETRY.tipRadius, 12, 10),
      tipMat,
    );
    tipBall.position.copy(_vB);
    armWrapper.add(tipBall);

    group.add(armWrapper);
  }

  private updateDomeLed(phase: CranePhase): void {
    switch (phase) {
      case 'IDLE':
        this.domeRingMat.emissive.set('#64748b');
        this.domeRingMat.emissiveIntensity = 0.6;
        break;
      case 'MOVING':
      case 'MOVING_X':
      case 'MOVING_Z':
        this.domeRingMat.emissive.set('#00e5ff');
        this.domeRingMat.emissiveIntensity = 1.6;
        break;
      case 'DESCENDING':
      case 'CLOSING':
        this.domeRingMat.emissive.set('#ff2a85');
        this.domeRingMat.emissiveIntensity = 2.0;
        break;
      case 'LIFTING':
      case 'RETURNING':
        this.domeRingMat.emissive.set('#facc15');
        this.domeRingMat.emissiveIntensity = 1.8;
        break;
      case 'RELEASING':
      case 'RESETTING':
        this.domeRingMat.emissive.set('#22c55e');
        this.domeRingMat.emissiveIntensity = 1.6;
        break;
    }
  }

  public sync(crane: CranePhysics): void {
    const tel = crane.getTelemetry();
    const railY = CABINET_CONFIG.ceilingY - 0.04;

    this.gantryBridge.position.z = tel.anchorZ;
    this.trolley.position.set(tel.anchorX, railY - 0.015, tel.anchorZ);

    const hPos = crane.headBody.translation();
    const hRot = crane.headBody.rotation();
    this.headGroup.position.set(hPos.x, hPos.y, hPos.z);
    this.headGroup.quaternion.set(hRot.x, hRot.y, hRot.z, hRot.w);

    for (let i = 0; i < this.clawGroups.length; i++) {
      const cb = crane.clawBodies[i];
      if (!cb) continue;
      const cPos = cb.translation();
      const cRot = cb.rotation();
      this.clawGroups[i].position.set(cPos.x, cPos.y, cPos.z);
      this.clawGroups[i].quaternion.set(cRot.x, cRot.y, cRot.z, cRot.w);
    }

    // Update braided cable between trolley and top of UFO head
    _vA.set(tel.anchorX, railY - 0.04, tel.anchorZ);
    _vB.set(hPos.x, hPos.y + CRANE_GEOMETRY.headHeight * 0.5, hPos.z);
    const len = Math.max(0.02, _vA.distanceTo(_vB));
    this.cableMesh.position.copy(_vA).add(_vB).multiplyScalar(0.5);
    this.cableMesh.scale.set(1, len, 1);
    _dir.copy(_vB).sub(_vA).normalize();
    this.cableMesh.quaternion.setFromUnitVectors(_up, _dir);

    this.updateDomeLed(tel.phase);
  }
}
