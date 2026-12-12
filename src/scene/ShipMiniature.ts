import * as THREE from 'three';
import type { MaritimeNode } from '../types/map';
import {
  BOARD_SURFACE_Y,
  MAP_WORLD_WIDTH,
  mapPointToWorld,
} from '../types/tabletop3d';

/** Default classic Mercury crimson vessel hull color */
export const DEFAULT_SHIP_HULL_HEX = 0xc92a22;

/** Duration in seconds for each node-to-node sea hop */
export const SHIP_HOP_DURATION_SECONDS = 0.16;

/** Peak parabolic hop elevation in world units */
export const SHIP_HOP_ARC_HEIGHT = 0.24;

export interface ShipVoyageAnim {
  path: string[];
  segmentIndex: number;
  progress: number;
  onComplete?: () => void;
}

export interface ShipTransformSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  finished: boolean;
  currentNodeId: string;
}

/**
 * Creates a horizontal extruded hull slice resting from `y = yBottom` to `y = yBottom + height`,
 * with bow pointing toward `+Z` and stern toward `-Z`.
 */
function createHullSliceGeometry(params: {
  halfBeam: number;
  sternZ: number;
  bowZ: number;
  height: number;
  bevel?: number;
}): THREE.BufferGeometry {
  const { halfBeam, sternZ, bowZ, height, bevel = 0.008 } = params;
  // In Shape 2D space (sx, sy), after rotateX(-PI/2):
  // worldX = sx, worldY = extrudeZ, worldZ = -sy.
  // So bow at +bowZ corresponds to sy = -bowZ, stern at sternZ (<0) corresponds to sy = -sternZ (>0).
  const syBow = -bowZ;
  const syShoulder = -bowZ * 0.36;
  const syMid = 0.04;
  const syQuarter = -sternZ * 0.72;
  const syStern = -sternZ;

  const shape = new THREE.Shape();
  shape.moveTo(0, syBow);
  // Starboard bow flare to parallel midbody
  shape.bezierCurveTo(
    halfBeam * 0.42,
    syBow + (syShoulder - syBow) * 0.32,
    halfBeam * 0.96,
    syShoulder * 0.85,
    halfBeam,
    syMid,
  );
  // Midbody aft to cruiser stern quarter
  shape.lineTo(halfBeam * 0.96, syQuarter);
  shape.quadraticCurveTo(halfBeam * 0.78, syStern, 0, syStern);
  // Port cruiser stern forward to midbody
  shape.quadraticCurveTo(-halfBeam * 0.78, syStern, -halfBeam * 0.96, syQuarter);
  shape.lineTo(-halfBeam, syMid);
  // Port midbody forward to raked bow stem
  shape.bezierCurveTo(
    -halfBeam * 0.96,
    syShoulder * 0.85,
    -halfBeam * 0.42,
    syBow + (syShoulder - syBow) * 0.32,
    0,
    syBow,
  );

  const usableDepth = Math.max(0.004, height - bevel * 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: usableDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
    curveSegments: 18,
  });

  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingBox();
  if (geometry.boundingBox) {
    geometry.translate(0, -geometry.boundingBox.min.y, 0);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Builds a sculpted 3D tabletop cargo ship miniature (~0.78 world units long, resting on y = 0,
 * bow aligned along local +Z).
 */
export function createShipMiniatureMesh(
  hullColorHex: number = DEFAULT_SHIP_HULL_HEX,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'MercuryShipMiniature';
  group.userData = { interactable: 'ship' };

  const bootTopMat = new THREE.MeshStandardMaterial({
    color: 0x1e2228,
    roughness: 0.52,
    metalness: 0.08,
  });
  const hullMat = new THREE.MeshStandardMaterial({
    color: hullColorHex,
    roughness: 0.36,
    metalness: 0.08,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x4b535c,
    roughness: 0.65,
    metalness: 0.06,
  });
  const hatchMat = new THREE.MeshStandardMaterial({
    color: 0x8c4a32,
    roughness: 0.48,
    metalness: 0.1,
  });
  const creamBridgeMat = new THREE.MeshStandardMaterial({
    color: 0xf3ead7,
    roughness: 0.4,
    metalness: 0.04,
  });
  const windowDarkMat = new THREE.MeshStandardMaterial({
    color: 0x17212b,
    roughness: 0.22,
    metalness: 0.25,
  });
  const goldBandMat = new THREE.MeshStandardMaterial({
    color: 0xe1b24a,
    roughness: 0.3,
    metalness: 0.65,
  });

  // 1. Dark waterline boot-top base (y: 0.000 -> 0.034, length ~0.75)
  const bootGeo = createHullSliceGeometry({
    halfBeam: 0.106,
    sternZ: -0.365,
    bowZ: 0.375,
    height: 0.034,
    bevel: 0.004,
  });
  const bootMesh = new THREE.Mesh(bootGeo, bootTopMat);
  bootMesh.position.y = 0;
  group.add(bootMesh);

  // 2. Flared crimson main hull (y: 0.028 -> 0.118, total length ~0.78: [-0.38, +0.40])
  const hullGeo = createHullSliceGeometry({
    halfBeam: 0.118,
    sternZ: -0.38,
    bowZ: 0.4,
    height: 0.09,
    bevel: 0.009,
  });
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.y = 0.028;
  group.add(hullMesh);

  // 3. Recessed grey weather deck inset atop hull
  const deckGeo = createHullSliceGeometry({
    halfBeam: 0.102,
    sternZ: -0.355,
    bowZ: 0.365,
    height: 0.012,
    bevel: 0.002,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.y = 0.113;
  group.add(deckMesh);

  // 4. Raised bow forecastle deck (z: +0.20 .. +0.405)
  const forecastleGeo = createHullSliceGeometry({
    halfBeam: 0.092,
    sternZ: -0.09,
    bowZ: 0.185,
    height: 0.032,
    bevel: 0.005,
  });
  const forecastleMesh = new THREE.Mesh(forecastleGeo, hullMat);
  forecastleMesh.position.set(0, 0.112, 0.215);
  group.add(forecastleMesh);

  // 5. Two raised cargo hatch covers on deck (representing the 2 Mercury Cargo Holds)
  const hatchPositionsZ = [0.005, 0.135];
  for (const hz of hatchPositionsZ) {
    const coamingMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.132, 0.024, 0.096),
      deckMat,
    );
    coamingMesh.position.set(0, 0.13, hz);
    group.add(coamingMesh);

    const coverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.122, 0.016, 0.086),
      hatchMat,
    );
    coverMesh.position.set(0, 0.147, hz);
    group.add(coverMesh);
  }

  // Slender cargo derrick kingpost between the two holds
  const mastMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.011, 0.115, 8),
    creamBridgeMat,
  );
  mastMesh.position.set(0, 0.175, 0.07);
  group.add(mastMesh);

  // 6. Cream aft bridge house superstructure (two tiers + dark bridge windows)
  const lowerHouse = new THREE.Mesh(
    new THREE.BoxGeometry(0.158, 0.062, 0.145),
    creamBridgeMat,
  );
  lowerHouse.position.set(0, 0.151, -0.175);
  group.add(lowerHouse);

  const upperBridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.174, 0.044, 0.088),
    creamBridgeMat,
  );
  upperBridge.position.set(0, 0.202, -0.152);
  group.add(upperBridge);

  // Tiny dark wheelhouse window band across forward face and bridge wings
  const bridgeWindows = new THREE.Mesh(
    new THREE.BoxGeometry(0.178, 0.016, 0.056),
    windowDarkMat,
  );
  bridgeWindows.position.set(0, 0.207, -0.134);
  group.add(bridgeWindows);

  // Forward porthole strip on lower accommodation deck
  const lowerWindows = new THREE.Mesh(
    new THREE.BoxGeometry(0.124, 0.011, 0.012),
    windowDarkMat,
  );
  lowerWindows.position.set(0, 0.16, -0.102);
  group.add(lowerWindows);

  // 7. Aft funnel stack with Mercury gold band and soot cap
  const funnelGroup = new THREE.Group();
  funnelGroup.position.set(0, 0.182, -0.255);
  funnelGroup.rotation.x = -0.14; // Subtle classic maritime rake aft

  const funnelBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.031, 0.037, 0.086, 14),
    hullMat,
  );
  funnelBody.scale.set(0.82, 1, 1.18);
  funnelBody.position.y = 0.043;
  funnelGroup.add(funnelBody);

  const funnelGoldBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0325, 0.0345, 0.022, 14),
    goldBandMat,
  );
  funnelGoldBand.scale.set(0.83, 1, 1.19);
  funnelGoldBand.position.y = 0.055;
  funnelGroup.add(funnelGoldBand);

  const funnelCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0305, 0.0318, 0.016, 14),
    bootTopMat,
  );
  funnelCap.scale.set(0.82, 1, 1.18);
  funnelCap.position.y = 0.088;
  funnelGroup.add(funnelCap);

  group.add(funnelGroup);

  // Ensure every mesh casts & receives crisp tabletop shadows and carries raycast tag
  group.traverse((child) => {
    child.userData = { interactable: 'ship' };
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return group;
}

function shortestAngleDelta(fromRad: number, toRad: number): number {
  let diff = (toRad - fromRad) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function wrapWorldX(rawX: number): number {
  const halfW = MAP_WORLD_WIDTH * 0.5;
  if (rawX > halfW) return rawX - MAP_WORLD_WIDTH;
  if (rawX < -halfW) return rawX + MAP_WORLD_WIDTH;
  return rawX;
}

/**
 * Computes resting world coordinates on the paper surface for a given graph node.
 */
export function computeShipNodePose(
  nodeId: string,
  nodesById: ReadonlyMap<string, MaritimeNode>,
  currentYaw = Math.PI * 0.5,
): { x: number; y: number; z: number; yaw: number } {
  const node = nodesById.get(nodeId);
  if (!node) {
    return { x: 0, y: BOARD_SURFACE_Y, z: 0, yaw: currentYaw };
  }
  const wp = mapPointToWorld(node.x, node.y, 0);
  return { x: wp.x, y: wp.y, z: wp.z, yaw: currentYaw };
}

/**
 * Advances a multi-node ship voyage animation hop-by-hop (~0.16s per edge,
 * parabolic arc Δy = 0.24 * sin(π * t), smooth bow yaw, and clean wraparound
 * across the International Date Line when |x2 - x1| > MAP_WORLD_WIDTH * 0.5).
 */
export function stepShipVoyage(
  anim: ShipVoyageAnim,
  dtSeconds: number,
  nodesById: ReadonlyMap<string, MaritimeNode>,
  currentYaw: number,
): ShipTransformSample {
  if (anim.path.length < 2) {
    const fallbackId = anim.path[0] ?? '';
    const pose = computeShipNodePose(fallbackId, nodesById, currentYaw);
    return {
      ...pose,
      pitch: 0,
      finished: true,
      currentNodeId: fallbackId,
    };
  }

  let remainingDt = Math.max(0, dtSeconds);
  let yaw = currentYaw;

  while (remainingDt > 0 && anim.segmentIndex < anim.path.length - 1) {
    const segRemainingTime = (1 - anim.progress) * SHIP_HOP_DURATION_SECONDS;
    if (remainingDt >= segRemainingTime) {
      remainingDt -= segRemainingTime;
      anim.segmentIndex += 1;
      anim.progress = 0;
    } else {
      anim.progress += remainingDt / SHIP_HOP_DURATION_SECONDS;
      remainingDt = 0;
    }
  }

  const totalSegments = anim.path.length - 1;
  if (anim.segmentIndex >= totalSegments) {
    anim.segmentIndex = totalSegments;
    anim.progress = 0;
    const finalNodeId = anim.path[anim.path.length - 1];
    const prevNodeId = anim.path[anim.path.length - 2];
    const prevNode = nodesById.get(prevNodeId);
    const finalNode = nodesById.get(finalNodeId);
    if (prevNode && finalNode) {
      const p1 = mapPointToWorld(prevNode.x, prevNode.y, 0);
      const p2 = mapPointToWorld(finalNode.x, finalNode.y, 0);
      let dx = p2.x - p1.x;
      if (dx > MAP_WORLD_WIDTH * 0.5) dx -= MAP_WORLD_WIDTH;
      else if (dx < -MAP_WORLD_WIDTH * 0.5) dx += MAP_WORLD_WIDTH;
      const dz = p2.z - p1.z;
      if (Math.hypot(dx, dz) > 1e-4) {
        yaw = Math.atan2(dx, dz);
      }
    }
    const finalPose = computeShipNodePose(finalNodeId, nodesById, yaw);
    return {
      ...finalPose,
      pitch: 0,
      finished: true,
      currentNodeId: finalNodeId,
    };
  }

  const fromId = anim.path[anim.segmentIndex];
  const toId = anim.path[anim.segmentIndex + 1];
  const fromNode = nodesById.get(fromId);
  const toNode = nodesById.get(toId);

  if (!fromNode || !toNode) {
    const fallbackPose = computeShipNodePose(toId || fromId, nodesById, yaw);
    return {
      ...fallbackPose,
      pitch: 0,
      finished: true,
      currentNodeId: toId || fromId,
    };
  }

  const p1 = mapPointToWorld(fromNode.x, fromNode.y, 0);
  const p2 = mapPointToWorld(toNode.x, toNode.y, 0);

  // Unwrap trans-Pacific International Date Line edges cleanly
  let wrappedDx = p2.x - p1.x;
  if (wrappedDx > MAP_WORLD_WIDTH * 0.5) {
    wrappedDx -= MAP_WORLD_WIDTH;
  } else if (wrappedDx < -MAP_WORLD_WIDTH * 0.5) {
    wrappedDx += MAP_WORLD_WIDTH;
  }
  const dz = p2.z - p1.z;

  const t = Math.max(0, Math.min(1, anim.progress));
  // Smooth ease-in-out horizontal glide paired with crisp parabolic hop
  const smoothT = t * t * (3 - 2 * t);
  const x = wrapWorldX(p1.x + wrappedDx * smoothT);
  const z = p1.z + dz * smoothT;
  const y = BOARD_SURFACE_Y + SHIP_HOP_ARC_HEIGHT * Math.sin(Math.PI * t);

  if (Math.hypot(wrappedDx, dz) > 1e-4) {
    const targetYaw = Math.atan2(wrappedDx, dz);
    const turnBlend = 1 - Math.exp(-Math.max(dtSeconds, 0.016) * 24);
    yaw = yaw + shortestAngleDelta(yaw, targetYaw) * turnBlend;
  }

  // Subtle bow pitch along parabolic arc (nose up lifting off, nose down settling in)
  const pitch = -0.11 * Math.cos(Math.PI * t) * Math.sin(Math.PI * t);

  return {
    x,
    y,
    z,
    yaw,
    pitch,
    finished: false,
    currentNodeId: fromId,
  };
}

/**
 * Applies a sampled voyage transform onto the 3D ship miniature group.
 */
export function applyShipTransform(
  shipGroup: THREE.Object3D,
  sample: { x: number; y: number; z: number; yaw: number; pitch?: number },
): void {
  shipGroup.position.set(sample.x, sample.y, sample.z);
  shipGroup.rotation.set(sample.pitch ?? 0, sample.yaw, 0, 'YXZ');
}
