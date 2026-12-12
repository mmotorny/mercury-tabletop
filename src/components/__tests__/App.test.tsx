import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../../App';
import { wrapTranslateX } from '../../hooks/useMapViewport';
import { MAP_WIDTH } from '../../types/map';

describe('Mercury Nautical Chart App UI', () => {
  it('renders the title, 3-tile Pacific-wrapping SVG nautical chart, commercial ports, and map controls', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { name: /Mercury: Shipping Lines of the World/i }),
    ).toBeInTheDocument();

    const svg = screen.getByTestId('nautical-chart-svg');
    expect(svg).toBeInTheDocument();

    // Renders 3 horizontal world tiles [-1, 0, +1] for seamless Pacific wraparound
    const tiles = svg.querySelectorAll('.chart-world-tile');
    expect(tiles).toHaveLength(3);

    // Renders commercial ports and canals on the primary accessible tile
    expect(screen.getByRole('button', { name: 'London Commercial Port' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'St. Petersburg Commercial Port' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mumbai Commercial Port' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suez Canal Canal' })).toBeInTheDocument();

    // Renders ship token and floating viewport controls
    expect(screen.getByTestId('ship-token')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom In' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom Out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset View' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Locate Ship' })).toBeInTheDocument();
  });

  it('toggles between Modern Names and 1990 Classic Names (St. Petersburg <-> Leningrad, Mumbai <-> Bombay)', () => {
    render(<App />);

    // Initially shows modern names
    expect(
      screen.getByRole('button', { name: 'St. Petersburg Commercial Port' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mumbai Commercial Port' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Ho Chi Minh City Commercial Port' }),
    ).toBeInTheDocument();

    const toggleBtn = screen.getByRole('button', { name: /Modern Names/i });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

    // Toggle to 1990 Classic board names
    fireEvent.click(toggleBtn);

    expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
    expect(toggleBtn).toHaveTextContent(/1990 Classic Names/i);

    expect(screen.getByRole('button', { name: 'Leningrad Commercial Port' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bombay Commercial Port' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saigon Commercial Port' })).toBeInTheDocument();

    // Toggling back restores modern names
    fireEvent.click(toggleBtn);
    expect(
      screen.getByRole('button', { name: 'St. Petersburg Commercial Port' }),
    ).toBeInTheDocument();
  });

  it('displays reachable nodes when selecting or rolling a 1d6 pip count and moves the ship token', () => {
    render(<App />);

    // Switch to Sail & 1d6 tab
    fireEvent.click(screen.getByRole('tab', { name: /Sail & 1d6/i }));

    // Select 4 movement pips
    const pip4Btn = screen.getByRole('button', { name: '4' });
    fireEvent.click(pip4Btn);
    expect(pip4Btn).toHaveAttribute('aria-pressed', 'true');

    const reachResults = screen.getByTestId('reach-results');
    expect(reachResults).toHaveTextContent(/Roll 4:/i);

    // Clicking a dockable reachable port (e.g. Rotterdam from London) moves the ship there
    const dockButtons = within(reachResults).getAllByRole('button');
    expect(dockButtons.length).toBeGreaterThan(0);
    fireEvent.click(dockButtons[0]);

    // Roll 1d6 button also populates reachable destinations
    fireEvent.click(screen.getByRole('button', { name: /Roll 1d6/i }));
    expect(screen.getByTestId('reach-results')).toBeInTheDocument();
  });

  it('computes routes and responds to Avoid Canals in the Route & Canal Planner', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: /Route Planner/i }));

    const originSelect = screen.getByLabelText('Route Origin') as HTMLSelectElement;
    const destSelect = screen.getByLabelText('Route Destination') as HTMLSelectElement;

    fireEvent.change(originSelect, { target: { value: 'london' } });
    fireEvent.change(destSelect, { target: { value: 'mumbai' } });

    const summaryCard = screen.getByTestId('route-summary-card');
    expect(summaryCard).toHaveTextContent(/pips/i);
    expect(summaryCard).toHaveTextContent(/Suez Canal/i);
    expect(summaryCard).toHaveTextContent(/3,000 C.U./i);

    const initialText = summaryCard.textContent ?? '';
    const initialStepsMatch = initialText.match(/(\d+)\s+pips/);
    const initialSteps = initialStepsMatch ? Number(initialStepsMatch[1]) : 0;
    expect(initialSteps).toBeGreaterThan(0);

    // Enable Avoid Canals (3,000 C.U.)
    const avoidCanalsCheckbox = screen.getByRole('checkbox', {
      name: /Avoid Canals/i,
    });
    fireEvent.click(avoidCanalsCheckbox);

    const reroutedCard = screen.getByTestId('route-summary-card');
    expect(reroutedCard).toHaveTextContent(/None \(Open-ocean passage\)/i);
    expect(reroutedCard).toHaveTextContent(/Canal Tolls\s*0 C\.U\./i);

    const reroutedStepsMatch = (reroutedCard.textContent ?? '').match(/(\d+)\s+pips/);
    const reroutedSteps = reroutedStepsMatch ? Number(reroutedStepsMatch[1]) : 0;
    expect(reroutedSteps).toBeGreaterThan(initialSteps);
  });

  it('inspects Surprise nodes with event cards and normalizes Pacific horizontal wraparound', () => {
    render(<App />);

    // Click Surprise #1 node on the primary chart tile
    const surpriseButtons = screen.getAllByRole('button', { name: /Surprise 1\b/i });
    fireEvent.click(surpriseButtons[0]);

    const surpriseCard = screen.getByTestId('surprise-event-card');
    expect(surpriseCard).toHaveTextContent(/#1/);
    expect(surpriseCard).toHaveTextContent(/Storm damage/i);
    expect(surpriseCard).toHaveTextContent(/Nearest Commercial Port/i);

    // Verify East-West Pacific wraparound modulo invariance
    const scale = 1.2;
    const containerWidth = 1000;
    const tilePx = MAP_WIDTH * scale;
    const baseTx = wrapTranslateX(-350, scale, containerWidth);
    const shiftedEast = wrapTranslateX(-350 + tilePx * 3, scale, containerWidth);
    const shiftedWest = wrapTranslateX(-350 - tilePx * 2, scale, containerWidth);
    expect(shiftedEast).toBeCloseTo(baseTx, 5);
    expect(shiftedWest).toBeCloseTo(baseTx, 5);
  });
});
