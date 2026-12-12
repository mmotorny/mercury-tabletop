export const MAP_WIDTH = 2000;
export const MAP_HEIGHT = 1000;

export type NodeKind =
  | 'port'           // One of the 30 commercial ports (double red ring)
  | 'canal'          // Panama or Suez Canal (3,000 C.U. toll gate)
  | 'auxiliary_port' // Secondary diversion port (Brisbane, Santa Cruz)
  | 'surprise'       // Yellow numbered circle (#1 - #20)
  | 'waypoint';      // Light-blue shipping lane circle / ocean junction

export type TariffTier = 1000 | 2000 | 3000;

export interface MaritimeNode {
  id: string;
  kind: NodeKind;
  /** Map X coordinate in [0, MAP_WIDTH) */
  x: number;
  /** Map Y coordinate in [0, MAP_HEIGHT] */
  y: number;
  /** Modern English display name (ports, canals, auxiliary ports, or notable sea junctions) */
  name?: string;
  /** Classic ~1990 board name when different from modern name (e.g., "Leningrad", "Bombay", "Saigon") */
  classicName?: string;
  /** Country or sea territory label */
  country?: string;
  /** Country flag emoji for compact UI badges */
  flag?: string;
  /** Port or canal tariff in Currency Units (1000, 2000, or 3000) */
  tariff?: TariffTier;
  /** Surprise event number (1..20) when kind === 'surprise' */
  surpriseNumber?: number;
  /** Geographic basin/region label (e.g., "North Atlantic", "Mediterranean", "Indo-Pacific") */
  region?: string;
}

export interface MaritimeEdge {
  from: string;
  to: string;
  /** True when this edge crosses the International Date Line across the Pacific (left <-> right map edge) */
  wrapsPacific?: boolean;
}

export interface SurpriseEventDef {
  number: number; // 1..20
  title: string;
  description: string;
  skipTurns: number;
  /** Positive = reward (+7000), Negative = fine/cost (-5000, -70000, etc.) */
  cashDelta: number;
  divertTo?: 'nearest_port' | 'brisbane' | 'santa_cruz';
  sinksShip?: boolean;
}

export interface LandPolygon {
  id: string;
  name: string;
  /** Closed polygon ring of [x, y] coordinates in MAP_WIDTH x MAP_HEIGHT space */
  points: ReadonlyArray<readonly [number, number]>;
}

export interface ShippingGraphData {
  nodes: ReadonlyArray<MaritimeNode>;
  edges: ReadonlyArray<MaritimeEdge>;
  surprises: ReadonlyArray<SurpriseEventDef>;
}

export interface RouteOptions {
  avoidSurprises?: boolean;
  avoidCanals?: boolean;
}

export interface RouteResult {
  /** Ordered node IDs from start to goal (inclusive) */
  path: string[];
  /** Number of edges (movement pips) along the route */
  steps: number;
  /** Canal node IDs traversed along the path */
  canalsCrossed: string[];
  /** Sum of canal tolls along the route (in C.U.) */
  estimatedCanalTolls: number;
  /** Surprise numbers encountered along the route, if any */
  surprisesAlongPath: number[];
}

export interface ReachableNodeInfo {
  nodeId: string;
  /** Minimum pips required to reach this node */
  distance: number;
  /** True if entering a port (per rules, docking ends movement even with leftover pips) */
  docksInPort: boolean;
  /** Shortest path of node IDs from origin to this node */
  path: string[];
}

/**
 * Project geographic (longitude, latitude) degrees into MAP_WIDTH x MAP_HEIGHT space.
 * Longitude [-180, 180] maps linearly to [0, MAP_WIDTH].
 * Latitude [-65, 78] maps with light high-latitude expansion for clear European & Arctic port spacing.
 */
export function projectGeoToMap(lon: number, lat: number): readonly [number, number] {
  const clampedLon = ((lon + 180) % 360 + 360) % 360 - 180;
  const x = Math.round(((clampedLon + 180) / 360) * MAP_WIDTH * 10) / 10;

  const minLat = -62;
  const maxLat = 78;
  const clampedLat = Math.max(minLat, Math.min(maxLat, lat));
  // Mild Mercator-like stretch so crowded European/Mediterranean latitudes separate cleanly
  const toMerc = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return Math.log(Math.tan(Math.PI / 4 + rad / 2));
  };
  const mMin = toMerc(minLat);
  const mMax = toMerc(maxLat);
  const mVal = toMerc(clampedLat);
  const mercNorm = (mMax - mVal) / (mMax - mMin);
  const linNorm = (maxLat - clampedLat) / (maxLat - minLat);
  // 55% Mercator + 45% linear avoids extreme Greenland/Arctic distortion while keeping Europe spacious
  const blended = 0.55 * mercNorm + 0.45 * linNorm;
  const y = Math.round((40 + blended * (MAP_HEIGHT - 80)) * 10) / 10;
  return [x, y] as const;
}
