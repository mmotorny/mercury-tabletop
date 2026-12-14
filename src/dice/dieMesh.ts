import * as THREE from 'three';
import { DIE_SIZE, DieFaceValue } from '../types/tabletop3d';

const HALF_SIZE = DIE_SIZE / 2;
const BEVEL_RADIUS = DIE_SIZE * 0.11;
const INNER_SPAN = DIE_SIZE - BEVEL_RADIUS * 2;
const INNER_HALF = HALF_SIZE - BEVEL_RADIUS;

const PIP_OFFSET = DIE_SIZE * 0.215;
const STANDARD_PIP_RADIUS = DIE_SIZE * 0.072;
const ACE_PIP_RADIUS = DIE_SIZE * 0.108;

interface FaceSpec {
  value: DieFaceValue;
  euler: [number, number, number];
  pips: ReadonlyArray<readonly [number, number]>;
  isCrimsonAce?: boolean;
}

const FACE_SPECS: ReadonlyArray<FaceSpec> = [
  // +Y => 1 (classic larger crimson pip)
  {
    value: 1,
    euler: [-Math.PI / 2, 0, 0],
    pips: [[0, 0]],
    isCrimsonAce: true,
  },
  // -Y => 6
  {
    value: 6,
    euler: [Math.PI / 2, 0, 0],
    pips: [
      [-PIP_OFFSET, -PIP_OFFSET],
      [-PIP_OFFSET, 0],
      [-PIP_OFFSET, PIP_OFFSET],
      [PIP_OFFSET, -PIP_OFFSET],
      [PIP_OFFSET, 0],
      [PIP_OFFSET, PIP_OFFSET],
    ],
  },
  // +X => 3
  {
    value: 3,
    euler: [0, Math.PI / 2, 0],
    pips: [
      [-PIP_OFFSET, -PIP_OFFSET],
      [0, 0],
      [PIP_OFFSET, PIP_OFFSET],
    ],
  },
  // -X => 4
  {
    value: 4,
    euler: [0, -Math.PI / 2, 0],
    pips: [
      [-PIP_OFFSET, -PIP_OFFSET],
      [-PIP_OFFSET, PIP_OFFSET],
      [PIP_OFFSET, -PIP_OFFSET],
      [PIP_OFFSET, PIP_OFFSET],
    ],
  },
  // +Z => 2
  {
    value: 2,
    euler: [0, 0, 0],
    pips: [
      [-PIP_OFFSET, -PIP_OFFSET],
      [PIP_OFFSET, PIP_OFFSET],
    ],
  },
  // -Z => 5
  {
    value: 5,
    euler: [0, Math.PI, 0],
    pips: [
      [-PIP_OFFSET, -PIP_OFFSET],
      [-PIP_OFFSET, PIP_OFFSET],
      [0, 0],
      [PIP_OFFSET, -PIP_OFFSET],
      [PIP_OFFSET, PIP_OFFSET],
    ],
  },
];

/**
 * Builds a concave hemispherical dimple geometry oriented with its circular rim in XY (z = 0)
 * and its recessed bowl curving inward along -Z, with front-facing normals pointing out of the cavity.
 */
function createConcavePipGeometry(radius: number): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(radius, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  // Rotate northern hemisphere (+Y apex) so apex points inward (-Z) and rim sits at z = 0
  geom.rotateX(-Math.PI / 2);
  geom.scale(1, 1, 0.62);

  const index = geom.getIndex();
  if (index) {
    const arr = index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    index.needsUpdate = true;
  }

  geom.computeVertexNormals();
  return geom;
}

function enableShadows(mesh: THREE.Mesh): THREE.Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

