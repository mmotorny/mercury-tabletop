import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BOARD_SURFACE_Y,
  DIE_SIZE,
  DieFaceValue,
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
} from '../../types/tabletop3d';
import {
  createDieBody,
  DIE_FACE_NORMALS,
  getTopFaceValue,
  isDieFlatOnFace,
  stepDiePhysics,
  throwDie,
} from '../dicePhysics';
import { createPhysicalDieMesh } from '../dieMesh';

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('dicePhysics', () => {
  it('follows standard Western opposite-faces-sum-to-7 layout', () => {
    expect(DIE_FACE_NORMALS).toHaveLength(6);

    for (const face of DIE_FACE_NORMALS) {
      const opposite = DIE_FACE_NORMALS.find(
        (candidate) =>
          candidate.normal[0] === -face.normal[0] &&
          candidate.normal[1] === -face.normal[1] &&
          candidate.normal[2] === -face.normal[2],
      );
      expect(opposite).toBeDefined();
      expect(face.value + opposite!.value).toBe(7);
    }
  });

  it('creates settled flat die bodies matching all 6 canonical top faces', () => {
    const faces: DieFaceValue[] = [1, 2, 3, 4, 5, 6];

    for (const face of faces) {
      const body = createDieBody([1.5, 0, -2.0], face);
      expect(body.settled).toBe(true);
      expect(body.value).toBe(face);
      expect(body.position[0]).toBeCloseTo(1.5, 5);
      expect(body.position[1]).toBeCloseTo(BOARD_SURFACE_Y + DIE_SIZE / 2, 5);
      expect(body.position[2]).toBeCloseTo(-2.0, 5);
      expect(isDieFlatOnFace(body.quaternion)).toBe(true);
      expect(getTopFaceValue(body.quaternion)).toBe(face);
    }
  });

  it('simulates 60 deterministic 3D throws that bounce, stay on the paper map, settle flat within 3s, and cover all faces 1..6', () => {
    const rng = createMulberry32(0x1990_0420);
    const seenFaces = new Set<DieFaceValue>();
    let die = createDieBody([0, 0, 0], 1);

    const frameDt = 1 / 60;
    const maxFrames = Math.ceil(3.0 / frameDt);

    for (let roll = 0; roll < 60; roll++) {
      die = throwDie(die, {
        targetX: (rng() - 0.5) * 8,
        targetZ: (rng() - 0.5) * 5,
        rng,
      });

      expect(die.settled).toBe(false);
      expect(die.value).toBeNull();
      expect(die.position[1]).toBeGreaterThanOrEqual(2.4);

      let sawMidFlightBounce = false;
      for (let frame = 0; frame < maxFrames && !die.settled; frame++) {
        die = stepDiePhysics(die, frameDt);
        if (!die.settled && die.bounces >= 1) {
          sawMidFlightBounce = true;
        }
      }

      expect(sawMidFlightBounce).toBe(true);
      expect(die.settled).toBe(true);
      expect(die.elapsed).toBeLessThanOrEqual(2.6);
      expect(die.bounces).toBeGreaterThanOrEqual(1);
      expect(Math.abs(die.position[0])).toBeLessThan(PAPER_WORLD_WIDTH / 2);
      expect(Math.abs(die.position[2])).toBeLessThan(PAPER_WORLD_DEPTH / 2);
      expect(die.position[1]).toBeCloseTo(BOARD_SURFACE_Y + DIE_SIZE / 2, 4);
      expect(isDieFlatOnFace(die.quaternion)).toBe(true);
      expect(die.value).not.toBeNull();
      expect(die.value).toBe(getTopFaceValue(die.quaternion));

      seenFaces.add(die.value!);
    }

    expect(Array.from(seenFaces).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('createPhysicalDieMesh', () => {
  it('constructs a shadowed physical 3D die group of exact DIE_SIZE tagged for raycast interaction', () => {
    const dieGroup = createPhysicalDieMesh();

    expect(dieGroup).toBeInstanceOf(THREE.Group);
    expect(dieGroup.userData.interactable).toBe('die');

    let meshCount = 0;
    const materials = new Set<THREE.Material>();
    dieGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshCount++;
        expect(obj.castShadow).toBe(true);
        expect(obj.receiveShadow).toBe(true);
        expect(obj.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
        const physicalMat = obj.material as THREE.MeshPhysicalMaterial;
        expect(physicalMat.clearcoat).toBeGreaterThan(0);
        materials.add(physicalMat);
      }
    });
    expect(meshCount).toBeGreaterThanOrEqual(21 + 6 + 21); // core + edges + corners + 6 plates + 21 pips
    expect(materials.size).toBe(3); // polished ivory body + satin ebony & crimson enamel pips

    const ivoryMat = Array.from(materials).find(
      (mat) => (mat as THREE.MeshPhysicalMaterial).clearcoat > 0.8,
    ) as THREE.MeshPhysicalMaterial | undefined;
    expect(ivoryMat).toBeDefined();
    expect(ivoryMat!.clearcoat).toBeCloseTo(0.84, 2);
    expect(ivoryMat!.reflectivity).toBeCloseTo(0.68, 2);
    expect(ivoryMat!.roughnessMap).toBeInstanceOf(THREE.Texture);
    expect(ivoryMat!.map).toBeInstanceOf(THREE.Texture);

    const bounds = new THREE.Box3().setFromObject(dieGroup);
    const size = new THREE.Vector3();
    bounds.getSize(size);

    expect(size.x).toBeCloseTo(DIE_SIZE, 3);
    expect(size.y).toBeCloseTo(DIE_SIZE, 3);
    expect(size.z).toBeCloseTo(DIE_SIZE, 3);
  });
});
