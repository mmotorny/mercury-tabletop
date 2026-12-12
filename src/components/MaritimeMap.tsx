import React, { useMemo } from 'react';
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  projectGeoToMap,
  type LandPolygon,
  type MaritimeEdge,
  type MaritimeNode,
  type ReachableNodeInfo,
  type RouteResult,
  type ShippingGraphData,
} from '../types/map';
import type { ViewportState } from '../hooks/useMapViewport';

const TILE_INDICES = [-1, 0, 1] as const;

export interface MaritimeMapProps {
  graph: ShippingGraphData;
  landPolygons: ReadonlyArray<LandPolygon>;
  viewport: ViewportState;
  isDragging: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  pointerHandlers: {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void;
  };
  consumeClickSuppression: () => boolean;
  useClassicNames: boolean;
  selectedNodeId: string | null;
  shipNodeId: string;
  activeRoute: RouteResult | null;
  reachableMap: ReadonlyMap<string, ReachableNodeInfo> | null;
  onSelectNode: (nodeId: string) => void;
}

interface SegmentCoords {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface LabelPlacement {
  dx: number;
  dy: number;
  anchor: 'start' | 'middle' | 'end';
}

export function getNodeDisplayName(node: MaritimeNode, useClassicNames: boolean): string {
  if (useClassicNames && node.classicName) {
    return node.classicName;
  }
  if (node.name) {
    return node.name;
  }
  if (node.kind === 'surprise' && node.surpriseNumber !== undefined) {
    return `Surprise #${node.surpriseNumber}`;
  }
  return node.id;
}

/**
 * Compute segment endpoints within a single tile [0, MAP_WIDTH],
 * projecting wrapsPacific edges across the Date Line at x = MAP_WIDTH
 * so tiles [-1, 0, +1] connect smoothly with zero cross-map streaks.
 */
function computeEdgeSegment(
  fromNode: MaritimeNode,
  toNode: MaritimeNode,
  wrapsPacific?: boolean,
  keyPrefix = 'edge',
): SegmentCoords {
  const isWrap = Boolean(wrapsPacific) || Math.abs(fromNode.x - toNode.x) > MAP_WIDTH / 2;
  if (!isWrap) {
    return {
      key: `${keyPrefix}-${fromNode.id}-${toNode.id}`,
      x1: fromNode.x,
      y1: fromNode.y,
      x2: toNode.x,
      y2: toNode.y,
    };
  }
  // Draw across the right Date Line seam (x = MAP_WIDTH) of each tile:
  // Tile -1 covers seam x = 0, Tile 0 covers seam x = 2000, Tile +1 covers x = 4000,
  // preserving exact from -> to orientation for animated route dashes.
  if (fromNode.x > toNode.x) {
    return {
      key: `${keyPrefix}-${fromNode.id}-${toNode.id}`,
      x1: fromNode.x,
      y1: fromNode.y,
      x2: toNode.x + MAP_WIDTH,
      y2: toNode.y,
    };
  }
  return {
    key: `${keyPrefix}-${fromNode.id}-${toNode.id}`,
    x1: fromNode.x + MAP_WIDTH,
    y1: fromNode.y,
    x2: toNode.x,
    y2: toNode.y,
  };
}

/**
 * Deterministically assign non-overlapping badge offsets for ports, canals, and auxiliary ports.
 */
function computeLabelPlacements(
  nodes: ReadonlyArray<MaritimeNode>,
  useClassicNames: boolean,
): Map<string, LabelPlacement> {
  const placements = new Map<string, LabelPlacement>();
  const labeledNodes = nodes.filter(
    (n) => n.kind === 'port' || n.kind === 'canal' || n.kind === 'auxiliary_port',
  );

  const candidates: ReadonlyArray<LabelPlacement> = [
    { dx: 0, dy: 18, anchor: 'middle' },
    { dx: 0, dy: -14, anchor: 'middle' },
    { dx: 13, dy: 4, anchor: 'start' },
    { dx: -13, dy: 4, anchor: 'end' },
    { dx: 11, dy: -11, anchor: 'start' },
    { dx: 11, dy: 15, anchor: 'start' },
    { dx: -11, dy: -11, anchor: 'end' },
    { dx: -11, dy: 15, anchor: 'end' },
  ];

  interface Box {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  const placedBoxes: Box[] = [];

  // Process nodes in denser clusters first so tight regions (Europe/Med/Black Sea) claim optimal slots
  const sortedLabeled = [...labeledNodes].sort((a, b) => {
    const neighborsA = labeledNodes.filter(
      (o) => o.id !== a.id && Math.hypot(o.x - a.x, o.y - a.y) < 110,
    ).length;
    const neighborsB = labeledNodes.filter(
      (o) => o.id !== b.id && Math.hypot(o.x - b.x, o.y - b.y) < 110,
    ).length;
    return neighborsB - neighborsA;
  });

  for (const node of sortedLabeled) {
    const label = getNodeDisplayName(node, useClassicNames);
    const width = Math.max(36, label.length * 6.1 + 12);
    const height = 14;

    let bestCandidate = candidates[0];
    let bestPenalty = Number.POSITIVE_INFINITY;

    for (const cand of candidates) {
      let x1 = node.x + cand.dx;
      if (cand.anchor === 'middle') x1 -= width / 2;
      else if (cand.anchor === 'end') x1 -= width;
      const y1 = node.y + cand.dy - height + 3;
      const box: Box = { x1, y1, x2: x1 + width, y2: y1 + height };

      let penalty = 0;

      // Penalize overlap with already placed label boxes
      for (const other of placedBoxes) {
        const overlapX = Math.max(0, Math.min(box.x2, other.x2) - Math.max(box.x1, other.x1));
        const overlapY = Math.max(0, Math.min(box.y2, other.y2) - Math.max(box.y1, other.y1));
        if (overlapX > 0 && overlapY > 0) {
          penalty += overlapX * overlapY * 12 + 500;
        }
      }

      // Penalize covering nearby nodes (ports, surprises, waypoints)
      for (const otherNode of nodes) {
        if (otherNode.id === node.id) continue;
        const r = otherNode.kind === 'waypoint' ? 5 : 10;
        if (
          otherNode.x + r > box.x1 &&
          otherNode.x - r < box.x2 &&
          otherNode.y + r > box.y1 &&
          otherNode.y - r < box.y2
        ) {
          penalty += otherNode.kind === 'waypoint' ? 55 : 260;
        }
      }

      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestCandidate = cand;
      }
    }

    let finalX1 = node.x + bestCandidate.dx;
    if (bestCandidate.anchor === 'middle') finalX1 -= width / 2;
    else if (bestCandidate.anchor === 'end') finalX1 -= width;
    const finalY1 = node.y + bestCandidate.dy - height + 3;

    placedBoxes.push({
      x1: finalX1,
      y1: finalY1,
      x2: finalX1 + width,
      y2: finalY1 + height,
    });
    placements.set(node.id, bestCandidate);
  }

  return placements;
}

interface StaticTileBackdropProps {
  landPolygons: ReadonlyArray<LandPolygon>;
  edgeSegments: ReadonlyArray<SegmentCoords>;
}

const GRATICULE_MERIDIANS = [-180, -150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150] as const;
const GRATICULE_PARALLELS = [60, 30, -30, -60] as const;

const EQUATOR_Y = projectGeoToMap(0, 0)[1];
const TROPIC_CANCER_Y = projectGeoToMap(0, 23.44)[1];
const TROPIC_CAPRICORN_Y = projectGeoToMap(0, -23.44)[1];
const ARCTIC_CIRCLE_Y = projectGeoToMap(0, 66.56)[1];
const PRIME_MERIDIAN_X = projectGeoToMap(0, 0)[0];

const BERMUDA_TRIANGLE_POINTS = [
  projectGeoToMap(-80.19, 25.76), // Miami
  projectGeoToMap(-64.75, 32.31), // Bermuda
  projectGeoToMap(-66.11, 18.47), // San Juan, Puerto Rico
] as const;

const COMPASS_POS = projectGeoToMap(-132, -33);

const OCEAN_LABELS: ReadonlyArray<{ text: string; lon: number; lat: number; size: number }> = [
  { text: 'NORTH ATLANTIC OCEAN', lon: -42, lat: 34, size: 15 },
  { text: 'SOUTH ATLANTIC OCEAN', lon: -22, lat: -26, size: 15 },
  { text: 'INDIAN OCEAN', lon: 78, lat: -22, size: 16 },
  { text: 'NORTH PACIFIC OCEAN', lon: -158, lat: 30, size: 16 },
  { text: 'SOUTH PACIFIC OCEAN', lon: -108, lat: -24, size: 15 },
  { text: 'ARCTIC OCEAN', lon: 55, lat: 74, size: 13 },
];

const StaticTileBackdrop = React.memo(function StaticTileBackdrop({
  landPolygons,
  edgeSegments,
}: StaticTileBackdropProps) {
  const bermudaPointsAttr = BERMUDA_TRIANGLE_POINTS.map(([x, y]) => `${x},${y}`).join(' ');
  const bermudaCenterX =
    (BERMUDA_TRIANGLE_POINTS[0][0] +
      BERMUDA_TRIANGLE_POINTS[1][0] +
      BERMUDA_TRIANGLE_POINTS[2][0]) /
    3;
  const bermudaCenterY =
    (BERMUDA_TRIANGLE_POINTS[0][1] +
      BERMUDA_TRIANGLE_POINTS[1][1] +
      BERMUDA_TRIANGLE_POINTS[2][1]) /
    3;

  return (
    <g className="tile-static-layer" pointerEvents="none">
      {/* Ocean surface with extended polar bleed so vertical overscroll stays seamless */}
      <rect
        x={0}
        y={-280}
        width={MAP_WIDTH}
        height={MAP_HEIGHT + 560}
        fill="url(#oceanDepthGrad)"
      />

      {/* Top & bottom vintage chart neatline frame */}
      <line x1={0} y1={16} x2={MAP_WIDTH} y2={16} stroke="rgba(224, 179, 84, 0.35)" strokeWidth={1.5} />
      <line
        x1={0}
        y1={MAP_HEIGHT - 16}
        x2={MAP_WIDTH}
        y2={MAP_HEIGHT - 16}
        stroke="rgba(224, 179, 84, 0.35)"
        strokeWidth={1.5}
      />

      {/* Meridians */}
      {GRATICULE_MERIDIANS.map((lon) => {
        const [x] = projectGeoToMap(lon, 0);
        const isDateLine = lon === -180;
        const isPrime = lon === 0;
        return (
          <g key={`meridian-${lon}`}>
            <line
              x1={x}
              y1={16}
              x2={x}
              y2={MAP_HEIGHT - 16}
              stroke={
                isDateLine
                  ? 'rgba(246, 201, 69, 0.32)'
                  : isPrime
                    ? 'rgba(224, 179, 84, 0.28)'
                    : 'rgba(155, 205, 238, 0.11)'
              }
              strokeWidth={isDateLine || isPrime ? 1.2 : 0.75}
              strokeDasharray={isDateLine ? '7 5' : isPrime ? '4 4' : undefined}
            />
            <text
              x={x + 4}
              y={29}
              fill="rgba(198, 222, 241, 0.42)"
              fontSize={8.5}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {isDateLine ? '180° DATE LINE' : isPrime ? '0° GREENWICH' : `${Math.abs(lon)}°${lon < 0 ? 'W' : 'E'}`}
            </text>
          </g>
        );
      })}

      {/* Standard Parallels */}
      {GRATICULE_PARALLELS.map((lat) => {
        const [, y] = projectGeoToMap(0, lat);
        return (
          <line
            key={`parallel-${lat}`}
            x1={0}
            y1={y}
            x2={MAP_WIDTH}
            y2={y}
            stroke="rgba(155, 205, 238, 0.11)"
            strokeWidth={0.75}
          />
        );
      })}

      {/* Arctic Circle (dashed) */}
      <line
        x1={0}
        y1={ARCTIC_CIRCLE_Y}
        x2={MAP_WIDTH}
        y2={ARCTIC_CIRCLE_Y}
        stroke="rgba(165, 228, 255, 0.36)"
        strokeWidth={1.15}
        strokeDasharray="8 5"
      />
      <text
        x={PRIME_MERIDIAN_X - 240}
        y={ARCTIC_CIRCLE_Y - 5}
        fill="rgba(176, 230, 255, 0.48)"
        fontSize={8.5}
        letterSpacing="1.6"
      >
        ARCTIC CIRCLE · 66°33′N
      </text>

      {/* Tropics */}
      <line
        x1={0}
        y1={TROPIC_CANCER_Y}
        x2={MAP_WIDTH}
        y2={TROPIC_CANCER_Y}
        stroke="rgba(224, 179, 84, 0.2)"
        strokeWidth={0.9}
        strokeDasharray="4 5"
      />
      <text
        x={280}
        y={TROPIC_CANCER_Y - 5}
        fill="rgba(224, 179, 84, 0.38)"
        fontSize={8}
        letterSpacing="1.5"
      >
        TROPIC OF CANCER
      </text>

      <line
        x1={0}
        y1={TROPIC_CAPRICORN_Y}
        x2={MAP_WIDTH}
        y2={TROPIC_CAPRICORN_Y}
        stroke="rgba(224, 179, 84, 0.2)"
        strokeWidth={0.9}
        strokeDasharray="4 5"
      />
      <text
        x={280}
        y={TROPIC_CAPRICORN_Y - 5}
        fill="rgba(224, 179, 84, 0.38)"
        fontSize={8}
        letterSpacing="1.5"
      >
        TROPIC OF CAPRICORN
      </text>

      {/* Equator */}
      <line
        x1={0}
        y1={EQUATOR_Y}
        x2={MAP_WIDTH}
        y2={EQUATOR_Y}
        stroke="rgba(224, 179, 84, 0.34)"
        strokeWidth={1.3}
      />
      <text
        x={PRIME_MERIDIAN_X - 180}
        y={EQUATOR_Y - 5}
        fill="rgba(236, 202, 126, 0.5)"
        fontSize={8.5}
        letterSpacing="2"
      >
        EQUATOR · 0°
      </text>

      {/* Subtle Bermuda Triangle hazard polygon */}
      <g className="bermuda-triangle-hazard">
        <polygon
          points={bermudaPointsAttr}
          fill="rgba(217, 56, 41, 0.12)"
          stroke="rgba(242, 110, 88, 0.52)"
          strokeWidth={1.1}
          strokeDasharray="4 3"
        />
        <text
          x={bermudaCenterX}
          y={bermudaCenterY + 3}
          textAnchor="middle"
          fill="rgba(255, 165, 148, 0.68)"
          fontSize={7}
          fontWeight={700}
          letterSpacing="1.1"
        >
          BERMUDA TRIANGLE
        </text>
      </g>

      {/* Ocean Typography Watermarks */}
      {OCEAN_LABELS.map((item) => {
        const [ox, oy] = projectGeoToMap(item.lon, item.lat);
        return (
          <text
            key={item.text}
            x={ox}
            y={oy}
            textAnchor="middle"
            fill="rgba(173, 214, 242, 0.16)"
            fontSize={item.size}
            fontFamily="Georgia, 'Times New Roman', serif"
            fontStyle="italic"
            letterSpacing="4.5"
          >
            {item.text}
          </text>
        );
      })}

      {/* Ornamental Nautical Compass Rose */}
      <g transform={`translate(${COMPASS_POS[0]}, ${COMPASS_POS[1]})`} opacity={0.44}>
        <circle r={42} fill="rgba(10, 27, 44, 0.35)" stroke="#e0b354" strokeWidth={1} />
        <circle r={37} fill="none" stroke="#e0b354" strokeWidth={0.6} strokeDasharray="2 3" />
        <circle r={12} fill="none" stroke="#e0b354" strokeWidth={0.8} />
        {/* Intercardinal rays */}
        <polygon points="0,-28 5,-5 28,0 5,5 0,28 -5,5 -28,0 -5,-5" fill="rgba(224, 179, 84, 0.35)" stroke="#e0b354" strokeWidth={0.7} />
        {/* Cardinal rays */}
        <polygon points="0,-40 6,-7 40,0 6,7 0,40 -6,7 -40,0 -6,-7" fill="#e0b354" stroke="#091929" strokeWidth={0.7} />
        <circle r={3.5} fill="#0b1d2e" stroke="#e0b354" strokeWidth={1} />
        <text x={0} y={-45} textAnchor="middle" fill="#f2d28b" fontSize={9.5} fontWeight={700} fontFamily="Georgia, serif">
          N
        </text>
        <text x={48} y={3} textAnchor="middle" fill="#e0b354" fontSize={8} fontFamily="Georgia, serif">
          E
        </text>
        <text x={0} y={53} textAnchor="middle" fill="#e0b354" fontSize={8} fontFamily="Georgia, serif">
          S
        </text>
        <text x={-48} y={3} textAnchor="middle" fill="#e0b354" fontSize={8} fontFamily="Georgia, serif">
          W
        </text>
      </g>

      {/* Shallow Coastal Shelf Glow + Vintage Parchment Continent Polygons */}
      <g className="continent-polygons">
        {landPolygons.map((poly) => {
          const pts = poly.points.map(([x, y]) => `${x},${y}`).join(' ');
          return (
            <g key={poly.id}>
              <polygon
                points={pts}
                fill="none"
                stroke="rgba(122, 204, 236, 0.18)"
                strokeWidth={6.5}
                strokeLinejoin="round"
              />
              <polygon
                points={pts}
                fill="url(#landParchmentGrad)"
                stroke="#7b6b4d"
                strokeWidth={1.35}
                strokeLinejoin="round"
              />
            </g>
          );
        })}
      </g>

      {/* Shipping Lane Edges */}
      <g className="shipping-lane-edges">
        {edgeSegments.map((seg) => (
          <g key={seg.key}>
            <line
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="rgba(7, 22, 36, 0.55)"
              strokeWidth={3.1}
              strokeLinecap="round"
            />
            <line
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="rgba(130, 206, 255, 0.62)"
              strokeWidth={1.45}
              strokeLinecap="round"
            />
          </g>
        ))}
      </g>
    </g>
  );
});

export const MaritimeMap: React.FC<MaritimeMapProps> = ({
  graph,
  landPolygons,
  viewport,
  isDragging,
  containerRef,
  pointerHandlers,
  consumeClickSuppression,
  useClassicNames,
  selectedNodeId,
  shipNodeId,
  activeRoute,
  reachableMap,
  onSelectNode,
}) => {
  const nodesById = useMemo(() => {
    const map = new Map<string, MaritimeNode>();
    for (const node of graph.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [graph.nodes]);

  const edgeByPair = useMemo(() => {
    const map = new Map<string, MaritimeEdge>();
    for (const edge of graph.edges) {
      map.set(`${edge.from}::${edge.to}`, edge);
      map.set(`${edge.to}::${edge.from}`, edge);
    }
    return map;
  }, [graph.edges]);

  const edgeSegments = useMemo(() => {
    const segments: SegmentCoords[] = [];
    graph.edges.forEach((edge, idx) => {
      const fromNode = nodesById.get(edge.from);
      const toNode = nodesById.get(edge.to);
      if (!fromNode || !toNode) return;
      segments.push(computeEdgeSegment(fromNode, toNode, edge.wrapsPacific, `lane-${idx}`));
    });
    return segments;
  }, [graph.edges, nodesById]);

  const activeRouteSegments = useMemo(() => {
    if (!activeRoute || activeRoute.path.length < 2) return [];
    const segments: SegmentCoords[] = [];
    for (let i = 0; i < activeRoute.path.length - 1; i++) {
      const fromId = activeRoute.path[i];
      const toId = activeRoute.path[i + 1];
      const fromNode = nodesById.get(fromId);
      const toNode = nodesById.get(toId);
      if (!fromNode || !toNode) continue;
      const matchingEdge = edgeByPair.get(`${fromId}::${toId}`);
      segments.push(
        computeEdgeSegment(fromNode, toNode, matchingEdge?.wrapsPacific, `route-${i}`),
      );
    }
    return segments;
  }, [activeRoute, edgeByPair, nodesById]);

  const labelPlacements = useMemo(
    () => computeLabelPlacements(graph.nodes, useClassicNames),
    [graph.nodes, useClassicNames],
  );

  // Render waypoints below special nodes so ports, canals, and surprises always sit cleanly on top
  const orderedNodes = useMemo(() => {
    const rank: Record<MaritimeNode['kind'], number> = {
      waypoint: 0,
      surprise: 1,
      auxiliary_port: 2,
      canal: 3,
      port: 4,
    };
    return [...graph.nodes].sort((a, b) => rank[a.kind] - rank[b.kind]);
  }, [graph.nodes]);

  const shipNode = nodesById.get(shipNodeId) ?? null;

  const handleNodeActivate = (nodeId: string) => {
    if (consumeClickSuppression()) return;
    onSelectNode(nodeId);
  };

  return (
    <div
      ref={containerRef}
      className={`map-viewport-container ${isDragging ? 'is-dragging' : ''}`}
      data-testid="map-viewport"
      {...pointerHandlers}
    >
      <svg
        className="nautical-chart-svg"
        data-testid="nautical-chart-svg"
        width="100%"
        height="100%"
        aria-label="Mercury World Nautical Chart"
      >
        <defs>
          <linearGradient id="oceanDepthGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0d2338" />
            <stop offset="22%" stopColor="#143654" />
            <stop offset="50%" stopColor="#19466b" />
            <stop offset="78%" stopColor="#143654" />
            <stop offset="100%" stopColor="#0d2338" />
          </linearGradient>

          <linearGradient id="landParchmentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e4d7ba" />
            <stop offset="55%" stopColor="#d7c7a6" />
            <stop offset="100%" stopColor="#c7b590" />
          </linearGradient>

          <filter id="tokenShadow" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#040d17" floodOpacity="0.85" />
          </filter>
        </defs>

        <g
          className="chart-world-transform"
          transform={`translate(${viewport.translateX}, ${viewport.translateY}) scale(${viewport.scale})`}
        >
          {TILE_INDICES.map((tileIndex) => {
            const tileOffset = tileIndex * MAP_WIDTH;
            const isPrimaryTile = tileIndex === 0;

            return (
              <g
                key={`world-tile-${tileIndex}`}
                className="chart-world-tile"
                data-tile-index={tileIndex}
                transform={`translate(${tileOffset}, 0)`}
                aria-hidden={isPrimaryTile ? undefined : true}
              >
                <StaticTileBackdrop
                  landPolygons={landPolygons}
                  edgeSegments={edgeSegments}
                />

                {/* Highlighted Route Overlay */}
                {activeRouteSegments.length > 0 && (
                  <g className="active-route-overlay" pointerEvents="none">
                    {activeRouteSegments.map((seg) => (
                      <g key={seg.key}>
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke="rgba(56, 224, 255, 0.34)"
                          strokeWidth={8}
                          strokeLinecap="round"
                        />
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke="#ffd166"
                          strokeWidth={3.2}
                          strokeLinecap="round"
                          strokeDasharray="9 6"
                          className="route-marching-line"
                        />
                      </g>
                    ))}
                  </g>
                )}

                {/* Highlighted 1d6 Dice Reachability Overlay */}
                {reachableMap && reachableMap.size > 0 && (
                  <g className="reachability-overlay" pointerEvents="none">
                    {Array.from(reachableMap.values()).map((info) => {
                      const targetNode = nodesById.get(info.nodeId);
                      if (!targetNode) return null;
                      return info.docksInPort ? (
                        <g
                          key={`reach-${info.nodeId}`}
                          transform={`translate(${targetNode.x}, ${targetNode.y})`}
                        >
                          <circle
                            r={16}
                            fill="rgba(52, 211, 153, 0.2)"
                            stroke="#34d399"
                            strokeWidth={2.2}
                            className="reach-pulse-port"
                          />
                          <circle
                            r={12.5}
                            fill="none"
                            stroke="#fbbf24"
                            strokeWidth={1.3}
                            strokeDasharray="3 2"
                          />
                        </g>
                      ) : (
                        <g
                          key={`reach-${info.nodeId}`}
                          transform={`translate(${targetNode.x}, ${targetNode.y})`}
                        >
                          <circle
                            r={10.5}
                            fill="rgba(56, 189, 248, 0.22)"
                            stroke="#38bdf8"
                            strokeWidth={2}
                            className="reach-pulse-sea"
                          />
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* Maritime Nodes Layer */}
                <g className="maritime-nodes-layer">
                  {orderedNodes.map((node) => {
                    const isSelected = node.id === selectedNodeId;
                    const reachInfo = reachableMap?.get(node.id);
                    const displayName = getNodeDisplayName(node, useClassicNames);
                    const placement = labelPlacements.get(node.id) ?? {
                      dx: 0,
                      dy: 18,
                      anchor: 'middle' as const,
                    };

                    return (
                      <g
                        key={node.id}
                        className={`map-node map-node--${node.kind} ${isSelected ? 'is-selected' : ''} ${reachInfo ? 'is-reachable' : ''}`}
                        transform={`translate(${node.x}, ${node.y})`}
                        onClick={() => handleNodeActivate(node.id)}
                        role={isPrimaryTile ? 'button' : undefined}
                        tabIndex={isPrimaryTile && node.kind !== 'waypoint' ? 0 : undefined}
                        aria-label={
                          isPrimaryTile
                            ? `${displayName}${node.kind === 'port' ? ' Commercial Port' : node.kind === 'canal' ? ' Canal' : node.kind === 'surprise' ? ` Surprise ${node.surpriseNumber}` : ''}`
                            : undefined
                        }
                        onKeyDown={
                          isPrimaryTile
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onSelectNode(node.id);
                                }
                              }
                            : undefined
                        }
                      >
                        {/* Generous >= 14px radius transparent touch hit target for mobile tapping */}
                        <circle r={15} fill="transparent" className="node-hit-target" />

                        {/* Selection highlight halo */}
                        {isSelected && (
                          <circle
                            r={node.kind === 'waypoint' ? 10 : 14.5}
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth={2.2}
                            strokeDasharray="4 2.5"
                            className="selected-node-ring"
                          />
                        )}

                        {node.kind === 'waypoint' && (
                          <circle
                            r={4.1}
                            fill={reachInfo ? '#a5f3fc' : '#6ec6ff'}
                            stroke="#0b253c"
                            strokeWidth={1.4}
                          />
                        )}

                        {node.kind === 'port' && (
                          <>
                            {/* Iconic 1990 double red rings */}
                            <circle r={8.6} fill="#d93829" stroke="#2c0805" strokeWidth={0.9} />
                            <circle r={6.0} fill="#fff9ed" />
                            <circle r={3.6} fill="#d93829" />
                            <PortBadgeLabel
                              text={displayName}
                              dx={placement.dx}
                              dy={placement.dy}
                              anchor={placement.anchor}
                              variant="port"
                              isSelected={isSelected}
                            />
                          </>
                        )}

                        {node.kind === 'canal' && (
                          <>
                            {/* Amber/gold canal lock diamond badge */}
                            <polygon
                              points="0,-10 10,0 0,10 -10,0"
                              fill="#f59e0b"
                              stroke="#1c1304"
                              strokeWidth={1.3}
                            />
                            <polygon
                              points="0,-5.5 5.5,0 0,5.5 -5.5,0"
                              fill="#fef3c7"
                              stroke="#92400e"
                              strokeWidth={0.9}
                            />
                            <PortBadgeLabel
                              text={displayName}
                              dx={placement.dx}
                              dy={placement.dy}
                              anchor={placement.anchor}
                              variant="canal"
                              isSelected={isSelected}
                            />
                          </>
                        )}

                        {node.kind === 'surprise' && (
                          <>
                            {/* Yellow circle with bold dark number 1..20 */}
                            <circle
                              r={7.8}
                              fill="#f6c945"
                              stroke="#231803"
                              strokeWidth={1.35}
                            />
                            <text
                              x={0}
                              y={0.6}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#171207"
                              fontSize={7.8}
                              fontWeight={800}
                              fontFamily="system-ui, -apple-system, sans-serif"
                              pointerEvents="none"
                            >
                              {node.surpriseNumber}
                            </text>
                          </>
                        )}

                        {node.kind === 'auxiliary_port' && (
                          <>
                            {/* Teal harbor/anchor ring */}
                            <circle
                              r={7.0}
                              fill="#14b8a6"
                              stroke="#062825"
                              strokeWidth={1.2}
                            />
                            <circle r={4.3} fill="#0b2830" />
                            <circle r={2.1} fill="#99f6e4" />
                            <PortBadgeLabel
                              text={displayName}
                              dx={placement.dx}
                              dy={placement.dy}
                              anchor={placement.anchor}
                              variant="auxiliary"
                              isSelected={isSelected}
                            />
                          </>
                        )}
                      </g>
                    );
                  })}
                </g>

                {/* Interactive Test Vessel Token */}
                {shipNode && (
                  <g
                    className="vessel-token-group"
                    transform={`translate(${shipNode.x}, ${shipNode.y})`}
                    data-testid={isPrimaryTile ? 'ship-token' : undefined}
                    pointerEvents="none"
                  >
                    <circle
                      r={17}
                      fill="rgba(250, 204, 21, 0.14)"
                      stroke="#facc15"
                      strokeWidth={1.4}
                      className="ship-beacon-ring"
                    />
                    <g transform="translate(0, -14)" filter="url(#tokenShadow)">
                      {/* Pennant / wake base */}
                      <ellipse cx={0} cy={13} rx={8} ry={3} fill="rgba(125, 211, 252, 0.45)" />
                      {/* Stylized merchant ship hull */}
                      <path
                        d="M -12 4 L 11 4 L 15 -2 L -10 -2 Z"
                        fill="#e11d48"
                        stroke="#fff8eb"
                        strokeWidth={1.2}
                        strokeLinejoin="round"
                      />
                      {/* Superstructure & bridge */}
                      <rect
                        x={-7}
                        y={-7}
                        width={9}
                        height={5}
                        rx={1}
                        fill="#fff8eb"
                        stroke="#0b1d2e"
                        strokeWidth={0.9}
                      />
                      {/* Funnel */}
                      <rect
                        x={3}
                        y={-9.5}
                        width={3.5}
                        height={7.5}
                        rx={0.7}
                        fill="#f59e0b"
                        stroke="#0b1d2e"
                        strokeWidth={0.8}
                      />
                    </g>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};

interface PortBadgeLabelProps {
  text: string;
  dx: number;
  dy: number;
  anchor: 'start' | 'middle' | 'end';
  variant: 'port' | 'canal' | 'auxiliary';
  isSelected: boolean;
}

const PortBadgeLabel: React.FC<PortBadgeLabelProps> = ({
  text,
  dx,
  dy,
  anchor,
  variant,
  isSelected,
}) => {
  const estWidth = Math.max(32, text.length * 5.95 + 10);
  const height = 13.5;
  let rectX = dx;
  if (anchor === 'middle') rectX -= estWidth / 2;
  else if (anchor === 'end') rectX -= estWidth;
  const rectY = dy - 10.2;

  const bgFill = isSelected
    ? '#e0b354'
    : variant === 'canal'
      ? 'rgba(46, 29, 5, 0.9)'
      : variant === 'auxiliary'
        ? 'rgba(7, 42, 46, 0.88)'
        : 'rgba(9, 24, 39, 0.86)';

  const strokeColor = isSelected
    ? '#ffffff'
    : variant === 'canal'
      ? '#f59e0b'
      : variant === 'auxiliary'
        ? '#2dd4bf'
        : 'rgba(224, 179, 84, 0.55)';

  const textFill = isSelected
    ? '#091826'
    : variant === 'canal'
      ? '#fde68a'
      : variant === 'auxiliary'
        ? '#99f6e4'
        : '#f8f3e6';

  return (
    <g className="node-badge-label" pointerEvents="none">
      <rect
        x={rectX}
        y={rectY}
        width={estWidth}
        height={height}
        rx={3.5}
        fill={bgFill}
        stroke={strokeColor}
        strokeWidth={0.85}
      />
      <text
        x={dx + (anchor === 'start' ? 5 : anchor === 'end' ? -5 : 0)}
        y={dy}
        textAnchor={anchor}
        fill={textFill}
        fontSize={8.8}
        fontWeight={700}
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
      >
        {text}
      </text>
    </g>
  );
};
