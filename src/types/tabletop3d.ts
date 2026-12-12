import { MAP_HEIGHT, MAP_WIDTH } from './map';

/** Y coordinate of the wooden tabletop surface */
export const TABLE_SURFACE_Y = 0;

/** Y coordinate of the top surface of the unfolded paper map board */
export const BOARD_SURFACE_Y = 0.045;

/** World dimensions of the inner 2000x1000 nautical map frame (exact 2:1 ratio) */
export const MAP_WORLD_WIDTH = 26.0;
export const MAP_WORLD_DEPTH = 13.0;

/** Total world dimensions of the unfolded printed paper sheet (including top ship mats & bottom port card boxes) */
export const PAPER_WORLD_WIDTH = 28.4;
export const PAPER_WORLD_DEPTH = 17.2;

/** Edge length of the physical 3D six-sided tabletop die in world units */
export const DIE_SIZE = 0.84;

export type DieFaceValue = 1 | 2 | 3 | 4 | 5 | 6;

export interface DieBodyState {
  /** World center position [x, y, z] */
  position: [number, number, number];
  /** Linear velocity [vx, vy, vz] in world units/sec */
  velocity: [number, number, number];
  /** Orientation quaternion [x, y, z, w] */
  quaternion: [number, number, number, number];
  /** Angular velocity [wx, wy, wz] in rad/sec (world space) */
  angularVelocity: [number, number, number];
  /** True once the die has come completely to rest flat on a face */
  settled: boolean;
  /** Settled top face value (1..6), or null while still tumbling */
  value: DieFaceValue | null;
  /** Number of surface bounces during current throw */
  bounces: number;
  /** Elapsed simulation time (seconds) for current throw */
  elapsed: number;
}

export interface WorldPoint3D {
  x: number;
  y: number;
  z: number;
}

/**
 * Convert 2D map coordinates (x in [0, 2000], y in [0, 1000]) to 3D world coordinates on the paper surface.
 */
export function mapPointToWorld(mapX: number, mapY: number, yOffset = 0): WorldPoint3D {
  const x = (mapX / MAP_WIDTH - 0.5) * MAP_WORLD_WIDTH;
  const z = (mapY / MAP_HEIGHT - 0.5) * MAP_WORLD_DEPTH;
  return { x, y: BOARD_SURFACE_Y + yOffset, z };
}

/**
 * Convert 3D world (x, z) coordinates back into 2D map coordinates (x in [0, 2000], y in [0, 1000]).
 */
export function worldToMapPoint(worldX: number, worldZ: number): { mapX: number; mapY: number } {
  const mapX = (worldX / MAP_WORLD_WIDTH + 0.5) * MAP_WIDTH;
  const mapY = (worldZ / MAP_WORLD_DEPTH + 0.5) * MAP_HEIGHT;
  return { mapX, mapY };
}