interface IvoryPbrMaps {
  map: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

let cachedIvoryMaps: IvoryPbrMaps | null = null;

function hash2dPeriodic(x: number, y: number, period: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  let h = Math.imul(px * 374761393 + py * 668265263, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  return (h & 0xffff) / 0xffff;
}

/**
 * Generates seamless tileable procedural PBR maps for turned ivory / vintage bakelite:
 * - `map`: `#f6efe0` ivory base swirled with faint `#eee3cb` warm bone grain (sRGB)
 * - `roughnessMap`: micro-polish variation in grayscale `48..76` (LinearSRGBColorSpace)
 * Built via `THREE.DataTexture` so it works identically in WebGL and headless jsdom.
 */
function getIvoryPbrMaps(): IvoryPbrMaps {
  if (cachedIvoryMaps) {
    return cachedIvoryMaps;
  }

  const size = 64;
  const pixelCount = size * size;
  const albedoData = new Uint8Array(pixelCount * 4);
  const roughnessData = new Uint8Array(pixelCount * 4);
  const tau = Math.PI * 2;

  // #f6efe0 -> (246, 239, 224), #eee3cb -> (238, 227, 203)
  const baseR = 246;
  const baseG = 239;
  const baseB = 224;
  const grainR = 238;
  const grainG = 227;
  const grainB = 203;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      const warp =
        0.46 * Math.sin(tau * (u + v)) +
        0.28 * Math.cos(tau * (2 * u - v));
      const swirlA = 0.5 + 0.5 * Math.sin(tau * (2 * u + v) + warp);
      const swirlB = 0.5 + 0.5 * Math.cos(tau * (u - 3 * v) - warp * 0.85);
      const fineGrain = 0.5 + 0.5 * Math.sin(tau * (6 * u + 4 * v) + swirlA * 1.3);
      const microSpeck = hash2dPeriodic(x, y, size);

      const grainBlend = Math.min(
        1,
        Math.max(0, 0.48 * swirlA + 0.32 * swirlB + 0.14 * fineGrain + 0.06 * microSpeck),
      );

      albedoData[idx] = Math.round(baseR + (grainR - baseR) * grainBlend);
      albedoData[idx + 1] = Math.round(baseG + (grainG - baseG) * grainBlend);
      albedoData[idx + 2] = Math.round(baseB + (grainB - baseB) * grainBlend);
      albedoData[idx + 3] = 255;

      // Micro-polish grayscale in 48..76
      const polishSignal = Math.min(
        1,
        Math.max(0, 0.45 * fineGrain + 0.35 * swirlB + 0.2 * microSpeck),
      );
      const roughByte = Math.min(76, Math.max(48, Math.round(48 + polishSignal * 28)));
      roughnessData[idx] = roughByte;
      roughnessData[idx + 1] = roughByte;
      roughnessData[idx + 2] = roughByte;
      roughnessData[idx + 3] = 255;
    }
  }

  const map = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.5, 2.5);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.LinearSRGBColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  cachedIvoryMaps = { map, roughnessMap };
  return cachedIvoryMaps;
}

/**
 * Constructs a physical 3D beveled bone/ivory tabletop die of exact outer size DIE_SIZE (0.84)
 * with recessed 3D hemispherical pips matching DIE_FACE_NORMALS.
 */
