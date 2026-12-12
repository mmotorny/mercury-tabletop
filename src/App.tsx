import React, { useCallback, useMemo, useState } from 'react';
import {
  AUXILIARY_PORTS,
  CANALS,
  COMMERCIAL_PORTS,
  NODES_BY_ID,
  SHIPPING_GRAPH,
} from './data/shippingGraph';
import { SURPRISE_BY_NUMBER } from './data/surprises';
import { WORLD_LAND_POLYGONS } from './data/worldLandPolygons';
import { findReachableNodes, findShortestRoute } from './graph/pathfinding';
import { useMapViewport } from './hooks/useMapViewport';
import { getNodeDisplayName, MaritimeMap } from './components/MaritimeMap';
import { TopBar } from './components/TopBar';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import type { MaritimeNode, ReachableNodeInfo, RouteOptions } from './types/map';

function resolveNodeById(
  lookup: ReadonlyMap<string, MaritimeNode> | Readonly<Record<string, MaritimeNode>>,
  id: string,
): MaritimeNode | undefined {
  if (lookup instanceof Map) {
    return lookup.get(id);
  }
  return (lookup as Readonly<Record<string, MaritimeNode>>)[id];
}

function getDefaultPortId(preferredIds: readonly string[]): string {
  for (const id of preferredIds) {
    if (resolveNodeById(NODES_BY_ID, id)) {
      return id;
    }
  }
  return COMMERCIAL_PORTS[0]?.id ?? SHIPPING_GRAPH.nodes[0]?.id ?? 'london';
}

