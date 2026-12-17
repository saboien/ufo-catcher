import * as THREE from 'three';

export interface EnvironmentContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  isMobileTier: boolean;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

function createArcadeEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#090b16');

  // Overhead arcade ceiling fluorescent light banks
  const stripGeo = new THREE.PlaneGeometry(6, 0.7);
  const warmMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.5, 3.3, 3.1),
    side: THREE.DoubleSide,
  });
  const coolMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.2, 2.9, 4.0),
    side: THREE.DoubleSide,
  });

  for (let z = -6; z <= 6; z += 4) {
    const strip = new THREE.Mesh(stripGeo, z % 8 === 0 ? warmMat : coolMat);
    strip.position.set(0, 6.5, z);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // Colorful arcade neon bokeh panels around the room for realistic glass/chrome reflections
  const neonColors = [
    new THREE.Color(3.4, 0.4, 1.8), // Neon magenta
    new THREE.Color(0.3, 2.5, 3.6), // Cyan
    new THREE.Color(3.5, 2.2, 0.4), // Arcade gold
    new THREE.Color(1.4, 0.6, 3.4), // Violet
  ];

  const panelGeo = new THREE.PlaneGeometry(2.2, 3.4);
  const placements: [number, number, number, number][] = [
    [-7, 2.0, -4, Math.PI / 2],
    [-7, 2.0, 4, Math.PI / 2],
    [7, 2.0, -4, -Math.PI / 2],
    [7, 2.0, 4, -Math.PI / 2],
    [-4, 2.2, 7.5, Math.PI],
    [4, 2.2, 7.5, Math.PI],
    [0, 2.5, -7.5, 0],
  ];

  placements.forEach(([x, y, z, ry], i) => {
    const mat = new THREE.MeshBasicMaterial({
      color: neonColors[i % neonColors.length],
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(panelGeo, mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    envScene.add(m);
  });

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return rt.texture;
}

export function createEnvironment(container: HTMLElement): EnvironmentContext {
  const isMobileTier =
    window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, isMobileTier ? 1.5 : 2),
  );
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0d18');
  scene.fog = new THREE.FogExp2('#0a0d18', 0.085);

  const envTex = createArcadeEnvTexture(renderer);
  scene.environment = envTex;

  // Main overhead cabinet lighting
  const hemi = new THREE.HemisphereLight('#d8e8ff', '#1a1628', 0.65);
  scene.add(hemi);

  const shadowSize = isMobileTier ? 1024 : 2048;

  const mainKey = new THREE.DirectionalLight('#fff8ef', 2.4);
  mainKey.position.set(0.45, 2.25, 0.95);
  mainKey.target.position.set(0, 0.1, 0);
  mainKey.castShadow = true;
  mainKey.shadow.mapSize.set(shadowSize, shadowSize);
  mainKey.shadow.camera.near = 0.4;
  mainKey.shadow.camera.far = 4.2;
  mainKey.shadow.camera.left = -1.1;
  mainKey.shadow.camera.right = 1.1;
  mainKey.shadow.camera.top = 0.9;
  mainKey.shadow.camera.bottom = -0.9;
  mainKey.shadow.bias = -0.0004;
  mainKey.shadow.normalBias = 0.015;
  scene.add(mainKey);
  scene.add(mainKey.target);

  // Overhead interior LED panel fill light
  const interiorTop = new THREE.PointLight('#ffffff', 1.85, 2.8, 1.4);
  interiorTop.position.set(0, 0.86, 0);
  scene.add(interiorTop);

  // Subtle side neon rim lights from neighboring arcade machines
  const magentaRim = new THREE.PointLight('#ff2d8d', 1.4, 4.5, 1.6);
  magentaRim.position.set(-1.55, 0.8, 0.7);
  scene.add(magentaRim);

  const cyanRim = new THREE.PointLight('#00d4ff', 1.4, 4.5, 1.6);
  cyanRim.position.set(1.55, 0.8, 0.7);
  scene.add(cyanRim);

  // Arcade room dark tiled floor & distant neighboring cabinet silhouettes
  const roomFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshStandardMaterial({
      color: '#111522',
      roughness: 0.35,
      metalness: 0.25,
    }),
  );
  roomFloor.rotation.x = -Math.PI / 2;
  roomFloor.position.y = -0.95;
  roomFloor.receiveShadow = true;
  scene.add(roomFloor);

  // Subtle background neighboring arcade cabinet silhouettes
  const neighborMat = new THREE.MeshStandardMaterial({
    color: '#161b2c',
    roughness: 0.5,
    metalness: 0.3,
  });
  const neighborGeo = new THREE.BoxGeometry(1.25, 2.25, 0.96);
  for (const [nx, nz, glow] of [
    [-1.95, -0.15, '#ff2d8d'],
    [1.95, -0.15, '#00d4ff'],
    [-3.4, -0.35, '#a855f7'],
    [3.4, -0.35, '#22c55e'],
  ] as [number, number, string][]) {
    const cab = new THREE.Mesh(neighborGeo, neighborMat);
    cab.position.set(nx, 0.17, nz);
    scene.add(cab);

    const marquee = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.22),
      new THREE.MeshStandardMaterial({
        color: glow,
        emissive: glow,
        emissiveIntensity: 0.9,
      }),
    );
    marquee.position.set(nx, 1.15, nz + 0.49);
    scene.add(marquee);
  }

  const resize = (width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    renderer.setSize(width, height);
  };

  const dispose = () => {
    envTex.dispose();
    renderer.dispose();
  };

  return { renderer, scene, isMobileTier, resize, dispose };
}
