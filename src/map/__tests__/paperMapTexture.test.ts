import { describe, expect, it } from 'vitest';
import { COMMERCIAL_PORTS } from '../../data/shippingGraph';
import {
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
} from '../../types/tabletop3d';
import {
  createPaperBoardGeometry,
  generatePaperBoardTextures,
} from '../paperMapTexture';

describe('paperMapTexture', () => {
  it('createPaperBoardGeometry matches exact PAPER_WORLD_WIDTH × PAPER_WORLD_DEPTH bounds with realistic 3D fold-crease Y relief', () => {
    const geom = createPaperBoardGeometry();
    geom.computeBoundingBox();
    const bbox = geom.boundingBox;

    expect(bbox).not.toBeNull();
    if (!bbox) return;

    const spanX = bbox.max.x - bbox.min.x;
    const spanZ = bbox.max.z - bbox.min.z;
    const spanY = bbox.max.y - bbox.min.y;

    expect(bbox.min.x).toBeCloseTo(-PAPER_WORLD_WIDTH / 2, 5);
    expect(bbox.max.x).toBeCloseTo(PAPER_WORLD_WIDTH / 2, 5);
    expect(spanX).toBeCloseTo(PAPER_WORLD_WIDTH, 5);

    expect(bbox.min.z).toBeCloseTo(-PAPER_WORLD_DEPTH / 2, 5);
    expect(bbox.max.z).toBeCloseTo(PAPER_WORLD_DEPTH / 2, 5);
    expect(spanZ).toBeCloseTo(PAPER_WORLD_DEPTH, 5);

    expect(spanY).toBeGreaterThan(0.01);
    expect(spanY).toBeLessThan(0.1);
  });

  it('aligns PlaneGeometry UVs so North (worldZ = -8.6) maps to v = 1 (canvas top) and South (worldZ = +8.6) maps to v = 0 (canvas bottom)', () => {
    const geom = createPaperBoardGeometry(8, 4);
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;

    for (let i = 0; i < pos.count; i++) {
      const worldX = pos.getX(i);
      const worldZ = pos.getZ(i);
      const u = uv.getX(i);
      const v = uv.getY(i);

      const expectedU = (worldX + PAPER_WORLD_WIDTH / 2) / PAPER_WORLD_WIDTH;
      const expectedV = 1 - (worldZ + PAPER_WORLD_DEPTH / 2) / PAPER_WORLD_DEPTH;

      expect(u).toBeCloseTo(expectedU, 5);
      expect(v).toBeCloseTo(expectedV, 5);
    }
  });

  it('generatePaperBoardTextures returns proportional colorCanvas and bumpCanvas without throwing in jsdom', () => {
    const { colorCanvas, bumpCanvas } = generatePaperBoardTextures({
      width: 512,
      useClassicNames: true,
    });

    const expectedHeight = Math.round(512 * (PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH));

    expect(colorCanvas).toBeInstanceOf(HTMLCanvasElement);
    expect(bumpCanvas).toBeInstanceOf(HTMLCanvasElement);
    expect(colorCanvas.width).toBe(512);
    expect(colorCanvas.height).toBe(expectedHeight);
    expect(bumpCanvas.width).toBe(512);
    expect(bumpCanvas.height).toBe(expectedHeight);
  });

  it('prints banner, 4 ship hold mats, 30 ports, canals, auxiliary ports, 20 surprises, and Pacific wraparound markers', () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const drawnTexts: string[] = [];

    const gradientStub = {
      addColorStop: () => {},
    };

    const makeCtxStub = () =>
      ({
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        arc: () => {},
        rect: () => {},
        clip: () => {},
        fill: () => {},
        stroke: () => {},
        fillRect: () => {},
        strokeRect: () => {},
        clearRect: () => {},
        fillText: (text: string) => {
          drawnTexts.push(text);
        },
        strokeText: () => {},
        measureText: (text: string) => ({ width: text.length * 8 }),
        setLineDash: () => {},
        translate: () => {},
        createLinearGradient: () => gradientStub,
        createRadialGradient: () => gradientStub,
        createPattern: () => ({}),
      }) as unknown as CanvasRenderingContext2D;

    HTMLCanvasElement.prototype.getContext = ((contextId: string) =>
      contextId === '2d' ? makeCtxStub() : null) as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const classic = generatePaperBoardTextures({ width: 512, useClassicNames: true });
      expect(classic.colorCanvas.width).toBe(512);
      expect(COMMERCIAL_PORTS).toHaveLength(30);

      // Masthead & 4 ship mats
      expect(drawnTexts).toContain('MERCURY  •  ON THE SHIPPING LINES OF THE WORLD');
      expect(drawnTexts.filter((t) => t === 'HOLD I')).toHaveLength(4);
      expect(drawnTexts.filter((t) => t === 'HOLD II')).toHaveLength(4);
      expect(drawnTexts.filter((t) => t === 'CLASS')).toHaveLength(4);

      // Canals, auxiliary ports, hazards, and Pacific wraparound labels
      expect(drawnTexts).toContain('PANAMA');
      expect(drawnTexts).toContain('SUEZ');
      expect(drawnTexts).toContain('Brisbane');
      expect(drawnTexts).toContain('Santa Cruz');
      expect(drawnTexts).toContain('BERMUDA TRIANGLE');
      expect(drawnTexts).toContain('PACIFIC ►');
      expect(drawnTexts).toContain('◄ PACIFIC');

      // Classic ~1990 port names & tariff stamps
      expect(drawnTexts).toContain('Leningrad');
      expect(drawnTexts).toContain('Bombay');
      expect(drawnTexts).toContain('Saigon');
      expect(drawnTexts).toContain('El-Kuwait');
      expect(drawnTexts).toContain('3000 C.U.');
      expect(drawnTexts).toContain('2000 C.U.');
      expect(drawnTexts).toContain('1000 C.U.');

      // All 20 numbered Surprise spaces
      for (let n = 1; n <= 20; n++) {
        expect(drawnTexts).toContain(String(n));
      }
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });
});
