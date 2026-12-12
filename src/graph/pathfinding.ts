import type {
  MaritimeNode,
  ReachableNodeInfo,
  RouteOptions,
  RouteResult,
  ShippingGraphData,
} from '../types/map';

const DEFAULT_CANAL_TOLL = 3000;

function isDockablePort(node: MaritimeNode): boolean {
  return node.kind === 'port' || node.kind === 'auxiliary_port';
}

function isPassableIntermediateSeaNode(node: MaritimeNode): boolean {
  return node.kind === 'waypoint' || node.kind === 'canal' || node.kind === 'surprise';
}

function buildNodeLookup(graph: ShippingGraphData): Map<string, MaritimeNode> {
  const map = new Map<string, MaritimeNode>();
  for (const node of graph.nodes) {
    map.set(node.id, node);
  }
  return map;
}

function buildRouteResult(
  path: string[],
  nodeById: ReadonlyMap<string, MaritimeNode>,
): RouteResult {
  const canalsCrossed: string[] = [];
  let estimatedCanalTolls = 0;
  const surprisesAlongPath: number[] = [];

  // Inspect every node entered along the route (excluding the origin cell).
  for (let i = 1; i < path.length; i += 1) {
    const node = nodeById.get(path[i]);
    if (!node) continue;
    if (node.kind === 'canal') {
      canalsCrossed.push(node.id);
      estimatedCanalTolls += node.tariff ?? DEFAULT_CANAL_TOLL;
    } else if (node.kind === 'surprise' && typeof node.surpriseNumber === 'number') {
      surprisesAlongPath.push(node.surpriseNumber);
    }
  }

  return {
    path,
    steps: Math.max(0, path.length - 1),
    canalsCrossed,
    estimatedCanalTolls,
    surprisesAlongPath,
  };
}

function reconstructPath(parent: ReadonlyMap<string, string>, startId: string, endId: string): string[] {
  const reversed: string[] = [endId];
  let curr = endId;
  while (curr !== startId) {
    const prev = parent.get(curr);
    if (!prev) break;
    reversed.push(prev);
    curr = prev;
  }
  reversed.reverse();
  return reversed;
}

/**
 * Builds an undirected adjacency list mapping each node ID to its connected neighbor IDs.
 */
export function buildAdjacencyList(graph: ShippingGraphData): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes) {
    adjacency.set(node.id, []);
  }

  for (const edge of graph.edges) {
    const fromNeighbors = adjacency.get(edge.from);
    const toNeighbors = adjacency.get(edge.to);
    if (!fromNeighbors || !toNeighbors || edge.from === edge.to) {
      continue;
    }
    if (!fromNeighbors.includes(edge.to)) {
      fromNeighbors.push(edge.to);
    }
    if (!toNeighbors.includes(edge.from)) {
      toNeighbors.push(edge.from);
    }
  }

  return adjacency;
}

/**
 * Finds a minimum-step maritime route from `fromId` to `toId` using BFS.
 *
 * Ships cannot pass through intermediate commercial or auxiliary ports without docking,
 * so strictly intermediate nodes along the returned path are restricted to `waypoint`,
 * `canal`, and `surprise` nodes (further filtered by `options`).
 */
export function findShortestRoute(
  graph: ShippingGraphData,
  fromId: string,
  toId: string,
  options?: RouteOptions,
): RouteResult | null {
  const nodeById = buildNodeLookup(graph);
  const startNode = nodeById.get(fromId);
  const targetNode = nodeById.get(toId);

  if (!startNode || !targetNode) {
    return null;
  }

  if (fromId === toId) {
    return {
      path: [fromId],
      steps: 0,
      canalsCrossed: [],
      estimatedCanalTolls: 0,
      surprisesAlongPath: [],
    };
  }

  if (options?.avoidCanals && targetNode.kind === 'canal') {
    return null;
  }
  if (options?.avoidSurprises && targetNode.kind === 'surprise') {
    return null;
  }

  const adjacency = buildAdjacencyList(graph);
  const visited = new Set<string>([fromId]);
  const parent = new Map<string, string>();
  const queue: string[] = [fromId];
  let head = 0;

  while (head < queue.length) {
    const currentId = queue[head];
    head += 1;
    const neighbors = adjacency.get(currentId) ?? [];

    for (const neighborId of neighbors) {
      if (visited.has(neighborId)) {
        continue;
      }

      const neighborNode = nodeById.get(neighborId);
      if (!neighborNode) {
        continue;
      }

      if (options?.avoidCanals && neighborNode.kind === 'canal') {
        continue;
      }
      if (options?.avoidSurprises && neighborNode.kind === 'surprise') {
        continue;
      }

      if (neighborId === toId) {
        parent.set(neighborId, currentId);
        const path = reconstructPath(parent, fromId, toId);
        return buildRouteResult(path, nodeById);
      }

      if (isPassableIntermediateSeaNode(neighborNode)) {
        visited.add(neighborId);
        parent.set(neighborId, currentId);
        queue.push(neighborId);
      }
    }
  }

  return null;
}

