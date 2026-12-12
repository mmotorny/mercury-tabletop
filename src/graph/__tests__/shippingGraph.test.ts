import { describe, expect, it } from 'vitest';
import {
  AUXILIARY_PORTS,
  CANALS,
  COMMERCIAL_PORTS,
  NODES_BY_ID,
  SHIPPING_GRAPH,
} from '../../data/shippingGraph';
import { SURPRISE_BY_NUMBER, SURPRISE_EVENTS } from '../../data/surprises';
import { WORLD_LAND_POLYGONS } from '../../data/worldLandPolygons';
import { MAP_HEIGHT, MAP_WIDTH } from '../../types/map';
import {
  buildAdjacencyList,
  findNearestCommercialPort,
  findReachableNodes,
  findShortestRoute,
} from '../pathfinding';

describe('Mercury Global Maritime Graph & Pathfinding', () => {
  describe('Commercial Ports, Canals & Auxiliary Ports', () => {
    it('includes all 30 commercial ports with exact 7 / 10 / 13 tariff tier distribution', () => {
      const ports = SHIPPING_GRAPH.nodes.filter((n) => n.kind === 'port');
      expect(ports).toHaveLength(30);
      expect(COMMERCIAL_PORTS).toHaveLength(30);

      const tier3000 = ports.filter((p) => p.tariff === 3000);
      const tier2000 = ports.filter((p) => p.tariff === 2000);
      const tier1000 = ports.filter((p) => p.tariff === 1000);

      expect(tier3000).toHaveLength(7);
      expect(tier2000).toHaveLength(10);
      expect(tier1000).toHaveLength(13);

      expect(tier3000.map((p) => p.name).sort()).toEqual([
        'London',
        'Los Angeles',
        'Marseille',
        'New York',
        'Rotterdam',
        'Vancouver',
        'Yokohama',
      ]);

      // Verify historical ~1990 classic names are preserved on renamed ports
      expect(NODES_BY_ID.get('st_petersburg')?.classicName).toBe('Leningrad');
      expect(NODES_BY_ID.get('mumbai')?.classicName).toBe('Bombay');
      expect(NODES_BY_ID.get('ho_chi_minh_city')?.classicName).toBe('Saigon');
      expect(NODES_BY_ID.get('kuwait_city')?.classicName).toBe('El-Kuwait');
    });

    it('includes Panama and Suez canals at 3,000 C.U. tariff and Brisbane & Santa Cruz auxiliary ports', () => {
      const canals = SHIPPING_GRAPH.nodes.filter((n) => n.kind === 'canal');
      expect(canals).toHaveLength(2);
      expect(CANALS).toHaveLength(2);

      const panama = NODES_BY_ID.get('panama_canal');
      const suez = NODES_BY_ID.get('suez_canal');
      expect(panama?.kind).toBe('canal');
      expect(panama?.tariff).toBe(3000);
      expect(suez?.kind).toBe('canal');
      expect(suez?.tariff).toBe(3000);

      const auxPorts = SHIPPING_GRAPH.nodes.filter((n) => n.kind === 'auxiliary_port');
      expect(auxPorts).toHaveLength(2);
      expect(AUXILIARY_PORTS).toHaveLength(2);
      expect(NODES_BY_ID.get('brisbane')?.kind).toBe('auxiliary_port');
      expect(NODES_BY_ID.get('santa_cruz')?.kind).toBe('auxiliary_port');
    });
  });

  describe('Surprise Table & Map Surprise Nodes', () => {
    it('defines all 20 historical Surprise events (#1..#20) and places all 20 on the map', () => {
      expect(SURPRISE_EVENTS).toHaveLength(20);
      expect(SURPRISE_BY_NUMBER.size).toBe(20);

      const surpriseNodes = SHIPPING_GRAPH.nodes.filter((n) => n.kind === 'surprise');
      expect(surpriseNodes).toHaveLength(20);

      for (let num = 1; num <= 20; num += 1) {
        const event = SURPRISE_BY_NUMBER.get(num);
        expect(event).toBeDefined();
        expect(event?.number).toBe(num);

        const mapNode = surpriseNodes.find((n) => n.surpriseNumber === num);
        expect(mapNode, `Expected map surprise node #${num}`).toBeDefined();
        expect(mapNode?.id).toBe(`surprise-${num}`);
      }

      // Spot-check signature mechanics from Section 7.1
      const bermuda = SURPRISE_BY_NUMBER.get(5);
      expect(bermuda?.cashDelta).toBe(-70000);
      expect(bermuda?.skipTurns).toBe(3);
      expect(bermuda?.sinksShip).toBe(true);

      const coralReef = SURPRISE_BY_NUMBER.get(6);
      expect(coralReef?.cashDelta).toBe(-10000);
      expect(coralReef?.divertTo).toBe('brisbane');

      const salvage = SURPRISE_BY_NUMBER.get(7);
      expect(salvage?.cashDelta).toBe(7000);
      expect(salvage?.skipTurns).toBe(0);

      const illness = SURPRISE_BY_NUMBER.get(8);
      expect(illness?.divertTo).toBe('santa_cruz');
    });
  });

  describe('Coordinate Bounds, Icon Spacing, Edge Validity & World Land Polygons', () => {
    it('keeps all node coordinates in bounds with unique IDs and >= 16 px pairwise separation', () => {
      const seenIds = new Set<string>();
      for (const node of SHIPPING_GRAPH.nodes) {
        expect(seenIds.has(node.id), `Duplicate node id: ${node.id}`).toBe(false);
        seenIds.add(node.id);
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.x).toBeLessThan(MAP_WIDTH);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeLessThanOrEqual(MAP_HEIGHT);
      }

      let minDistance = Infinity;
      let closestPair = '';
      for (let i = 0; i < SHIPPING_GRAPH.nodes.length; i += 1) {
        const a = SHIPPING_GRAPH.nodes[i];
        for (let j = i + 1; j < SHIPPING_GRAPH.nodes.length; j += 1) {
          const b = SHIPPING_GRAPH.nodes[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < minDistance) {
            minDistance = dist;
            closestPair = `${a.id} <-> ${b.id} (${dist.toFixed(1)} px)`;
          }
        }
      }

      expect(minDistance, `Closest pair too tight: ${closestPair}`).toBeGreaterThanOrEqual(16);
    });

    it('validates all edges reference valid distinct nodes and wrapsPacific edges cross the Date Line', () => {
      expect(SHIPPING_GRAPH.edges.length).toBeGreaterThan(150);

      const wrapEdges = SHIPPING_GRAPH.edges.filter((edge) => edge.wrapsPacific);
      expect(wrapEdges.length).toBeGreaterThanOrEqual(3);

      for (const edge of SHIPPING_GRAPH.edges) {
        const fromNode = NODES_BY_ID.get(edge.from);
        const toNode = NODES_BY_ID.get(edge.to);
        expect(fromNode, `Missing edge.from node: ${edge.from}`).toBeDefined();
        expect(toNode, `Missing edge.to node: ${edge.to}`).toBeDefined();
        expect(edge.from).not.toBe(edge.to);

        if (edge.wrapsPacific && fromNode && toNode) {
          const minX = Math.min(fromNode.x, toNode.x);
          const maxX = Math.max(fromNode.x, toNode.x);
          expect(minX).toBeLessThan(220);
          expect(maxX).toBeGreaterThan(MAP_WIDTH - 220);
        }
      }
    });

    it('keeps all world coastline polygon vertices within map bounds without wrapping across x=0/MAP_WIDTH', () => {
      expect(WORLD_LAND_POLYGONS.length).toBeGreaterThanOrEqual(20);
      for (const poly of WORLD_LAND_POLYGONS) {
        expect(poly.points.length).toBeGreaterThanOrEqual(3);
        let minX = Infinity;
        let maxX = -Infinity;
        for (const [x, y] of poly.points) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(MAP_WIDTH);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(MAP_HEIGHT);
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
        }
        // No single polygon should wrap across the Date Line from x~0 to x~2000
        expect(maxX - minX, `Polygon ${poly.id} spans across Date Line`).toBeLessThan(
          MAP_WIDTH - 40,
        );
      }
    });
  });

  describe('Global Connectivity & Pathfinding Engine', () => {
    it('reaches every other commercial port and both auxiliary ports from every commercial port without passing through intermediate ports', () => {
      const targetDestinations = [...COMMERCIAL_PORTS, ...AUXILIARY_PORTS];

      for (const origin of COMMERCIAL_PORTS) {
        for (const dest of targetDestinations) {
          const route = findShortestRoute(SHIPPING_GRAPH, origin.id, dest.id);
          expect(route, `No route from ${origin.id} to ${dest.id}`).not.toBeNull();
          if (!route) continue;

          if (origin.id === dest.id) {
            expect(route.steps).toBe(0);
            expect(route.path).toEqual([origin.id]);
          } else {
            expect(route.steps).toBeGreaterThan(0);
            expect(route.path[0]).toBe(origin.id);
            expect(route.path[route.path.length - 1]).toBe(dest.id);

            // Intermediate nodes strictly between origin and destination must never be ports
            for (let i = 1; i < route.path.length - 1; i += 1) {
              const midNode = NODES_BY_ID.get(route.path[i]);
              expect(midNode?.kind).not.toBe('port');
              expect(midNode?.kind).not.toBe('auxiliary_port');
            }
          }
        }
      }
    });

    it('demonstrates Suez and Panama canal shortcut efficacy and respects avoidCanals / avoidSurprises', () => {
      const londonToMumbaiOpen = findShortestRoute(SHIPPING_GRAPH, 'london', 'mumbai');
      const londonToMumbaiNoCanals = findShortestRoute(SHIPPING_GRAPH, 'london', 'mumbai', {
        avoidCanals: true,
      });

      expect(londonToMumbaiOpen).not.toBeNull();
      expect(londonToMumbaiNoCanals).not.toBeNull();
      expect(londonToMumbaiOpen!.canalsCrossed).toContain('suez_canal');
      expect(londonToMumbaiOpen!.estimatedCanalTolls).toBe(3000);
      expect(londonToMumbaiNoCanals!.canalsCrossed).toHaveLength(0);
      expect(londonToMumbaiNoCanals!.estimatedCanalTolls).toBe(0);
      expect(londonToMumbaiOpen!.steps).toBeLessThan(londonToMumbaiNoCanals!.steps);

      const nyToLaOpen = findShortestRoute(SHIPPING_GRAPH, 'new_york', 'los_angeles');
      const nyToLaNoCanals = findShortestRoute(SHIPPING_GRAPH, 'new_york', 'los_angeles', {
        avoidCanals: true,
      });

      expect(nyToLaOpen).not.toBeNull();
      expect(nyToLaNoCanals).not.toBeNull();
      expect(nyToLaOpen!.canalsCrossed).toContain('panama_canal');
      expect(nyToLaOpen!.estimatedCanalTolls).toBe(3000);
      expect(nyToLaNoCanals!.canalsCrossed).toHaveLength(0);
      expect(nyToLaOpen!.steps).toBeLessThan(nyToLaNoCanals!.steps);

      // Avoiding surprises produces routes with zero surprise circles traversed
      const safeAtlanticRoute = findShortestRoute(SHIPPING_GRAPH, 'london', 'new_york', {
        avoidSurprises: true,
      });
      expect(safeAtlanticRoute).not.toBeNull();
      expect(safeAtlanticRoute!.surprisesAlongPath).toHaveLength(0);
    });

    it('demonstrates Pacific Date Line wraparound efficacy between Yokohama and Vancouver', () => {
      const yokohamaToVancouver = findShortestRoute(SHIPPING_GRAPH, 'yokohama', 'vancouver');
      const yokohamaToLondon = findShortestRoute(SHIPPING_GRAPH, 'yokohama', 'london');

      expect(yokohamaToVancouver).not.toBeNull();
      expect(yokohamaToLondon).not.toBeNull();
      expect(yokohamaToVancouver!.steps).toBeLessThan(yokohamaToLondon!.steps);

      const wrapEdgeKeys = new Set<string>();
      for (const edge of SHIPPING_GRAPH.edges) {
        if (edge.wrapsPacific) {
          wrapEdgeKeys.add(`${edge.from}->${edge.to}`);
          wrapEdgeKeys.add(`${edge.to}->${edge.from}`);
        }
      }

      let crossedPacificWrap = false;
      for (let i = 0; i < yokohamaToVancouver!.path.length - 1; i += 1) {
        const key = `${yokohamaToVancouver!.path[i]}->${yokohamaToVancouver!.path[i + 1]}`;
        if (wrapEdgeKeys.has(key)) {
          crossedPacificWrap = true;
          break;
        }
      }
      expect(crossedPacificWrap).toBe(true);
    });

    it('finds nearest commercial port accurately from sea nodes, auxiliary ports, and commercial ports', () => {
      const fromPort = findNearestCommercialPort(SHIPPING_GRAPH, 'rotterdam');
      expect(fromPort).toEqual({
        path: ['rotterdam'],
        steps: 0,
        canalsCrossed: [],
        estimatedCanalTolls: 0,
        surprisesAlongPath: [],
      });

      const fromBrisbane = findNearestCommercialPort(SHIPPING_GRAPH, 'brisbane');
      expect(fromBrisbane).not.toBeNull();
      expect(fromBrisbane!.path[fromBrisbane!.path.length - 1]).toBe('sydney');
      expect(fromBrisbane!.steps).toBe(1);

      const fromStorm = findNearestCommercialPort(SHIPPING_GRAPH, 'surprise-1');
      expect(fromStorm).not.toBeNull();
      expect(NODES_BY_ID.get(fromStorm!.path[fromStorm!.path.length - 1])?.kind).toBe('port');
    });

    it('computes single-roll reachable nodes with early port docking and exact-pip sea destinations', () => {
      const adj = buildAdjacencyList(SHIPPING_GRAPH);
      expect(adj.get('london')?.length).toBeGreaterThanOrEqual(2);

      // Roll 4 pips starting from London
      const reachable = findReachableNodes(SHIPPING_GRAPH, 'london', 4);
      expect(reachable.length).toBeGreaterThan(0);

      // Rotterdam and Hamburg are reachable in fewer than 4 pips and allow early docking
      const rotterdamReach = reachable.find((r) => r.nodeId === 'rotterdam');
      expect(rotterdamReach).toBeDefined();
      expect(rotterdamReach!.docksInPort).toBe(true);
      expect(rotterdamReach!.distance).toBeLessThanOrEqual(4);
      expect(rotterdamReach!.distance).toBe(2);

      const hamburgReach = reachable.find((r) => r.nodeId === 'hamburg');
      expect(hamburgReach).toBeDefined();
      expect(hamburgReach!.docksInPort).toBe(true);
      expect(hamburgReach!.distance).toBe(2);

      for (const item of reachable) {
        const target = NODES_BY_ID.get(item.nodeId);
        expect(target).toBeDefined();
        expect(item.path[0]).toBe('london');
        expect(item.path[item.path.length - 1]).toBe(item.nodeId);
        expect(item.path.length - 1).toBe(item.distance);

        if (target?.kind === 'port' || target?.kind === 'auxiliary_port') {
          expect(item.docksInPort).toBe(true);
          expect(item.distance).toBeGreaterThanOrEqual(1);
          expect(item.distance).toBeLessThanOrEqual(4);
        } else {
          expect(item.docksInPort).toBe(false);
          expect(item.distance).toBe(4);
        }

        // Verify intermediate nodes on the movement path never pass through a port
        for (let i = 1; i < item.path.length - 1; i += 1) {
          const mid = NODES_BY_ID.get(item.path[i]);
          expect(mid?.kind).not.toBe('port');
          expect(mid?.kind).not.toBe('auxiliary_port');
        }
      }
    });
  });
});
