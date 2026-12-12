import {
  BOARD_SURFACE_Y,
  DIE_SIZE,
  DieBodyState,
  DieFaceValue,
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
} from '../types/tabletop3d';

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

export const DIE_FACE_NORMALS: ReadonlyArray<{
  value: DieFaceValue;
  normal: readonly [number, number, number];
}> = [
  { value: 1, normal: [0, 1, 0] },
  { value: 6, normal: [0, -1, 0] },
  { value: 3, normal: [1, 0, 0] },
  { value: 4, normal: [-1, 0, 0] },
  { value: 2, normal: [0, 0, 1] },
  { value: 5, normal: [0, 0, -1] },
];

const HALF_SIZE = DIE_SIZE / 2;
const DIE_MASS = 1.0;
const DIE_INERTIA = (1 / 6) * DIE_MASS * DIE_SIZE * DIE_SIZE;
const INV_INERTIA = 1 / DIE_INERTIA;

const GRAVITY = -28.0;
const FIXED_SUBSTEP = 1 / 240;
const MAX_FRAME_DT = 0.05;
const BOARD_MARGIN_X = PAPER_WORLD_WIDTH * 0.44;
const BOARD_MARGIN_Z = PAPER_WORLD_DEPTH * 0.44;

const LOCAL_CORNERS: ReadonlyArray<readonly [number, number, number]> = [
  [-HALF_SIZE, -HALF_SIZE, -HALF_SIZE],
  [HALF_SIZE, -HALF_SIZE, -HALF_SIZE],
  [-HALF_SIZE, HALF_SIZE, -HALF_SIZE],
  [HALF_SIZE, HALF_SIZE, -HALF_SIZE],
  [-HALF_SIZE, -HALF_SIZE, HALF_SIZE],
  [HALF_SIZE, -HALF_SIZE, HALF_SIZE],
  [-HALF_SIZE, HALF_SIZE, HALF_SIZE],
  [HALF_SIZE, HALF_SIZE, HALF_SIZE],
];

function normalizeQuat(q: readonly [number, number, number, number]): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-12) {
    return [0, 0, 0, 1];
  }
  const inv = 1 / len;
  return [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv];
}