/**
 * Computes all valid movement destinations for a single ship roll of `diceRoll` pips.
 *
 * - Commercial and auxiliary ports reached in `1 <= steps <= diceRoll` end movement
 *   immediately upon docking (`docksInPort: true`, reported at their shortest `distance`).
 * - Sea nodes (`waypoint`, `canal`, `surprise`) must consume the exact `diceRoll` along
 *   a non-self-intersecting path without passing through any intermediate port
 *   (`docksInPort: false`, `distance: diceRoll`).
 */
export function findReachableNodes(
  graph: ShippingGraphData,
  fromId: string,
  diceRoll: number,
): ReachableNodeInfo[] {
  const maxSteps = Math.floor(diceRoll);
  if (!Number.isFinite(maxSteps) || maxSteps < 1) {
    return [];
  }

  const nodeById = buildNodeLookup(graph);
  if (!nodeById.has(fromId)) {
    return [];
  }

  const adjacency = buildAdjacencyList(graph);
  const results = new Map<string, ReachableNodeInfo>();

  // Level-order traversal of simple paths ensures the first time a port is reached
  // is guaranteed to be via a minimum-step path.
  let frontier: string[][] = [[fromId]];

  for (let step = 1; step <= maxSteps; step += 1) {
    const nextFrontier: string[][] = [];
    // Deduplicate frontier expansions at the exact final step easily, while keeping
    // distinct simple-path prefixes during intermediate steps so loops don't block valid detours.
    for (const pathSoFar of frontier) {
      const currentId = pathSoFar[pathSoFar.length - 1];
      const neighbors = adjacency.get(currentId) ?? [];

      for (const neighborId of neighbors) {
        if (pathSoFar.includes(neighborId)) {
          continue;
        }
        const neighborNode = nodeById.get(neighborId);
        if (!neighborNode) {
          continue;
        }

        const candidatePath = [...pathSoFar, neighborId];

        if (isDockablePort(neighborNode)) {
          if (!results.has(neighborId)) {
            results.set(neighborId, {
              nodeId: neighborId,
              distance: step,
              docksInPort: true,
              path: candidatePath,
            });
          }
          // Movement ends upon entering any port; never expand beyond a port.
          continue;
        }

        if (step === maxSteps) {
          if (!results.has(neighborId)) {
            results.set(neighborId, {
              nodeId: neighborId,
              distance: maxSteps,
              docksInPort: false,
              path: candidatePath,
            });
          }
        } else if (isPassableIntermediateSeaNode(neighborNode)) {
          nextFrontier.push(candidatePath);
        }
      }
    }

    frontier = nextFrontier;
    if (frontier.length === 0) {
      break;
    }
  }

  return Array.from(results.values()).sort(
    (a, b) => a.distance - b.distance || a.nodeId.localeCompare(b.nodeId),
  );
}

/**
 * Finds the nearest commercial port (`kind === 'port'`) from `fromId`.
 * Returns a 0-step route if `fromId` is already a commercial port.
 */
export function findNearestCommercialPort(
  graph: ShippingGraphData,
  fromId: string,
): RouteResult | null {
  const nodeById = buildNodeLookup(graph);
  const startNode = nodeById.get(fromId);
  if (!startNode) {
    return null;
  }

  if (startNode.kind === 'port') {
    return {
      path: [fromId],
      steps: 0,
      canalsCrossed: [],
      estimatedCanalTolls: 0,
      surprisesAlongPath: [],
    };
  }

  const adjacency = buildAdjacencyList(graph);
  const visited = new Set<string>([fromId]);
  const parent = new Map<string, string>();
  const queue: string[] = [fromId];
  let head = 0;

  while (head < queue.length) {
    const currentId = queue[head];
    head += 1;
    const neighbors = adjacency.get(currentId) ?? [];

    for (const neighborId of neighbors) {
      if (visited.has(neighborId)) {
        continue;
      }

      const neighborNode = nodeById.get(neighborId);
      if (!neighborNode) {
        continue;
      }

      if (neighborNode.kind === 'port') {
        parent.set(neighborId, currentId);
        const path = reconstructPath(parent, fromId, neighborId);
        return buildRouteResult(path, nodeById);
      }

      if (isPassableIntermediateSeaNode(neighborNode)) {
        visited.add(neighborId);
        parent.set(neighborId, currentId);
        queue.push(neighborId);
      }
    }
  }

  return null;
}