export const App: React.FC = () => {
  const {
    viewport,
    isDragging,
    containerRef,
    handlers,
    zoomIn,
    zoomOut,
    resetView,
    centerOnPoint,
    consumeClickSuppression,
  } = useMapViewport();

  const nodesMap = useMemo(() => {
    if (NODES_BY_ID instanceof Map) {
      return NODES_BY_ID as ReadonlyMap<string, MaritimeNode>;
    }
    const map = new Map<string, MaritimeNode>();
    for (const node of SHIPPING_GRAPH.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, []);

  const navigableNodes = useMemo(
    () => [...COMMERCIAL_PORTS, ...CANALS, ...AUXILIARY_PORTS],
    [],
  );

  const initialShipId = useMemo(() => getDefaultPortId(['london', 'odessa', 'rotterdam']), []);
  const initialDestId = useMemo(
    () =>
      getDefaultPortId(
        initialShipId === 'odessa'
          ? ['yokohama', 'singapore', 'havana']
          : ['odessa', 'yokohama', 'singapore'],
      ),
    [initialShipId],
  );

  const [useClassicNames, setUseClassicNames] = useState(false);
  const [shipNodeId, setShipNodeId] = useState<string>(initialShipId);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialShipId);
  const [activeTab, setActiveTab] = useState<InspectorTab>('details');
  const [mobileSheetOpen, setMobileSheetOpen] = useState<boolean>(false);

  // Sail & 1d6 Reach state
  const [activePipRoll, setActivePipRoll] = useState<number | null>(null);
  const [sailStatusMessage, setSailStatusMessage] = useState<string | null>(null);

  // Route & Canal Planner state
  const [routeOriginId, setRouteOriginId] = useState<string>(initialShipId);
  const [routeDestinationId, setRouteDestinationId] = useState<string>(initialDestId);
  const [routeOptions, setRouteOptions] = useState<RouteOptions>({
    avoidCanals: false,
    avoidSurprises: false,
  });
  const [showRouteOnMap, setShowRouteOnMap] = useState<boolean>(false);

  const reachableList = useMemo(() => {
    if (activePipRoll === null) return [];
    return findReachableNodes(SHIPPING_GRAPH, shipNodeId, activePipRoll);
  }, [activePipRoll, shipNodeId]);

  const reachableMap = useMemo(() => {
    if (activePipRoll === null) return null;
    const map = new Map<string, ReachableNodeInfo>();
    for (const info of reachableList) {
      map.set(info.nodeId, info);
    }
    return map;
  }, [activePipRoll, reachableList]);

  const plannedRoute = useMemo(
    () => findShortestRoute(SHIPPING_GRAPH, routeOriginId, routeDestinationId, routeOptions),
    [routeDestinationId, routeOptions, routeOriginId],
  );

  const activeMapRoute = useMemo(() => {
    if (activeTab === 'route' || showRouteOnMap) {
      return plannedRoute;
    }
    return null;
  }, [activeTab, plannedRoute, showRouteOnMap]);

  const selectedNode = selectedNodeId ? (nodesMap.get(selectedNodeId) ?? null) : null;
  const shipNode = nodesMap.get(shipNodeId) ?? null;

  const handleCenterOnNode = useCallback(
    (nodeId: string) => {
      const target = nodesMap.get(nodeId);
      if (!target) return;
      centerOnPoint(target.x, target.y, Math.max(viewport.scale, 1.05));
    },
    [centerOnPoint, nodesMap, viewport.scale],
  );

  const handleMoveShipToNode = useCallback(
    (nodeId: string, viaRollPips?: number) => {
      const target = nodesMap.get(nodeId);
      if (!target) return;

      const reachInfo = reachableMap?.get(nodeId);
      setShipNodeId(nodeId);
      setSelectedNodeId(nodeId);
      setActivePipRoll(null);

      const label = getNodeDisplayName(target, useClassicNames);
      if (target.kind === 'surprise' && target.surpriseNumber) {
        const ev = SURPRISE_BY_NUMBER.get(target.surpriseNumber);
        setSailStatusMessage(
          `Stopped on Surprise #${target.surpriseNumber}${ev ? `: ${ev.title}` : ''}!`,
        );
      } else if (target.kind === 'port' || target.kind === 'auxiliary_port') {
        const stepNote = reachInfo
          ? ` (${reachInfo.distance} of ${viaRollPips ?? reachInfo.distance} pips used)`
          : '';
        const feeNote = target.tariff
          ? ` · Port dues: ${target.tariff.toLocaleString('en-US')} C.U.`
          : '';
        setSailStatusMessage(`Docked at ${label}${stepNote}${feeNote}`);
      } else if (target.kind === 'canal') {
        setSailStatusMessage(`Entered ${label} (3,000 C.U. canal transit toll).`);
      } else {
        setSailStatusMessage(
          viaRollPips
            ? `Sailed ${viaRollPips} ${viaRollPips === 1 ? 'pip' : 'pips'} to sea junction.`
            : `Positioned vessel at ${label}.`,
        );
      }
    },
    [nodesMap, reachableMap, useClassicNames],
  );

  const handleMapNodeSelect = useCallback(
    (nodeId: string) => {
      // If 1d6 reach mode is active and the tapped node is reachable, sail the vessel there!
      if (activePipRoll !== null && reachableMap?.has(nodeId)) {
        handleMoveShipToNode(nodeId, activePipRoll);
        return;
      }
      setSelectedNodeId(nodeId);
      setActiveTab('details');
      setMobileSheetOpen(true);
    },
    [activePipRoll, handleMoveShipToNode, reachableMap],
  );

  const handleInspectorSelectNode = useCallback(
    (nodeId: string, shouldCenter = false) => {
      setSelectedNodeId(nodeId);
      setActiveTab('details');
      setMobileSheetOpen(true);
      if (shouldCenter) {
        handleCenterOnNode(nodeId);
      }
    },
    [handleCenterOnNode],
  );

  const handleJumpToNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      setActiveTab('details');
      handleCenterOnNode(nodeId);
    },
    [handleCenterOnNode],
  );

  const handlePlotRouteFromShip = useCallback(
    (destinationId: string) => {
      setRouteOriginId(shipNodeId);
      setRouteDestinationId(destinationId);
      setShowRouteOnMap(true);
      setActiveTab('route');
      setMobileSheetOpen(true);
    },
    [shipNodeId],
  );

  const handleSelectPipCount = useCallback((pips: number) => {
    setActivePipRoll(pips);
    setSailStatusMessage(null);
    setActiveTab('sail');
  }, []);

  const handleRoll1d6 = useCallback(() => {
    const rolled = Math.floor(Math.random() * 6) + 1;
    setActivePipRoll(rolled);
    setSailStatusMessage(`Rolled ${rolled} on 1d6! Select a highlighted destination to sail.`);
    setActiveTab('sail');
  }, []);

  const handleLocateShip = useCallback(() => {
    if (!shipNode) return;
    setSelectedNodeId(shipNode.id);
    centerOnPoint(shipNode.x, shipNode.y, Math.max(viewport.scale, 1.1));
  }, [centerOnPoint, shipNode, viewport.scale]);

  return (
    <div className="app-shell">
      <TopBar
        navigableNodes={navigableNodes}
        selectedNodeId={selectedNodeId}
        useClassicNames={useClassicNames}
        onToggleClassicNames={() => setUseClassicNames((prev) => !prev)}
        onJumpToNode={handleJumpToNode}
      />

      <main className="workspace-main">
        <div className="map-stage-wrap">
          <MaritimeMap
            graph={SHIPPING_GRAPH}
            landPolygons={WORLD_LAND_POLYGONS}
            viewport={viewport}
            isDragging={isDragging}
            containerRef={containerRef}
            pointerHandlers={handlers}
            consumeClickSuppression={consumeClickSuppression}
            useClassicNames={useClassicNames}
            selectedNodeId={selectedNodeId}
            shipNodeId={shipNodeId}
            activeRoute={activeMapRoute}
            reachableMap={reachableMap}
            onSelectNode={handleMapNodeSelect}
          />

          {/* Thumb-Friendly Floating Map Controls */}
          <div className="floating-map-controls" role="toolbar" aria-label="Map Viewport Controls">
            <button
              type="button"
              className="map-ctrl-btn"
              aria-label="Zoom In"
              title="Zoom In (+)"
              onClick={zoomIn}
            >
              +
            </button>
            <button
              type="button"
              className="map-ctrl-btn"
              aria-label="Zoom Out"
              title="Zoom Out (−)"
              onClick={zoomOut}
            >
              −
            </button>
            <div className="map-zoom-readout" aria-live="polite">
              {Math.round(viewport.scale * 100)}%
            </div>
            <button
              type="button"
              className="map-ctrl-btn map-ctrl-btn--text"
              aria-label="Reset View"
              title="Reset Map View (0)"
              onClick={resetView}
            >
              Reset View
            </button>
            <button
              type="button"
              className="map-ctrl-btn map-ctrl-btn--text"
              aria-label="Locate Ship"
              title="Center on Test Vessel"
              onClick={handleLocateShip}
            >
              🚢 Locate Ship
            </button>
          </div>
        </div>

        <InspectorPanel
          graph={SHIPPING_GRAPH}
          nodesById={nodesMap}
          surprisesByNumber={SURPRISE_BY_NUMBER}
          navigableNodes={navigableNodes}
          useClassicNames={useClassicNames}
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            if (tab === 'route') {
              setShowRouteOnMap(true);
            }
          }}
          mobileSheetOpen={mobileSheetOpen}
          onToggleMobileSheet={() => setMobileSheetOpen((prev) => !prev)}
          selectedNode={selectedNode}
          shipNode={shipNode}
          onSelectNode={handleInspectorSelectNode}
          onMoveShipToNode={handleMoveShipToNode}
          onCenterOnNode={handleCenterOnNode}
          onPlotRouteFromShip={handlePlotRouteFromShip}
          activePipRoll={activePipRoll}
          reachableList={reachableList}
          sailStatusMessage={sailStatusMessage}
          onSelectPipCount={handleSelectPipCount}
          onRoll1d6={handleRoll1d6}
          onClearReach={() => setActivePipRoll(null)}
          routeOriginId={routeOriginId}
          routeDestinationId={routeDestinationId}
          routeOptions={routeOptions}
          plannedRoute={plannedRoute}
          onChangeRouteOrigin={(id) => {
            setRouteOriginId(id);
            setShowRouteOnMap(true);
          }}
          onChangeRouteDestination={(id) => {
            setRouteDestinationId(id);
            setShowRouteOnMap(true);
          }}
          onSwapRouteEndpoints={() => {
            setRouteOriginId(routeDestinationId);
            setRouteDestinationId(routeOriginId);
            setShowRouteOnMap(true);
          }}
          onChangeRouteOptions={(opts) => {
            setRouteOptions(opts);
            setShowRouteOnMap(true);
          }}
          onClearPlannedRoute={() => setShowRouteOnMap(false)}
        />
      </main>
    </div>
  );
};

export default App;
