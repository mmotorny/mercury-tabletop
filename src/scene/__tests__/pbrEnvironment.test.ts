import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildCaptainsStudyEnvironmentScene,
  computeContactAoParams,
  createContactAoTexture,
} from '../pbrEnvironment';

describe('pbrEnvironment', () => {
  it('builds an HDR-intensity Captain Study IBL scene with overhead lamp and window panels', () => {
    const envScene = buildCaptainsStudyEnvironmentScene();
    const meshes: THREE.Mesh[] = [];
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshes.push(obj);
    });

    // Room enclosure + 6 HDR bounce/softbox panels
    expect(meshes.length).toBeGreaterThanOrEqual(7);

    // At least one emissive key softbox panel exceeds LDR 1.0 intensity for true HDR specular highlights
    const hasHdrPanel = meshes.some((m) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      return mat.color.r > 2.0 || mat.color.b > 2.0;
    });
    expect(hasHdrPanel).toBe(true);
  });

  it('creates a valid contact AO CanvasTexture and attenuates opacity smoothly with height', () => {
    const tex = createContactAoTexture(64);
    expect(tex).toBeInstanceOf(THREE.CanvasTexture);

    const resting = computeContactAoParams(0);
    const airborne = computeContactAoParams(0.6);
    const highUp = computeContactAoParams(2.5);

    expect(resting.opacity).toBeCloseTo(0.78, 3);
    expect(resting.scale).toBeCloseTo(1.0, 3);
    expect(airborne.opacity).toBeLessThan(resting.opacity);
    expect(airborne.opacity).toBeGreaterThan(0);
    expect(airborne.scale).toBeGreaterThan(resting.scale);
    expect(highUp.opacity).toBe(0);
  });
});
