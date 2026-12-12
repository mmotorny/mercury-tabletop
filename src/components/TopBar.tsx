import React, { useMemo, useState } from 'react';
import type { MaritimeNode } from '../types/map';
import { getNodeDisplayName } from './MaritimeMap';

export interface TopBarProps {
  navigableNodes: ReadonlyArray<MaritimeNode>;
  selectedNodeId: string | null;
  useClassicNames: boolean;
  onToggleClassicNames: () => void;
  onJumpToNode: (nodeId: string) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  navigableNodes,
  selectedNodeId,
  useClassicNames,
  onToggleClassicNames,
  onJumpToNode,
}) => {
  const [legendOpen, setLegendOpen] = useState(false);

  const groupedOptions = useMemo(() => {
    const ports = navigableNodes
      .filter((n) => n.kind === 'port')
      .sort((a, b) =>
        getNodeDisplayName(a, useClassicNames).localeCompare(
          getNodeDisplayName(b, useClassicNames),
        ),
      );
    const canals = navigableNodes
      .filter((n) => n.kind === 'canal')
      .sort((a, b) =>
        getNodeDisplayName(a, useClassicNames).localeCompare(
          getNodeDisplayName(b, useClassicNames),
        ),
      );
    const auxiliary = navigableNodes
      .filter((n) => n.kind === 'auxiliary_port')
      .sort((a, b) =>
        getNodeDisplayName(a, useClassicNames).localeCompare(
          getNodeDisplayName(b, useClassicNames),
        ),
      );
    return { ports, canals, auxiliary };
  }, [navigableNodes, useClassicNames]);

  const currentSelectValue = useMemo(() => {
    if (!selectedNodeId) return '';
    return navigableNodes.some((n) => n.id === selectedNodeId) ? selectedNodeId : '';
  }, [navigableNodes, selectedNodeId]);

  return (
    <header className="top-bar">
      <div className="top-bar__brand">
        <span className="top-bar__emblem" aria-hidden="true">
          ⚓
        </span>
        <div className="top-bar__titles">
          <h1 className="top-bar__title">Mercury: Shipping Lines of the World</h1>
          <span className="top-bar__subtitle">
            World Maritime Strategy Chart · 30 Ports · 2 Canals
          </span>
        </div>
      </div>

      <div className="top-bar__controls">
        <div className="top-bar__jump">
          <label htmlFor="port-jump-select" className="sr-only">
            Jump to Port or Canal
          </label>
          <select
            id="port-jump-select"
            aria-label="Jump to Port or Canal"
            className="nautical-select top-bar__select"
            value={currentSelectValue}
            onChange={(e) => {
              if (e.target.value) {
                onJumpToNode(e.target.value);
              }
            }}
          >
            <option value="">Jump to port or canal…</option>
            <optgroup label="Commercial Ports (30)">
              {groupedOptions.ports.map((port) => (
                <option key={port.id} value={port.id}>
                  {port.flag ? `${port.flag} ` : ''}
                  {getNodeDisplayName(port, useClassicNames)}
                  {port.tariff ? ` (${port.tariff.toLocaleString('en-US')} C.U.)` : ''}
                </option>
              ))}
            </optgroup>
            <optgroup label="Interoceanic Canals (2)">
              {groupedOptions.canals.map((canal) => (
                <option key={canal.id} value={canal.id}>
                  {getNodeDisplayName(canal, useClassicNames)} (3,000 C.U.)
                </option>
              ))}
            </optgroup>
            <optgroup label="Auxiliary Diversion Ports">
              {groupedOptions.auxiliary.map((aux) => (
                <option key={aux.id} value={aux.id}>
                  {aux.flag ? `${aux.flag} ` : ''}
                  {getNodeDisplayName(aux, useClassicNames)}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <button
          type="button"
          className={`nautical-btn top-bar__names-toggle ${useClassicNames ? 'is-active' : ''}`}
          aria-pressed={useClassicNames}
          onClick={onToggleClassicNames}
          title="Switch between Modern port names and 1990 Classic Soviet board names"
        >
          <span className="top-bar__toggle-dot" aria-hidden="true" />
          <span>{useClassicNames ? '1990 Classic Names' : 'Modern Names'}</span>
        </button>

        <div className="top-bar__legend-wrap">
          <button
            type="button"
            className={`nautical-btn nautical-btn--ghost ${legendOpen ? 'is-active' : ''}`}
            aria-expanded={legendOpen}
            aria-controls="chart-legend-popover"
            onClick={() => setLegendOpen((prev) => !prev)}
          >
            Legend
          </button>

          {legendOpen && (
            <div
              id="chart-legend-popover"
              role="dialog"
              aria-label="Nautical Chart Legend"
              className="legend-popover"
            >
              <div className="legend-popover__header">
                <strong>Chart Symbols & Rules</strong>
                <button
                  type="button"
                  className="legend-popover__close"
                  aria-label="Close Legend"
                  onClick={() => setLegendOpen(false)}
                >
                  ✕
                </button>
              </div>
              <ul className="legend-list">
                <li>
                  <span className="legend-swatch legend-swatch--port" aria-hidden="true" />
                  <div>
                    <strong>Commercial Port (30)</strong>
                    <p>Double red ring · Docking ends turn early · 1,000–3,000 C.U. port dues</p>
                  </div>
                </li>
                <li>
                  <span className="legend-swatch legend-swatch--canal" aria-hidden="true" />
                  <div>
                    <strong>Interoceanic Canal (2)</strong>
                    <p>Panama & Suez · 3,000 C.U. transit toll</p>
                  </div>
                </li>
                <li>
                  <span className="legend-swatch legend-swatch--surprise" aria-hidden="true">
                    7
                  </span>
                  <div>
                    <strong>Surprise Space (#1–#20)</strong>
                    <p>Triggers maritime event if your ship ends movement on the yellow circle</p>
                  </div>
                </li>
                <li>
                  <span className="legend-swatch legend-swatch--aux" aria-hidden="true" />
                  <div>
                    <strong>Auxiliary Harbor</strong>
                    <p>Brisbane & Santa Cruz medical/drydock diversion ports</p>
                  </div>
                </li>
                <li>
                  <span className="legend-swatch legend-swatch--waypoint" aria-hidden="true" />
                  <div>
                    <strong>Shipping Lane Track</strong>
                    <p>Move circle-by-circle by 1d6 roll · Wraps seamlessly across the Pacific</p>
                  </div>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