export function createPhysicalDieMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'physical-tabletop-die';
  group.userData = { interactable: 'die' };

  const ivoryMaps = getIvoryPbrMaps();

  const ivoryMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: ivoryMaps.map,
    roughnessMap: ivoryMaps.roughnessMap,
    roughness: 0.22,
    metalness: 0.0,
    clearcoat: 0.84,
    clearcoatRoughness: 0.13,
    ior: 1.54,
    reflectivity: 0.68,
    envMapIntensity: 1.18,
    sheen: 0.12,
    sheenColor: new THREE.Color(0xfff5e4),
  });

  const ebonyPipMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1c1a17,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.48,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.05,
  });

  const crimsonPipMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xb82921,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.48,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.05,
  });

  // 1. Inner core block (leaves room between INNER_HALF and HALF_SIZE for recessed pip cups)
  const coreGeom = new THREE.BoxGeometry(INNER_SPAN, INNER_SPAN, INNER_SPAN);
  group.add(enableShadows(new THREE.Mesh(coreGeom, ivoryMaterial)));

  // 2. 12 rounded bevel edges (exact Minkowski sum boundary at +-INNER_HALF with radius BEVEL_RADIUS)
  const edgeGeom = new THREE.CylinderGeometry(BEVEL_RADIUS, BEVEL_RADIUS, INNER_SPAN, 18);
  const signs = [-1, 1] as const;

  for (const s1 of signs) {
    for (const s2 of signs) {
      // Edges parallel to Y
      const edgeY = enableShadows(new THREE.Mesh(edgeGeom, ivoryMaterial));
      edgeY.position.set(s1 * INNER_HALF, 0, s2 * INNER_HALF);
      group.add(edgeY);

      // Edges parallel to X
      const edgeX = enableShadows(new THREE.Mesh(edgeGeom, ivoryMaterial));
      edgeX.rotation.z = Math.PI / 2;
      edgeX.position.set(0, s1 * INNER_HALF, s2 * INNER_HALF);
      group.add(edgeX);

      // Edges parallel to Z
      const edgeZ = enableShadows(new THREE.Mesh(edgeGeom, ivoryMaterial));
      edgeZ.rotation.x = Math.PI / 2;
      edgeZ.position.set(s1 * INNER_HALF, s2 * INNER_HALF, 0);
      group.add(edgeZ);
    }
  }

  // 3. 8 rounded spherical corners
  const cornerGeom = new THREE.SphereGeometry(BEVEL_RADIUS, 18, 14);
  for (const sx of signs) {
    for (const sy of signs) {
      for (const sz of signs) {
        const corner = enableShadows(new THREE.Mesh(cornerGeom, ivoryMaterial));
        corner.position.set(sx * INNER_HALF, sy * INNER_HALF, sz * INNER_HALF);
        group.add(corner);
      }
    }
  }

  // 4. 6 perforated flat ivory face plates at exact +-HALF_SIZE with recessed 3D concave pip bowls
  const standardPipGeom = createConcavePipGeometry(STANDARD_PIP_RADIUS);
  const acePipGeom = createConcavePipGeometry(ACE_PIP_RADIUS);

  for (const faceSpec of FACE_SPECS) {
    const faceGroup = new THREE.Group();
    faceGroup.rotation.set(faceSpec.euler[0], faceSpec.euler[1], faceSpec.euler[2]);

    const pipRadius = faceSpec.isCrimsonAce ? ACE_PIP_RADIUS : STANDARD_PIP_RADIUS;
    const pipGeom = faceSpec.isCrimsonAce ? acePipGeom : standardPipGeom;
    const pipMat = faceSpec.isCrimsonAce ? crimsonPipMaterial : ebonyPipMaterial;

    const plateShape = new THREE.Shape();
    plateShape.moveTo(-INNER_HALF, -INNER_HALF);
    plateShape.lineTo(INNER_HALF, -INNER_HALF);
    plateShape.lineTo(INNER_HALF, INNER_HALF);
    plateShape.lineTo(-INNER_HALF, INNER_HALF);
    plateShape.closePath();

    for (const [u, v] of faceSpec.pips) {
      const hole = new THREE.Path();
      hole.absarc(u, v, pipRadius, 0, Math.PI * 2, true);
      plateShape.holes.push(hole);

      const pipMesh = enableShadows(new THREE.Mesh(pipGeom, pipMat));
      pipMesh.position.set(u, v, HALF_SIZE);
      faceGroup.add(pipMesh);
    }

    const plateGeom = new THREE.ShapeGeometry(plateShape, 20);
    const plateMesh = enableShadows(new THREE.Mesh(plateGeom, ivoryMaterial));
    plateMesh.position.z = HALF_SIZE;
    faceGroup.add(plateMesh);

    group.add(faceGroup);
  }

  return group;
}
