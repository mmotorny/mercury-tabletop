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

/**
 * Constructs a physical 3D beveled bone/ivory tabletop die of exact outer size DIE_SIZE (0.84)
 * with recessed 3D hemispherical pips matching DIE_FACE_NORMALS.
 */
export function createPhysicalDieMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'physical-tabletop-die';
  group.userData = { interactable: 'die' };

  const ivoryMaterial = new THREE.MeshStandardMaterial({
    color: 0xf5eedc,
    roughness: 0.26,
    metalness: 0.04,
  });

  const ebonyPipMaterial = new THREE.MeshStandardMaterial({
    color: 0x1c1a17,
    roughness: 0.34,
    metalness: 0.05,
  });

  const crimsonPipMaterial = new THREE.MeshStandardMaterial({
    color: 0xb82921,
    roughness: 0.3,
    metalness: 0.06,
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
