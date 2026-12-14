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

  it('aligns PlaneGeometry UVs and copies uv1/uv2 attributes matching uv so MeshPhysicalMaterial.aoMap works automatically', () => {
    const geom = createPaperBoardGeometry(8, 4);
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;
    const uv1 = geom.attributes.uv1;
    const uv2 = geom.attributes.uv2;

    expect(uv1).toBeDefined();
    expect(uv2).toBeDefined();
    expect(uv1.count).toBe(uv.count);
    expect(uv2.count).toBe(uv.count);

    for (let i = 0; i < pos.count; i++) {
      const worldX = pos.getX(i);
      const worldZ = pos.getZ(i);
      const u = uv.getX(i);
      const v = uv.getY(i);

      const expectedU = (worldX + PAPER_WORLD_WIDTH / 2) / PAPER_WORLD_WIDTH;
      const expectedV = 1 - (worldZ + PAPER_WORLD_DEPTH / 2) / PAPER_WORLD_DEPTH;

      expect(u).toBeCloseTo(expectedU, 5);
      expect(v).toBeCloseTo(expectedV, 5);
      expect(uv1.getX(i)).toBeCloseTo(u, 6);
      expect(uv1.getY(i)).toBeCloseTo(v, 6);
      expect(uv2.getX(i)).toBeCloseTo(u, 6);
      expect(uv2.getY(i)).toBeCloseTo(v, 6);
    }
  });

  it('generatePaperBoardTextures returns proportional colorCanvas, bumpCanvas, normalCanvas, roughnessCanvas, and aoCanvas without throwing in bare jsdom', () => {
    const set512 = generatePaperBoardTextures({
      width: 512,
      useClassicNames: true,
    });
    const expectedHeight512 = Math.round(512 * (PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH));

    for (const canvas of [
      set512.colorCanvas,
      set512.bumpCanvas,
      set512.normalCanvas,
      set512.roughnessCanvas,
      set512.aoCanvas,
    ]) {
      expect(canvas).toBeInstanceOf(HTMLCanvasElement);
      expect(canvas.width).toBe(512);
      expect(canvas.height).toBe(expectedHeight512);
    }

    // At 4K color resolution, PBR surface maps cap cleanly at 2048 × proportional height
    const set4k = generatePaperBoardTextures({ width: 4096 });
    const expectedColorH = Math.round(4096 * (PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH));
    const expectedPbrH = Math.round(2048 * (PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH));

    expect(set4k.colorCanvas.width).toBe(4096);
    expect(set4k.colorCanvas.height).toBe(expectedColorH);
    for (const pbrCanvas of [
      set4k.bumpCanvas,
      set4k.normalCanvas,
      set4k.roughnessCanvas,
      set4k.aoCanvas,
    ]) {
      expect(pbrCanvas.width).toBe(2048);
      expect(pbrCanvas.height).toBe(expectedPbrH);
      expect(pbrCanvas.height / pbrCanvas.width).toBeCloseTo(
        PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH,
        3,
      );
    }
  });

  it('prints cartography and renders spatially varying PBR maps (with #8080ff normal fallback) on a stubbed 2D canvas context', () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const drawnTexts: string[] = [];
    const fillStylesByCanvas = new WeakMap<HTMLCanvasElement, string[]>();
    const strokeStylesByCanvas = new WeakMap<HTMLCanvasElement, string[]>();
    const gradientStops: string[] = [];

    const gradientStub = {
      addColorStop: (_offset: number, color: string) => {
        gradientStops.push(color);
      },
    };

    const makeCtxStub = (canvas: HTMLCanvasElement) => {
      const fills: string[] = [];
      const strokes: string[] = [];
      fillStylesByCanvas.set(canvas, fills);
      strokeStylesByCanvas.set(canvas, strokes);

      const state = {
        fillStyle: '' as string | object,
        strokeStyle: '' as string | object,
      };

      return {
        get fillStyle() {
          return state.fillStyle;
        },
        set fillStyle(val: string | object) {
          state.fillStyle = val;
          if (typeof val === 'string') fills.push(val);
        },
        get strokeStyle() {
          return state.strokeStyle;
        },
        set strokeStyle(val: string | object) {
          state.strokeStyle = val;
          if (typeof val === 'string') strokes.push(val);
        },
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
      } as unknown as CanvasRenderingContext2D;
    };

    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      contextId: string,
    ) {
      return contextId === '2d' ? makeCtxStub(this) : null;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const classic = generatePaperBoardTextures({ width: 512, useClassicNames: true });
      const expectedHeight = Math.round(512 * (PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH));

      for (const canvas of [
        classic.colorCanvas,
        classic.bumpCanvas,
        classic.normalCanvas,
        classic.roughnessCanvas,
        classic.aoCanvas,
      ]) {
        expect(canvas.width).toBe(512);
        expect(canvas.height).toBe(expectedHeight);
      }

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

      // Spatially varying roughness values: paper (~218), ocean/land (~158/154), satin ink (~118), fold spine (~250)
      const roughFills = fillStylesByCanvas.get(classic.roughnessCanvas) ?? [];
      const roughStrokes = strokeStylesByCanvas.get(classic.roughnessCanvas) ?? [];
      expect(roughFills).toContain('rgb(218, 218, 218)');
      expect(roughFills).toContain('rgb(158, 158, 158)');
      expect(roughFills).toContain('rgb(154, 154, 154)');
      expect(roughFills).toContain('rgb(118, 118, 118)');
      expect(roughStrokes).toContain('rgb(250, 250, 250)');

      // Ambient occlusion surface (#ffffff) + crease & neatline darkening (#bcb3a3 / #d8d0c2)
      const aoFills = fillStylesByCanvas.get(classic.aoCanvas) ?? [];
      const aoStrokes = strokeStylesByCanvas.get(classic.aoCanvas) ?? [];
      expect(aoFills).toContain('#ffffff');
      expect(aoStrokes).toContain('#bcb3a3');
      expect(gradientStops).toContain('#d8d0c2');
      expect(gradientStops).toContain('rgba(188, 179, 163, 0.96)');

      // Neutral #8080ff fallback on normalCanvas when getImageData is unavailable
      const normalFills = fillStylesByCanvas.get(classic.normalCanvas) ?? [];
      expect(normalFills).toContain('#8080ff');
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it('bakes genuine tangent-space RGB normals from bumpCanvas height relief when getImageData/putImageData are available', () => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    let putNormalData: ImageData | null = null;

    const gradientStub = { addColorStop: () => {} };

    const makeImageBackedCtxStub = (canvas: HTMLCanvasElement) =>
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
        fillText: () => {},
        strokeText: () => {},
        measureText: (text: string) => ({ width: text.length * 8 }),
        setLineDash: () => {},
        translate: () => {},
        createLinearGradient: () => gradientStub,
        createRadialGradient: () => gradientStub,
        createPattern: () => ({}),
        getImageData: (_sx: number, _sy: number, sw: number, sh: number) => {
          const data = new Uint8ClampedArray(sw * sh * 4);
          const midX = Math.floor(sw * 0.5);
          const midY = Math.floor(sh * 0.5);
          for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
              // Flat paper (128) + vertical tent ridge at midX + horizontal tent ridge at midY
              let h = 128;
              if (Math.abs(x - midX) <= 2) {
                h = Math.max(h, 236 - Math.abs(x - midX) * 42);
              }
              if (Math.abs(y - midY) <= 2) {
                h = Math.max(h, 234 - Math.abs(y - midY) * 40);
              }
              const idx = (y * sw + x) * 4;
              data[idx] = h;
              data[idx + 1] = h;
              data[idx + 2] = h;
              data[idx + 3] = 255;
            }
          }
          return { data, width: sw, height: sh } as ImageData;
        },
        createImageData: (sw: number, sh: number) =>
          ({
            data: new Uint8ClampedArray(sw * sh * 4),
            width: sw,
            height: sh,
          }) as ImageData,
        putImageData: (img: ImageData) => {
          if (canvas.width === img.width && canvas.height === img.height) {
            putNormalData = img;
          }
        },
      }) as unknown as CanvasRenderingContext2D;

    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      contextId: string,
    ) {
      return contextId === '2d' ? makeImageBackedCtxStub(this) : null;
    } as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const textures = generatePaperBoardTextures({ width: 128 });
      const w = textures.normalCanvas.width;
      const h = textures.normalCanvas.height;

      expect(putNormalData).not.toBeNull();
      if (!putNormalData) return;
      const normalPixels = (putNormalData as ImageData).data;

      const pixelAt = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        return [normalPixels[i], normalPixels[i + 1], normalPixels[i + 2], normalPixels[i + 3]];
      };

      // Flat region away from fold ridges encodes neutral tangent normal (128, 128, 255, 255)
      expect(pixelAt(10, 10)).toEqual([128, 128, 255, 255]);

      // West vs East slope of vertical center fold crease tilts nx (< 128 vs > 128)
      const midX = Math.floor(w * 0.5);
      const sampleY = 12;
      const westSlope = pixelAt(midX - 1, sampleY);
      const eastSlope = pixelAt(midX + 1, sampleY);
      expect(westSlope[0]).toBeLessThan(110);
      expect(eastSlope[0]).toBeGreaterThan(146);
      expect(westSlope[1]).toBe(128);
      expect(eastSlope[1]).toBe(128);

      // North vs South slope of horizontal center fold crease tilts ny (> 128 vs < 128)
      const midY = Math.floor(h * 0.5);
      const sampleX = 12;
      const northSlope = pixelAt(sampleX, midY - 1);
      const southSlope = pixelAt(sampleX, midY + 1);
      expect(northSlope[1]).toBeGreaterThan(146);
      expect(southSlope[1]).toBeLessThan(110);
      expect(northSlope[0]).toBe(128);
      expect(southSlope[0]).toBe(128);
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });
});
