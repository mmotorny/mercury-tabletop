import React, { useMemo } from 'react';
import type {
  MaritimeNode,
  ReachableNodeInfo,
  RouteOptions,
  RouteResult,
  ShippingGraphData,
  SurpriseEventDef,
} from '../types/map';
import { findNearestCommercialPort } from '../graph/pathfinding';
import { getNodeDisplayName } from './MaritimeMap';

export type InspectorTab = 'details' | 'sail' | 'route';

export interface InspectorPanelProps {
  graph: ShippingGraphData;
  nodesById: ReadonlyMap<string, MaritimeNode>;
  surprisesByNumber: ReadonlyMap<number, SurpriseEventDef>;
  navigableNodes: ReadonlyArray<MaritimeNode>;
  useClassicNames: boolean;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  mobileSheetOpen: boolean;
  onToggleMobileSheet: () => void;
  selectedNode: MaritimeNode | null;
  shipNode: MaritimeNode | null;
  onSelectNode: (nodeId: string, centerMap?: boolean) => void;
  onMoveShipToNode: (nodeId: string, viaRollPips?: number) => void;
  onCenterOnNode: (nodeId: string) => void;
  onPlotRouteFromShip: (destinationId: string) => void;
  // Sail & 1d6 state
  activePipRoll: number | null;
  reachableList: ReadonlyArray<ReachableNodeInfo>;
  sailStatusMessage: string | null;
  onSelectPipCount: (pips: number) => void;
  onRoll1d6: () => void;
  onClearReach: () => void;
  // Route Planner state
  routeOriginId: string;
  routeDestinationId: string;
  routeOptions: RouteOptions;
  plannedRoute: RouteResult | null;
  onChangeRouteOrigin: (nodeId: string) => void;
  onChangeRouteDestination: (nodeId: string) => void;
  onSwapRouteEndpoints: () => void;
  onChangeRouteOptions: (options: RouteOptions) => void;
  onClearPlannedRoute: () => void;
}

const DIE_PIPS = [1, 2, 3, 4, 5, 6] as const;

function formatCU(amount: number): string {
  return `${Math.abs(amount).toLocaleString('en-US')} C.U.`;
}

function getKindBadgeText(kind: MaritimeNode['kind']): string {
  switch (kind) {
    case 'port':
      return 'Commercial Port';
    case 'canal':
      return 'Interoceanic Canal';
    case 'surprise':
      return 'Surprise Space';
    case 'auxiliary_port':
      return 'Auxiliary Diversion Port';
    case 'waypoint':
      return 'Shipping Lane Junction';
  }
}

