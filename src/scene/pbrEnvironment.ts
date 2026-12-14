import * as THREE from 'three';

/**
 * Builds a self-contained Captain's Study / Tabletop Studio lighting environment scene
 * with HDR-range emissive light panels (warm overhead study pendant softbox, warm oak
 * interior bounce walls, cool north-window daylight sidelight, and brass-accented warm fill)
 * so `PMREMGenerator.fromScene(...)` produces rich, physically plausible specular reflections
 * on brushed brass, clearcoated walnut wood, ivory dice, enamel ship paint, and satin offset ink.
 */
export function buildCaptainsStudyEnvironmentScene(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1b130d);

  // Outer study enclosure (back-side dimly lit warm timber room)
  const roomGeom = new THREE.BoxGeometry(40, 28, 40);
  const roomMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.11, 0.075, 0.052),
    side: THREE.BackSide,
  });
  const roomMesh = new THREE.Mesh(roomGeom, roomMat);
  roomMesh.position.set(0, 6, 0);
  envScene.add(roomMesh);

  const addLightPanel = (params: {
    size: [number, number, number];
    position: [number, number, number];
    lookAt?: [number, number, number];
    rgbHDR: [number, number, number];
  }) => {
    const geom = new THREE.BoxGeometry(...params.size);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(...params.rgbHDR),
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(...params.position);
    if (params.lookAt) {
      mesh.lookAt(...params.lookAt);
    }
    envScene.add(mesh);
    return mesh;
  };

  // 1. Primary overhead shaded study-lamp softbox (warm tungsten-amber HDR radiance)
  addLightPanel({
    size: [11.5, 0.3, 8.5],
    position: [5.5, 16.5, 6.5],
    lookAt: [0, 0, 0],
    rgbHDR: [7.2, 5.7, 3.9],
  });

  // 2. Warm parchment lampshade inner halo ring around the primary key lamp
  addLightPanel({
    size: [16.0, 0.25, 12.5],
    position: [5.5, 17.2, 6.5],
    lookAt: [0, 0, 0],
    rgbHDR: [2.1, 1.45, 0.85],
  });

  // 3. North-facing study window (cool maritime sky daylight reflection on grazing edges)
  addLightPanel({
    size: [14.0, 9.5, 0.3],
    position: [-14.5, 9.5, -16.5],
    lookAt: [0, 1.5, 0],
    rgbHDR: [2.35, 2.95, 3.85],
  });

  // 4. Secondary warm book-cabinet / sconce bounce on right wall
  addLightPanel({
    size: [0.3, 8.0, 13.0],
    position: [18.5, 7.0, -2.0],
    lookAt: [0, 1, 0],
    rgbHDR: [1.35, 0.92, 0.54],
  });

  // 5. Front warm table-edge fill bounce so front-facing bevels on dice & ship catch gentle highlights
  addLightPanel({
    size: [18.0, 5.5, 0.3],
    position: [0, 5.5, 18.5],
    lookAt: [0, 0, 0],
    rgbHDR: [0.95, 0.72, 0.48],
  });

  // 6. Warm mahogany floor/table bounce below horizon
  addLightPanel({
    size: [28.0, 0.3, 28.0],
    position: [0, -6.5, 0],
    rgbHDR: [0.38, 0.22, 0.13],
  });

  return envScene;
}

/**
 * Generates a prefiltered mipmapped radiance environment map (PMREM) for PBR IBL.
 * Caller owns disposing the returned `WebGLRenderTarget` on teardown.
 */
export function bakeTabletopPbrEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.WebGLRenderTarget {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileCubemapShader();

  const envScene = buildCaptainsStudyEnvironmentScene();
  const renderTarget = pmremGenerator.fromScene(envScene, 0.035);

  // Clean up temporary environment meshes & generator resources
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
  pmremGenerator.dispose();

  return renderTarget;
}

/**
 * Creates a soft radial contact Ambient Occlusion texture used to physically ground
 * dynamic 3D tabletop pieces (dice, vessels) onto the paper map surface.
 */
export function createContactAoTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, size * 0.06, half, half, half);
    grad.addColorStop(0, 'rgba(18, 11, 6, 0.62)');
    grad.addColorStop(0.38, 'rgba(22, 14, 8, 0.36)');
    grad.addColorStop(0.72, 'rgba(26, 17, 10, 0.11)');
    grad.addColorStop(1, 'rgba(26, 17, 10, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Computes height-attenuated contact AO opacity and scale multiplier as a piece lifts
 * above `surfaceY` (e.g. tumbling die or hopping ship miniature).
 */
export function computeContactAoParams(
  bottomClearance: number,
  maxFalloffHeight = 1.6,
): { opacity: number; scale: number } {
  const h = Math.max(0, bottomClearance);
  const t = Math.min(1, h / Math.max(0.001, maxFalloffHeight));
  const falloff = (1 - t) * (1 - t);
  return {
    opacity: 0.78 * falloff,
    scale: 1 + t * 0.65,
  };
}