function multiplyQuat(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function rotateVecByQuat(
  v: readonly [number, number, number],
  q: readonly [number, number, number, number],
): Vec3 {
  const [vx, vy, vz] = v;
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

function crossVec3(a: readonly [number, number, number], b: readonly [number, number, number]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function getBestUpwardFace(quaternion: readonly [number, number, number, number]): {
  value: DieFaceValue;
  worldNormal: Vec3;
} {
  let bestValue: DieFaceValue = 1;
  let bestNormal: Vec3 = [0, 1, 0];
  let bestY = -Infinity;

  for (const face of DIE_FACE_NORMALS) {
    const worldNormal = rotateVecByQuat(face.normal, quaternion);
    if (worldNormal[1] > bestY) {
      bestY = worldNormal[1];
      bestValue = face.value;
      bestNormal = worldNormal;
    }
  }

  return { value: bestValue, worldNormal: bestNormal };
}

export function getTopFaceValue(quaternion: readonly [number, number, number, number]): DieFaceValue {
  return getBestUpwardFace(quaternion).value;
}

export function isDieFlatOnFace(
  quaternion: readonly [number, number, number, number],
  minAlignmentCos = 0.985,
): boolean {
  return getBestUpwardFace(quaternion).worldNormal[1] >= minAlignmentCos;
}

function canonicalQuaternionForTopFace(topFace: DieFaceValue): Quat {
  const s = Math.SQRT1_2;
  switch (topFace) {
    case 1:
      return [0, 0, 0, 1];
    case 6:
      return [1, 0, 0, 0];
    case 3:
      return [0, 0, s, s];
    case 4:
      return [0, 0, -s, s];
    case 2:
      return [-s, 0, 0, s];
    case 5:
      return [s, 0, 0, s];
  }
}

function snapQuaternionFlatPreservingYaw(q: readonly [number, number, number, number]): Quat {
  const { worldNormal } = getBestUpwardFace(q);
  const [nx, ny, nz] = worldNormal;
  // Minimal rotation aligning worldNormal -> [0, 1, 0] with zero extra yaw twist
  const alignQuat = normalizeQuat([-nz, 0, nx, 1 + Math.max(-0.9999, ny)]);
  return normalizeQuat(multiplyQuat(alignQuat, q));
}

export function createDieBody(
  initialPosition?: readonly [number, number, number],
  topFace?: DieFaceValue,
): DieBodyState {
  const face: DieFaceValue = topFace ?? 1;
  const x = initialPosition ? initialPosition[0] : 0;
  const z = initialPosition ? initialPosition[2] : 0;
  return {
    position: [x, BOARD_SURFACE_Y + HALF_SIZE, z],
    velocity: [0, 0, 0],
    quaternion: canonicalQuaternionForTopFace(face),
    angularVelocity: [0, 0, 0],
    settled: true,
    value: face,
    bounces: 0,
    elapsed: 0,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomUnitQuat(rng: () => number): Quat {
  const u1 = clamp(rng(), 1e-6, 1 - 1e-6);
  const u2 = rng() * Math.PI * 2;
  const u3 = rng() * Math.PI * 2;
  const s1 = Math.sqrt(1 - u1);
  const s2 = Math.sqrt(u1);
  return normalizeQuat([
    s1 * Math.sin(u2),
    s1 * Math.cos(u2),
    s2 * Math.sin(u3),
    s2 * Math.cos(u3),
  ]);
}

export function throwDie(
  _prev: DieBodyState,
  options?: { targetX?: number; targetZ?: number; rng?: () => number },
): DieBodyState {
  const rng = options?.rng ?? Math.random;

  const targetX = clamp(
    options?.targetX ?? (rng() - 0.5) * (BOARD_MARGIN_X * 0.9),
    -BOARD_MARGIN_X * 0.72,
    BOARD_MARGIN_X * 0.72,
  );
  const targetZ = clamp(
    options?.targetZ ?? (rng() - 0.5) * (BOARD_MARGIN_Z * 0.9),
    -BOARD_MARGIN_Z * 0.72,
    BOARD_MARGIN_Z * 0.72,
  );

  const launchAngle = rng() * Math.PI * 2;
  const launchDist = 3.2 + rng() * 2.2;
  const startX = clamp(
    targetX - Math.cos(launchAngle) * launchDist,
    -BOARD_MARGIN_X * 0.88,
    BOARD_MARGIN_X * 0.88,
  );
  const startZ = clamp(
    targetZ - Math.sin(launchAngle) * launchDist,
    -BOARD_MARGIN_Z * 0.88,
    BOARD_MARGIN_Z * 0.88,
  );
  const startY = 2.45 + rng() * 0.6;

  const dx = targetX - startX;
  const dz = targetZ - startZ;
  const horizDist = Math.hypot(dx, dz);
  const desiredSpeed = 5.4 + rng() * 3.0;
  const dirX = horizDist > 1e-4 ? dx / horizDist : Math.cos(launchAngle);
  const dirZ = horizDist > 1e-4 ? dz / horizDist : Math.sin(launchAngle);

  const vx = dirX * desiredSpeed;
  const vy = 0.8 + rng() * 1.3;
  const vz = dirZ * desiredSpeed;

  // Multi-axis 3D spin between 14 and 26 rad/s
  const zAxis = rng() * 2 - 1;
  const azimuth = rng() * Math.PI * 2;
  const radial = Math.sqrt(Math.max(0, 1 - zAxis * zAxis));
  let ax = radial * Math.cos(azimuth);
  let ay = zAxis;
  let az = radial * Math.sin(azimuth);

  // Guarantee multi-axis tumble (no pure single-axis flat spin)
  if (Math.hypot(ax, az) < 0.35) {
    ax += 0.45 * Math.cos(azimuth);
    az += 0.45 * Math.sin(azimuth);
    const inv = 1 / Math.hypot(ax, ay, az);
    ax *= inv;
    ay *= inv;
    az *= inv;
  }

  const spinMag = 14 + rng() * 12;

  return {
    position: [startX, startY, startZ],
    velocity: [vx, vy, vz],
    quaternion: randomUnitQuat(rng),
    angularVelocity: [ax * spinMag, ay * spinMag, az * spinMag],
    settled: false,
    value: null,
    bounces: 0,
    elapsed: 0,
  };
}

export function stepDiePhysics(state: DieBodyState, dt: number): DieBodyState {
  if (state.settled) {
    return state;
  }

  const clampedDt = clamp(dt, 0, MAX_FRAME_DT);
  if (clampedDt <= 0) {
    return state;
  }

  const substeps = Math.max(1, Math.ceil(clampedDt / FIXED_SUBSTEP));
  const subDt = clampedDt / substeps;

  let [px, py, pz] = state.position;
  let [vx, vy, vz] = state.velocity;
  let q: Quat = [
    state.quaternion[0],
    state.quaternion[1],
    state.quaternion[2],
    state.quaternion[3],
  ];
  let [wx, wy, wz] = state.angularVelocity;
  let bounces = state.bounces;
  let elapsed = state.elapsed;
  let hadContactThisStep = false;

  for (let step = 0; step < substeps; step++) {
    elapsed += subDt;

    // Gravity & gentle air drag
    vy += GRAVITY * subDt;
    const airDamp = Math.exp(-0.3 * subDt);
    vx *= airDamp;
    vy *= airDamp;
    vz *= airDamp;
    wx *= airDamp;
    wy *= airDamp;
    wz *= airDamp;

    // Linear position integration
    px += vx * subDt;
    py += vy * subDt;
    pz += vz * subDt;

    // Quaternion orientation integration from world-space angular velocity
    const dqx = 0.5 * (wx * q[3] + wy * q[2] - wz * q[1]);
    const dqy = 0.5 * (wy * q[3] + wz * q[0] - wx * q[2]);
    const dqz = 0.5 * (wz * q[3] + wx * q[1] - wy * q[0]);
    const dqw = 0.5 * (-wx * q[0] - wy * q[1] - wz * q[2]);
    q = normalizeQuat([
      q[0] + dqx * subDt,
      q[1] + dqy * subDt,
      q[2] + dqz * subDt,
      q[3] + dqw * subDt,
    ]);

    // Soft tabletop board margin bumpers
    if (px > BOARD_MARGIN_X) {
      px = BOARD_MARGIN_X;
      if (vx > 0) vx = -vx * 0.42;
    } else if (px < -BOARD_MARGIN_X) {
      px = -BOARD_MARGIN_X;
      if (vx < 0) vx = -vx * 0.42;
    }

    if (pz > BOARD_MARGIN_Z) {
      pz = BOARD_MARGIN_Z;
      if (vz > 0) vz = -vz * 0.42;
    } else if (pz < -BOARD_MARGIN_Z) {
      pz = -BOARD_MARGIN_Z;
      if (vz < 0) vz = -vz * 0.42;
    }

    // Evaluate all 8 rotated cube corners against BOARD_SURFACE_Y
    const cornerOffsets: Vec3[] = [];
    let minCornerY = Infinity;
    for (let i = 0; i < LOCAL_CORNERS.length; i++) {
      const offset = rotateVecByQuat(LOCAL_CORNERS[i], q);
      cornerOffsets.push(offset);
      const worldY = py + offset[1];
      if (worldY < minCornerY) {
        minCornerY = worldY;
      }
    }

    if (minCornerY <= BOARD_SURFACE_Y + 0.002) {
      hadContactThisStep = true;
      const preImpactVy = vy;

      if (minCornerY < BOARD_SURFACE_Y) {
        py += BOARD_SURFACE_Y - minCornerY;
      }

      // Average contact point across corners touching the board surface
      let rx = 0;
      let ry = 0;
      let rz = 0;
      let contactCount = 0;
      const contactThreshold = BOARD_SURFACE_Y + 0.004;

      for (let i = 0; i < cornerOffsets.length; i++) {
        const off = cornerOffsets[i];
        if (py + off[1] <= contactThreshold) {
          rx += off[0];
          ry += off[1];
          rz += off[2];
          contactCount++;
        }
      }

      if (contactCount > 0) {
        const invCount = 1 / contactCount;
        rx *= invCount;
        ry *= invCount;
        rz *= invCount;

        // Contact point velocity v_c = v + w x r
        const vcx = vx + (wy * rz - wz * ry);
        const vcy = vy + (wz * rx - wx * rz);
        const vcz = vz + (wx * ry - wy * rx);

        if (vcy < 0) {
          const impactSpeed = -vcy;
          const restitution =
            impactSpeed > 0.65
              ? 0.42
              : impactSpeed > 0.22
                ? ((impactSpeed - 0.22) / (0.65 - 0.22)) * 0.42
                : 0;

          // Effective inverse mass along surface normal n = [0, 1, 0]
          const rCrossN2 = rx * rx + rz * rz;
          const kNormal = 1 / DIE_MASS + INV_INERTIA * rCrossN2;
          const jn = (-(1 + restitution) * vcy) / kNormal;

          // Tangential Coulomb friction impulse
          let jtx = 0;
          let jtz = 0;
          const vtSpeed = Math.hypot(vcx, vcz);
          if (vtSpeed > 1e-6) {
            const tx = vcx / vtSpeed;
            const tz = vcz / vtSpeed;
            const rCrossT: Vec3 = [ry * tz, rz * tx - rx * tz, -ry * tx];
            const rCrossT2 =
              rCrossT[0] * rCrossT[0] + rCrossT[1] * rCrossT[1] + rCrossT[2] * rCrossT[2];
            const kTangent = 1 / DIE_MASS + INV_INERTIA * rCrossT2;
            const mu = 0.35;
            const jt = Math.max(-mu * jn, -vtSpeed / kTangent);
            jtx = jt * tx;
            jtz = jt * tz;
          }

          vx += jtx / DIE_MASS;
          vy += jn / DIE_MASS;
          vz += jtz / DIE_MASS;

          const torqueImpulse = crossVec3([rx, ry, rz], [jtx, jn, jtz]);
          wx += torqueImpulse[0] * INV_INERTIA;
          wy += torqueImpulse[1] * INV_INERTIA;
          wz += torqueImpulse[2] * INV_INERTIA;

          if (preImpactVy < -1.2 && vy > preImpactVy + 0.8) {
            // Only count discrete macro bounces (vy crosses above -1.2 or strongly rebounds)
            if (vy >= -1.2 || impactSpeed > 2.0) {
              bounces += 1;
            }
          }
        }

        // Gravity contact tipping torque: (r x [0, -m*g, 0]) = (r x [0, m*|g|, 0])
        const supportForceY = DIE_MASS * Math.abs(GRAVITY);
        const gravTorqueX = -rz * supportForceY;
        const gravTorqueZ = rx * supportForceY;
        wx += gravTorqueX * INV_INERTIA * subDt * 0.35;
        wz += gravTorqueZ * INV_INERTIA * subDt * 0.35;

        // Low-energy watershed tipping & paper surface friction so the die never stalls on an edge/corner
        const linSpeed = Math.hypot(vx, vy, vz);
        const angSpeed = Math.hypot(wx, wy, wz);
        const { worldNormal } = getBestUpwardFace(q);

        if (linSpeed < 2.6 && angSpeed < 9.0) {
          // Shortest torque direction tipping toward the winning face past the 45-deg edge watershed
          const tipAxisX = -worldNormal[2];
          const tipAxisZ = worldNormal[0];
          const tipStrength = 42.0;
          wx += tipAxisX * tipStrength * subDt;
          wz += tipAxisZ * tipStrength * subDt;

          const surfaceSlideDamp = Math.exp(-6.5 * subDt);
          const surfaceSpinDamp = Math.exp(-5.5 * subDt);
          vx *= surfaceSlideDamp;
          vz *= surfaceSlideDamp;
          wx *= surfaceSpinDamp;
          wy *= surfaceSpinDamp;
          wz *= surfaceSpinDamp;
        }

        // Extra flat-face settling damping once nearly flat on the paper
        if (worldNormal[1] >= 0.992 && Math.abs(vy) < 0.4) {
          const flatDamp = Math.exp(-16.0 * subDt);
          vx *= flatDamp;
          vy *= flatDamp;
          vz *= flatDamp;
          wx *= flatDamp;
          wy *= flatDamp;
          wz *= flatDamp;
        }
      }
    }
  }

  const finalLinSpeed = Math.hypot(vx, vy, vz);
  const finalAngSpeed = Math.hypot(wx, wy, wz);
  const nearlyFlat = isDieFlatOnFace(q, 0.999);

  if (
    (elapsed > 0.25 &&
      hadContactThisStep &&
      nearlyFlat &&
      finalLinSpeed < 0.06 &&
      finalAngSpeed < 0.12) ||
    elapsed >= 2.55
  ) {
    const snappedQuat = snapQuaternionFlatPreservingYaw(q);
    return {
      position: [px, BOARD_SURFACE_Y + HALF_SIZE, pz],
      velocity: [0, 0, 0],
      quaternion: snappedQuat,
      angularVelocity: [0, 0, 0],
      settled: true,
      value: getTopFaceValue(snappedQuat),
      bounces,
      elapsed,
    };
  }

  return {
    position: [px, py, pz],
    velocity: [vx, vy, vz],
    quaternion: q,
    angularVelocity: [wx, wy, wz],
    settled: false,
    value: null,
    bounces,
    elapsed,
  };
}