function getTariffTierLabel(tariff: number, kind: MaritimeNode['kind']): string {
  if (kind === 'canal') return 'Canal Transit Toll';
  if (tariff === 3000) return 'Tier 1 · High Tariff';
  if (tariff === 2000) return 'Tier 2 · Medium Tariff';
  return 'Tier 3 · Low Tariff';
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  graph,
  nodesById,
  surprisesByNumber,
  navigableNodes,
  useClassicNames,
  activeTab,
  onTabChange,
  mobileSheetOpen,
  onToggleMobileSheet,
  selectedNode,
  shipNode,
  onSelectNode,
  onMoveShipToNode,
  onCenterOnNode,
  onPlotRouteFromShip,
  activePipRoll,
  reachableList,
  sailStatusMessage,
  onSelectPipCount,
  onRoll1d6,
  onClearReach,
  routeOriginId,
  routeDestinationId,
  routeOptions,
  plannedRoute,
  onChangeRouteOrigin,
  onChangeRouteDestination,
  onSwapRouteEndpoints,
  onChangeRouteOptions,
  onClearPlannedRoute,
}) => {
  const sortedNavigable = useMemo(() => {
    return [...navigableNodes].sort((a, b) =>
      getNodeDisplayName(a, useClassicNames).localeCompare(
        getNodeDisplayName(b, useClassicNames),
      ),
    );
  }, [navigableNodes, useClassicNames]);

  const selectedSurprise = useMemo(() => {
    if (!selectedNode || selectedNode.kind !== 'surprise' || !selectedNode.surpriseNumber) {
      return null;
    }
    return surprisesByNumber.get(selectedNode.surpriseNumber) ?? null;
  }, [selectedNode, surprisesByNumber]);

  const surpriseDiversionInfo = useMemo(() => {
    if (!selectedNode || !selectedSurprise?.divertTo) return null;

    if (selectedSurprise.divertTo === 'nearest_port') {
      const nearest = findNearestCommercialPort(graph, selectedNode.id);
      if (!nearest || nearest.path.length === 0) return null;
      const targetId = nearest.path[nearest.path.length - 1];
      const targetNode = nodesById.get(targetId);
      if (!targetNode) return null;
      return {
        node: targetNode,
        steps: nearest.steps,
        label: 'Nearest Commercial Port',
      };
    }

    const fixedId = selectedSurprise.divertTo;
    const targetNode = nodesById.get(fixedId);
    if (!targetNode) return null;
    return {
      node: targetNode,
      steps: null,
      label: fixedId === 'brisbane' ? 'Mandatory Drydock Port' : 'Medical Evacuation Port',
    };
  }, [graph, nodesById, selectedNode, selectedSurprise]);

  const dockableReachable = useMemo(
    () => reachableList.filter((r) => r.docksInPort),
    [reachableList],
  );

  const seaReachable = useMemo(
    () => reachableList.filter((r) => !r.docksInPort),
    [reachableList],
  );

  const specialSeaReachable = useMemo(
    () =>
      seaReachable.filter((r) => {
        const n = nodesById.get(r.nodeId);
        return n && n.kind !== 'waypoint';
      }),
    [nodesById, seaReachable],
  );

  const handleSelectTab = (tab: InspectorTab) => {
    onTabChange(tab);
    if (!mobileSheetOpen) {
      onToggleMobileSheet();
    }
  };

  const mobileSummaryText = useMemo(() => {
    if (activeTab === 'sail' && activePipRoll) {
      return `1d6 Roll: ${activePipRoll} (${reachableList.length} reachable)`;
    }
    if (activeTab === 'route' && plannedRoute) {
      return `Route: ${plannedRoute.steps} pips`;
    }
    if (selectedNode) {
      return getNodeDisplayName(selectedNode, useClassicNames);
    }
    return shipNode ? `Ship at ${getNodeDisplayName(shipNode, useClassicNames)}` : 'Chart Inspector';
  }, [activePipRoll, activeTab, plannedRoute, reachableList.length, selectedNode, shipNode, useClassicNames]);

  return (
    <aside
      className={`inspector-panel ${mobileSheetOpen ? 'is-open' : 'is-collapsed'}`}
      aria-label="Maritime Chart Inspector and Navigation Planner"
    >
      {/* Mobile Bottom-Sheet Handle & Summary Bar */}
      <div className="inspector-sheet-bar">
        <button
          type="button"
          className="inspector-sheet-handle-btn"
          onClick={onToggleMobileSheet}
          aria-expanded={mobileSheetOpen}
        >
          <span className="sheet-grab-pill" aria-hidden="true" />
          <div className="sheet-summary-row">
            <span className="sheet-summary-title">{mobileSummaryText}</span>
            <span className="sheet-summary-chevron">{mobileSheetOpen ? '▼ Hide' : '▲ Expand'}</span>
          </div>
        </button>
      </div>

      {/* Three Clean Navigation Tabs */}
      <div className="inspector-tabs" role="tablist" aria-label="Inspector Modes">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'details'}
          className={`inspector-tab ${activeTab === 'details' ? 'is-active' : ''}`}
          onClick={() => handleSelectTab('details')}
        >
          Inspector
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sail'}
          className={`inspector-tab ${activeTab === 'sail' ? 'is-active' : ''}`}
          onClick={() => handleSelectTab('sail')}
        >
          Sail & 1d6
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'route'}
          className={`inspector-tab ${activeTab === 'route' ? 'is-active' : ''}`}
          onClick={() => handleSelectTab('route')}
        >
          Route Planner
        </button>
      </div>

      <div className="inspector-body">
        {/* TAB 1: SELECTED NODE DETAILS */}
        {activeTab === 'details' && (
          <section className="inspector-section" aria-label="Selected Node Details">
            {selectedNode ? (
              <div className="node-card">
                <div className="node-card__top">
                  <span className={`kind-pill kind-pill--${selectedNode.kind}`}>
                    {getKindBadgeText(selectedNode.kind)}
                  </span>
                  {selectedNode.region && (
                    <span className="region-pill">{selectedNode.region}</span>
                  )}
                </div>

                <h2 className="node-card__title">
                  {selectedNode.flag && (
                    <span className="node-card__flag" aria-hidden="true">
                      {selectedNode.flag}
                    </span>
                  )}
                  <span>{getNodeDisplayName(selectedNode, useClassicNames)}</span>
                </h2>

                {selectedNode.country && (
                  <p className="node-card__country">{selectedNode.country}</p>
                )}

                {selectedNode.classicName && selectedNode.name && (
                  <p className="node-card__historical-note">
                    {useClassicNames
                      ? `Modern Name: ${selectedNode.name}`
                      : `1990 Board Name: ${selectedNode.classicName}`}
                  </p>
                )}

                {/* Tariff Tier Badge */}
                {selectedNode.tariff !== undefined && (
                  <div className={`tariff-banner tariff-banner--${selectedNode.tariff}`}>
                    <div>
                      <span className="tariff-banner__tier">
                        {getTariffTierLabel(selectedNode.tariff, selectedNode.kind)}
                      </span>
                      <strong className="tariff-banner__amount">
                        {formatCU(selectedNode.tariff)}
                      </strong>
                    </div>
                  </div>
                )}

                {/* Surprise Event Card (#1 - #20) */}
                {selectedSurprise && (
                  <div className="surprise-card" data-testid="surprise-event-card">
                    <div className="surprise-card__header">
                      <span className="surprise-number-circle">#{selectedSurprise.number}</span>
                      <h3 className="surprise-card__title">{selectedSurprise.title}</h3>
                    </div>
                    <p className="surprise-card__desc">{selectedSurprise.description}</p>

                    <div className="surprise-metrics">
                      <span
                        className={`metric-chip ${selectedSurprise.skipTurns > 0 ? 'metric-chip--warn' : 'metric-chip--ok'}`}
                      >
                        {selectedSurprise.skipTurns > 0
                          ? `Skip ${selectedSurprise.skipTurns} ${selectedSurprise.skipTurns === 1 ? 'Turn' : 'Turns'}`
                          : 'No Turn Delay'}
                      </span>

                      {selectedSurprise.cashDelta !== 0 && (
                        <span
                          className={`metric-chip ${selectedSurprise.cashDelta > 0 ? 'metric-chip--reward' : 'metric-chip--fine'}`}
                        >
                          {selectedSurprise.cashDelta > 0
                            ? `+${formatCU(selectedSurprise.cashDelta)} Reward`
                            : `−${formatCU(selectedSurprise.cashDelta)} Penalty`}
                        </span>
                      )}

                      {selectedSurprise.sinksShip && (
                        <span className="metric-chip metric-chip--danger">
                          Sinks Vessel & Cargo
                        </span>
                      )}
                    </div>

                    {surpriseDiversionInfo && (
                      <div className="diversion-callout">
                        <div>
                          <span className="diversion-callout__label">
                            {surpriseDiversionInfo.label}
                          </span>
                          <strong>
                            {surpriseDiversionInfo.node.flag
                              ? `${surpriseDiversionInfo.node.flag} `
                              : ''}
                            {getNodeDisplayName(surpriseDiversionInfo.node, useClassicNames)}
                            {surpriseDiversionInfo.steps !== null
                              ? ` (${surpriseDiversionInfo.steps} pips away)`
                              : ''}
                          </strong>
                        </div>
                        <button
                          type="button"
                          className="nautical-btn nautical-btn--small"
                          onClick={() => onSelectNode(surpriseDiversionInfo.node.id, true)}
                        >
                          Inspect
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="node-card__actions">
                  <button
                    type="button"
                    className="nautical-btn nautical-btn--primary"
                    disabled={shipNode?.id === selectedNode.id}
                    onClick={() => onMoveShipToNode(selectedNode.id)}
                  >
                    {shipNode?.id === selectedNode.id ? 'Ship Docked Here' : 'Move Ship Here'}
                  </button>

                  {shipNode && shipNode.id !== selectedNode.id && (
                    <button
                      type="button"
                      className="nautical-btn"
                      onClick={() => onPlotRouteFromShip(selectedNode.id)}
                    >
                      Plot Route from Ship
                    </button>
                  )}

                  <button
                    type="button"
                    className="nautical-btn nautical-btn--ghost"
                    onClick={() => onCenterOnNode(selectedNode.id)}
                  >
                    Center on Chart
                  </button>
                </div>
              </div>
            ) : (
              <div className="empty-state-card">
                <p>
                  Tap any commercial port, canal lock, yellow Surprise circle, or sea lane circle on
                  the chart to inspect tariffs and maritime rules.
                </p>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: SAIL & 1D6 REACH EXPLORER */}
        {activeTab === 'sail' && (
          <section className="inspector-section" aria-label="Sail and 1d6 Reach Explorer">
            <div className="ship-status-card">
              <div className="ship-status-card__info">
                <span className="ship-status-card__eyebrow">Test Vessel · MV Mercury</span>
                <strong className="ship-status-card__location">
                  {shipNode ? (
                    <>
                      {shipNode.flag ? `${shipNode.flag} ` : '🚢 '}
                      {getNodeDisplayName(shipNode, useClassicNames)}
                    </>
                  ) : (
                    'At Sea'
                  )}
                </strong>
              </div>
              {shipNode && (
                <button
                  type="button"
                  className="nautical-btn nautical-btn--small"
                  onClick={() => onCenterOnNode(shipNode.id)}
                >
                  Locate
                </button>
              )}
            </div>

            {sailStatusMessage && (
              <div className="sail-log-banner" role="status">
                {sailStatusMessage}
              </div>
            )}

            <div className="dice-panel">
              <div className="dice-panel__header">
                <span>Select or Roll Movement Pips (1d6)</span>
                {activePipRoll !== null && (
                  <button
                    type="button"
                    className="link-clear-btn"
                    onClick={onClearReach}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="pip-buttons-grid" role="group" aria-label="Choose 1 to 6 movement pips">
                {DIE_PIPS.map((pip) => (
                  <button
                    key={pip}
                    type="button"
                    className={`pip-btn ${activePipRoll === pip ? 'is-active' : ''}`}
                    aria-pressed={activePipRoll === pip}
                    onClick={() => onSelectPipCount(pip)}
                  >
                    {pip}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="nautical-btn nautical-btn--primary roll-1d6-btn"
                onClick={onRoll1d6}
              >
                🎲 Roll 1d6
              </button>
            </div>

            {activePipRoll !== null ? (
              <div className="reach-results" data-testid="reach-results">
                <div className="reach-summary-bar">
                  <strong>
                    Roll {activePipRoll}: {reachableList.length} reachable destinations
                  </strong>
                  <span>
                    {dockableReachable.length} dockable{' '}
                    {dockableReachable.length === 1 ? 'port' : 'ports'} · {seaReachable.length} sea{' '}
                    {seaReachable.length === 1 ? 'node' : 'nodes'}
                  </span>
                </div>

                <p className="reach-rule-hint">
                  Tap any glowing ring on the chart (or a destination below) to sail your vessel
                  there. Ports dock immediately even with leftover pips.
                </p>

                {dockableReachable.length > 0 && (
                  <div className="reach-group">
                    <h3 className="reach-group__title">
                      Dockable Ports ({dockableReachable.length})
                    </h3>
                    <ul className="reach-list">
                      {dockableReachable.map((item) => {
                        const node = nodesById.get(item.nodeId);
                        if (!node) return null;
                        return (
                          <li key={item.nodeId}>
                            <button
                              type="button"
                              className="reach-item-btn reach-item-btn--port"
                              onClick={() => onMoveShipToNode(item.nodeId, activePipRoll)}
                            >
                              <span>
                                {node.flag ? `${node.flag} ` : ''}
                                {getNodeDisplayName(node, useClassicNames)}
                              </span>
                              <span className="reach-item-meta">
                                {item.distance} {item.distance === 1 ? 'pip' : 'pips'}
                                {node.tariff ? ` · ${formatCU(node.tariff)}` : ''}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {specialSeaReachable.length > 0 && (
                  <div className="reach-group">
                    <h3 className="reach-group__title">
                      Canals & Surprises at Exact {activePipRoll} Pips
                    </h3>
                    <ul className="reach-list">
                      {specialSeaReachable.map((item) => {
                        const node = nodesById.get(item.nodeId);
                        if (!node) return null;
                        const surprise =
                          node.kind === 'surprise' && node.surpriseNumber
                            ? surprisesByNumber.get(node.surpriseNumber)
                            : null;
                        return (
                          <li key={item.nodeId}>
                            <button
                              type="button"
                              className="reach-item-btn reach-item-btn--special"
                              onClick={() => onMoveShipToNode(item.nodeId, activePipRoll)}
                            >
                              <span>
                                {node.kind === 'canal' ? '🔶 ' : '⚠️ '}
                                {getNodeDisplayName(node, useClassicNames)}
                                {surprise ? ` — ${surprise.title}` : ''}
                              </span>
                              <span className="reach-item-meta">{item.distance} pips</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <p className="reach-idle-hint">
                Roll <strong>1d6</strong> or pick a pip number above to highlight every reachable
                sea circle and dockable port on the chart.
              </p>
            )}
          </section>
        )}

        {/* TAB 3: ROUTE & CANAL PLANNER */}
        {activeTab === 'route' && (
          <section className="inspector-section" aria-label="Route and Canal Planner">
            <div className="route-form">
              <div className="route-field">
                <div className="route-field__label-row">
                  <label htmlFor="route-origin-select">Origin</label>
                  {shipNode && routeOriginId !== shipNode.id && (
                    <button
                      type="button"
                      className="link-clear-btn"
                      onClick={() => onChangeRouteOrigin(shipNode.id)}
                    >
                      Use Ship Location
                    </button>
                  )}
                </div>
                <select
                  id="route-origin-select"
                  aria-label="Route Origin"
                  className="nautical-select"
                  value={routeOriginId}
                  onChange={(e) => onChangeRouteOrigin(e.target.value)}
                >
                  {shipNode && !sortedNavigable.some((n) => n.id === shipNode.id) && (
                    <option value={shipNode.id}>
                      🚢 Current Sea Position ({getNodeDisplayName(shipNode, useClassicNames)})
                    </option>
                  )}
                  {sortedNavigable.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.flag ? `${n.flag} ` : ''}
                      {getNodeDisplayName(n, useClassicNames)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="route-swap-row">
                <button
                  type="button"
                  className="nautical-btn nautical-btn--small"
                  onClick={onSwapRouteEndpoints}
                  title="Swap Origin and Destination"
                >
                  ⇅ Swap Ports
                </button>
              </div>

              <div className="route-field">
                <label htmlFor="route-dest-select">Destination</label>
                <select
                  id="route-dest-select"
                  aria-label="Route Destination"
                  className="nautical-select"
                  value={routeDestinationId}
                  onChange={(e) => onChangeRouteDestination(e.target.value)}
                >
                  {sortedNavigable.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.flag ? `${n.flag} ` : ''}
                      {getNodeDisplayName(n, useClassicNames)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="route-checkboxes">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(routeOptions.avoidCanals)}
                    onChange={(e) =>
                      onChangeRouteOptions({
                        ...routeOptions,
                        avoidCanals: e.target.checked,
                      })
                    }
                  />
                  <span>Avoid Canals (3,000 C.U.)</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(routeOptions.avoidSurprises)}
                    onChange={(e) =>
                      onChangeRouteOptions({
                        ...routeOptions,
                        avoidSurprises: e.target.checked,
                      })
                    }
                  />
                  <span>Avoid Surprises (#1–#20)</span>
                </label>
              </div>
            </div>

            {plannedRoute ? (
              <div className="route-summary-card" data-testid="route-summary-card">
                <div className="route-stats-grid">
                  <div className="route-stat-box">
                    <span className="route-stat-box__label">Distance</span>
                    <strong className="route-stat-box__value">
                      {plannedRoute.steps} {plannedRoute.steps === 1 ? 'pip' : 'pips'}
                    </strong>
                  </div>
                  <div className="route-stat-box">
                    <span className="route-stat-box__label">Est. Voyage</span>
                    <strong className="route-stat-box__value">
                      ~{plannedRoute.steps === 0 ? '0' : Math.max(1, Math.round((plannedRoute.steps / 3.5) * 10) / 10)}{' '}
                      turns
                    </strong>
                  </div>
                  <div className="route-stat-box">
                    <span className="route-stat-box__label">Canal Tolls</span>
                    <strong className="route-stat-box__value">
                      {formatCU(plannedRoute.estimatedCanalTolls)}
                    </strong>
                  </div>
                </div>

                <div className="route-detail-row">
                  <span className="route-detail-row__label">Canals Crossed:</span>
                  <span className="route-detail-row__val">
                    {plannedRoute.canalsCrossed.length > 0
                      ? plannedRoute.canalsCrossed
                          .map((cid) => {
                            const cn = nodesById.get(cid);
                            return cn ? getNodeDisplayName(cn, useClassicNames) : cid;
                          })
                          .join(', ')
                      : 'None (Open-ocean passage)'}
                  </span>
                </div>

                {(() => {
                  const destNode = nodesById.get(routeDestinationId);
                  if (!destNode?.tariff || destNode.kind !== 'port') return null;
                  return (
                    <div className="route-detail-row">
                      <span className="route-detail-row__label">Arrival Port Dues:</span>
                      <span className="route-detail-row__val">{formatCU(destNode.tariff)}</span>
                    </div>
                  );
                })()}

                <div className="route-surprises-block">
                  <span className="route-detail-row__label">Surprises Along Route:</span>
                  {plannedRoute.surprisesAlongPath.length > 0 ? (
                    <div className="route-surprise-chips">
                      {plannedRoute.surprisesAlongPath.map((num) => {
                        const ev = surprisesByNumber.get(num);
                        const matchingNode = graph.nodes.find(
                          (n) => n.kind === 'surprise' && n.surpriseNumber === num,
                        );
                        return (
                          <button
                            key={num}
                            type="button"
                            className="surprise-route-chip"
                            title={ev ? `${ev.title}: ${ev.description}` : `Surprise #${num}`}
                            onClick={() => {
                              if (matchingNode) {
                                onSelectNode(matchingNode.id, true);
                              }
                            }}
                          >
                            #{num} {ev ? ev.title : ''}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="route-clear-badge">Clear of Surprise hazards</span>
                  )}
                </div>

                <div className="route-card-actions">
                  <button
                    type="button"
                    className="nautical-btn nautical-btn--ghost nautical-btn--small"
                    onClick={onClearPlannedRoute}
                  >
                    Hide Route Overlay
                  </button>
                </div>
              </div>
            ) : (
              <div className="route-blocked-card" role="alert">
                No valid sea route exists under the current avoidance constraints. Try allowing
                canals or Surprise spaces.
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
};
