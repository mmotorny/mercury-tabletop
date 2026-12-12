import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../../App';
import { isDieFlatOnFace } from '../../dice/dicePhysics';
import type { TabletopController } from '../../scene/TabletopController';

function createSeededRng(seed = 1990): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Mercury 3D Physical Tabletop App', () => {
  it('mounts a pure full-bleed 3D tabletop stage with zero 2D toolbars, dropdowns, sidebars, or route planners', () => {
    render(<App initialShipNodeId="odessa" />);

    const stage = screen.getByTestId('tabletop-stage');
    expect(stage).toBeInTheDocument();

    // Ensure no 2D SaaS/tool chrome or non-original helper tools exist
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/Route Planner/i)).toBeNull();
    expect(screen.queryByText(/Avoid Canals/i)).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('tumbles the physical 3D die, reads the settled top face, illuminates reachable paper circles, and hops the 3D ship along the sea lane', () => {
    let controller: TabletopController | null = null;
    render(
      <App
        initialShipNodeId="odessa"
        rng={createSeededRng(42)}
        onControllerReady={(ctrl) => {
          controller = ctrl;
        }}
      />,
    );

    expect(controller).not.toBeNull();
    const ctrl = controller!;

    expect(ctrl.getSnapshot().shipNodeId).toBe('odessa');
    expect(ctrl.getSnapshot().reachableNodes).toHaveLength(0);

    // Throw the physical 3D die onto the board
    act(() => {
      ctrl.rollDie();
    });
    expect(ctrl.getSnapshot().die.settled).toBe(false);

    // Step 3D rigid-body physics until the die bounces and settles flat on a face
    act(() => {
      for (let i = 0; i < 180 && !ctrl.getSnapshot().die.settled; i++) {
        ctrl.advanceSimulation(1 / 60);
      }
    });

    const settledSnap = ctrl.getSnapshot();
    expect(settledSnap.die.settled).toBe(true);
    expect(settledSnap.die.bounces).toBeGreaterThanOrEqual(1);
    expect(isDieFlatOnFace(settledSnap.die.quaternion)).toBe(true);
    expect(settledSnap.die.value).toBeGreaterThanOrEqual(1);
    expect(settledSnap.die.value).toBeLessThanOrEqual(6);
    expect(settledSnap.reachableNodes.length).toBeGreaterThan(0);

    // Pick one of the illuminated reachable circles on the paper map and sail the 3D miniature there
    const targetReach = settledSnap.reachableNodes[0];
    let launched = false;
    act(() => {
      launched = ctrl.selectReachableDestination(targetReach.nodeId);
    });
    expect(launched).toBe(true);
    expect(ctrl.getSnapshot().isShipMoving).toBe(true);

    // Step hop-by-hop ship voyage animation to completion
    act(() => {
      for (let i = 0; i < 180 && ctrl.getSnapshot().isShipMoving; i++) {
        ctrl.advanceSimulation(1 / 60);
      }
    });

    const arrivedSnap = ctrl.getSnapshot();
    expect(arrivedSnap.isShipMoving).toBe(false);
    expect(arrivedSnap.shipNodeId).toBe(targetReach.nodeId);
    expect(arrivedSnap.selectedNodeId).toBe(targetReach.nodeId);
  });

  it('toggles the printed paper map between Modern and 1990 Classic port names via the physical tabletop stamp', () => {
    let controller: TabletopController | null = null;
    render(
      <App
        initialShipNodeId="st_petersburg"
        onControllerReady={(ctrl) => {
          controller = ctrl;
        }}
      />,
    );

    const status = screen.getByTestId('tabletop-a11y-status');
    expect(status).toHaveTextContent(/St\. Petersburg/);
    expect(status).toHaveTextContent(/Modern/);

    act(() => {
      controller!.toggleClassicNames();
    });

    expect(status).toHaveTextContent(/Leningrad/);
    expect(status).toHaveTextContent(/1990 Classic/);
  });
});
