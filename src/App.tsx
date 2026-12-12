import { useEffect, useRef, useState } from 'react';
import { NODES_BY_ID } from './data/shippingGraph';
import {
  TabletopController,
  type TabletopSnapshot,
} from './scene/TabletopController';

export interface AppProps {
  rng?: () => number;
  initialShipNodeId?: string;
  onControllerReady?: (controller: TabletopController) => void;
}

function formatNodeDisplayName(nodeId: string | null, useClassicNames: boolean): string {
  if (!nodeId) return 'Open Sea';
  const node = NODES_BY_ID.get(nodeId);
  if (!node) return nodeId;
  if (useClassicNames && node.classicName) return node.classicName;
  return node.name ?? (node.surpriseNumber ? `Surprise #${node.surpriseNumber}` : node.id);
}

export default function App({
  rng,
  initialShipNodeId,
  onControllerReady,
}: AppProps = {}) {
  const stageRef = useRef<HTMLElement | null>(null);
  const [snapshot, setSnapshot] = useState<TabletopSnapshot | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const controller = new TabletopController(el, {
      rng,
      initialShipNodeId,
      onStateChange: (next) => setSnapshot(next),
    });
    setSnapshot(controller.getSnapshot());
    onControllerReady?.(controller);

    return () => {
      controller.dispose();
    };
  }, [rng, initialShipNodeId, onControllerReady]);

  const shipLocationLabel = snapshot
    ? formatNodeDisplayName(snapshot.shipNodeId, snapshot.useClassicNames)
    : 'Odessa';

  const dieStatusLabel = !snapshot
    ? 'Die at rest'
    : !snapshot.die.settled
      ? '3D die tumbling across tabletop'
      : snapshot.reachableNodes.length > 0
        ? `Rolled ${snapshot.die.value} pips — ${snapshot.reachableNodes.length} reachable destinations illuminated on paper map`
        : `Die resting on ${snapshot.die.value ?? 6}`;

  return (
    <main
      ref={stageRef}
      className="tabletop-stage"
      data-testid="tabletop-stage"
      aria-label="Mercury: Shipping Lines of the World — 3D Tabletop"
    >
      <div className="sr-only" role="status" aria-live="polite" data-testid="tabletop-a11y-status">
        {`Vessel at ${shipLocationLabel}. ${dieStatusLabel}. Map edition: ${
          snapshot?.useClassicNames ? '1990 Classic' : 'Modern'
        }.`}
      </div>
    </main>
  );
}
