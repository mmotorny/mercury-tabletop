import * as THREE from 'three';
import {
  AUXILIARY_PORTS,
  CANALS,
  COMMERCIAL_PORTS,
  NODES_BY_ID,
  SHIPPING_GRAPH,
} from '../data/shippingGraph';
import { WORLD_LAND_POLYGONS } from '../data/worldLandPolygons';
import {
  MAP_WIDTH,
  projectGeoToMap,
  type MaritimeNode,
} from '../types/map';
import {
  MAP_WORLD_DEPTH,
  MAP_WORLD_WIDTH,
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
  mapPointToWorld,
} from '../types/tabletop3d';

export interface PaperBoardTextureSet {
  colorCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
}

export interface GeneratePaperBoardTextureOptions {
  width?: number;
  useClassicNames?: boolean;
}

interface LabelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface PreferredOffset {
  dx: number;
  dy: number;
  align: CanvasTextAlign;
}

/**
 * Curated preferred label directions (in normalized unit multipliers) for crowded
 * maritime regions so European, Mediterranean, Black Sea, and East Asian ports
 * read cleanly at a glance like hand-typeset 1990 cartography.
 */
const PREFERRED_PORT_LABEL_OFFSETS: Readonly<Record<string, PreferredOffset>> = {
  london: { dx: -1.05, dy: -0.65, align: 'right' },
  rotterdam: { dx: 0.25, dy: 1.25, align: 'left' },
  hamburg: { dx: 1.05, dy: -0.45, align: 'left' },
  st_petersburg: { dx: 1.05, dy: 0.25, align: 'left' },
  murmansk: { dx: 1.05, dy: -0.35, align: 'left' },
  marseille: { dx: -0.2, dy: -1.15, align: 'center' },
  algiers: { dx: -0.25, dy: 1.25, align: 'center' },
  alexandria: { dx: -0.85, dy: 1.15, align: 'right' },
  odessa: { dx: -1.0, dy: -0.75, align: 'right' },
  novorossiysk: { dx: 1.05, dy: -0.55, align: 'left' },
  kuwait_city: { dx: -1.05, dy: -0.35, align: 'right' },
  mumbai: { dx: 1.05, dy: -0.25, align: 'left' },
  colombo: { dx: 1.05, dy: 0.75, align: 'left' },
  singapore: { dx: -1.05, dy: 0.55, align: 'right' },
  jakarta: { dx: 0.2, dy: 1.25, align: 'center' },
  ho_chi_minh_city: { dx: -1.05, dy: -0.35, align: 'right' },
  hong_kong: { dx: -1.05, dy: -0.45, align: 'right' },
  shanghai: { dx: -1.05, dy: -0.25, align: 'right' },
  nakhodka: { dx: -1.05, dy: -0.45, align: 'right' },
  yokohama: { dx: 1.08, dy: 0.25, align: 'left' },
  sydney: { dx: 1.05, dy: 0.55, align: 'left' },
  vancouver: { dx: 1.05, dy: -0.4, align: 'left' },
  los_angeles: { dx: 1.05, dy: -0.15, align: 'left' },
  new_york: { dx: -1.05, dy: -0.45, align: 'right' },
  havana: { dx: -1.05, dy: -0.35, align: 'right' },
  dakar: { dx: 1.05, dy: -0.2, align: 'left' },
  lagos: { dx: 1.05, dy: -0.35, align: 'left' },
  durban: { dx: 1.05, dy: 0.35, align: 'left' },
  rio_de_janeiro: { dx: 1.05, dy: 0.25, align: 'left' },
  buenos_aires: { dx: -1.05, dy: 0.3, align: 'right' },
  panama_canal: { dx: -1.05, dy: 0.75, align: 'right' },
  suez_canal: { dx: 1.08, dy: -0.25, align: 'left' },
  brisbane: { dx: 1.05, dy: -0.35, align: 'left' },
  santa_cruz: { dx: -1.05, dy: -0.35, align: 'right' },
};

const SHIP_MAT_SPECS = [
  {
    label: 'VESSEL I',
    tintName: 'RED FLEET',
    ink: '#a5241e',
    wash: 'rgba(184, 41, 35, 0.085)',
    hullFill: 'rgba(184, 41, 35, 0.16)',
    xMin: -13.88,
    xMax: -9.62,
  },
  {
    label: 'VESSEL II',
    tintName: 'BLUE FLEET',
    ink: '#1a4f7a',
    wash: 'rgba(29, 86, 133, 0.085)',
    hullFill: 'rgba(29, 86, 133, 0.16)',
    xMin: -9.44,
    xMax: -5.18,
  },
  {
    label: 'VESSEL III',
    tintName: 'GREEN FLEET',
    ink: '#1c6544',
    wash: 'rgba(31, 110, 74, 0.085)',
    hullFill: 'rgba(31, 110, 74, 0.16)',
    xMin: 5.18,
    xMax: 9.44,
  },
  {
    label: 'VESSEL IV',
    tintName: 'OCHRE FLEET',
    ink: '#9c680c',
    wash: 'rgba(209, 148, 27, 0.10)',
    hullFill: 'rgba(209, 148, 27, 0.19)',
    xMin: 9.62,
    xMax: 13.88,
  },
] as const;

/** Deterministic Mulberry32 PRNG so procedural paper grain is fast and repeatable */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function safelyGet2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

function getNodeDisplayName(node: MaritimeNode, useClassicNames: boolean): string {
  if (useClassicNames && node.classicName) {
    return node.classicName;
  }
  return node.name ?? node.id;
}

/**
 * Create a seamless procedural paper fiber tile so 4K boards get crisp cellulose grain
 * and bump texture without slow full-frame pixel loops.
 */
function createPaperFiberTile(
  tileSize: number,
  mode: 'color' | 'bump',
  seed: number,
): HTMLCanvasElement | null {
  const tile = document.createElement('canvas');
  tile.width = tileSize;
  tile.height = tileSize;
  const ctx = safelyGet2dContext(tile);
  if (!ctx) return null;

  const rng = createRng(seed);

  if (mode === 'bump') {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, tileSize, tileSize);
  } else {
    ctx.clearRect(0, 0, tileSize, tileSize);
  }

  // Fine organic paper speckles
  const speckCount = Math.round(tileSize * tileSize * 0.075);
  for (let i = 0; i < speckCount; i++) {
    const x = rng() * tileSize;
    const y = rng() * tileSize;
    const size = 0.7 + rng() * 1.5;
    const light = rng() > 0.52;
    if (mode === 'color') {
      ctx.fillStyle = light
        ? `rgba(255, 250, 238, ${(0.05 + rng() * 0.08).toFixed(3)})`
        : `rgba(143, 118, 80, ${(0.035 + rng() * 0.065).toFixed(3)})`;
    } else {
      const v = light ? Math.round(133 + rng() * 16) : Math.round(112 + rng() * 13);
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    }
    ctx.fillRect(x, y, size, size);
  }

  // Short woven cellulose fibers (wrapped across tile edges for seamless tiling)
  const fiberCount = Math.round(tileSize * 2.4);
  ctx.lineCap = 'round';
  for (let i = 0; i < fiberCount; i++) {
    const x = rng() * tileSize;
    const y = rng() * tileSize;
    const angle = rng() * Math.PI * 2;
    const len = 3 + rng() * 11;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const light = rng() > 0.48;

    ctx.lineWidth = 0.55 + rng() * 0.9;
    if (mode === 'color') {
      ctx.strokeStyle = light
        ? `rgba(255, 251, 240, ${(0.06 + rng() * 0.09).toFixed(3)})`
        : `rgba(136, 111, 74, ${(0.035 + rng() * 0.06).toFixed(3)})`;
    } else {
      const v = light ? Math.round(134 + rng() * 14) : Math.round(114 + rng() * 12);
      ctx.strokeStyle = `rgb(${v}, ${v}, ${v})`;
    }

    for (const ox of [-tileSize, 0, tileSize]) {
      for (const oy of [-tileSize, 0, tileSize]) {
        const sx = x + ox;
        const sy = y + oy;
        if (sx < -len || sx > tileSize + len || sy < -len || sy > tileSize + len) {
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + dx, sy + dy);
        ctx.stroke();
      }
    }
  }

  return tile;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

/**
 * Generates the high-resolution vintage 1990 offset-printed paper map texture (`colorCanvas`)
 * and matching paper-grain & fold-crease relief texture (`bumpCanvas`).
 *
 * Spatial Mapping Invariant:
 * For any 3D point `(worldX, _, worldZ)` produced by `mapPointToWorld(mapX, mapY)` on the
 * rotated (`rotation.x = -Math.PI / 2`) `PAPER_WORLD_WIDTH × PAPER_WORLD_DEPTH` board:
 *   `canvasX = ((worldX + PAPER_WORLD_WIDTH / 2) / PAPER_WORLD_WIDTH) * canvasWidth`
 *   `canvasY = ((worldZ + PAPER_WORLD_DEPTH / 2) / PAPER_WORLD_DEPTH) * canvasHeight`
 */
export function generatePaperBoardTextures(
  options?: GeneratePaperBoardTextureOptions,
): PaperBoardTextureSet {
  const width = Math.max(64, Math.round(options?.width ?? 4096));
  const height = Math.max(
    40,
    Math.round(width * (PAPER_WORLD_DEPTH / PAPER_WORLD_WIDTH)),
  );
  const useClassicNames = options?.useClassicNames ?? false;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;

  const colorCtx = safelyGet2dContext(colorCanvas);
  const bumpCtx = safelyGet2dContext(bumpCanvas);
  if (!colorCtx || !bumpCtx) {
    return { colorCanvas, bumpCanvas };
  }

  const s = width / 4096;

  const worldToCanvasX = (worldX: number): number =>
    ((worldX + PAPER_WORLD_WIDTH / 2) / PAPER_WORLD_WIDTH) * width;
  const worldToCanvasY = (worldZ: number): number =>
    ((worldZ + PAPER_WORLD_DEPTH / 2) / PAPER_WORLD_DEPTH) * height;
  const mapToCanvas = (mapX: number, mapY: number): { cx: number; cy: number } => {
    const wp = mapPointToWorld(mapX, mapY);
    return {
      cx: worldToCanvasX(wp.x),
      cy: worldToCanvasY(wp.z),
    };
  };

  // ==========================================================================
  // 1. Base Cream Paper Stock, Fiber Grain & Aged Perimeter Vignette
  // ==========================================================================
  colorCtx.fillStyle = '#efe4cb';
  colorCtx.fillRect(0, 0, width, height);

  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, width, height);

  const tileSize = Math.max(64, Math.min(256, Math.round(256 * Math.max(0.4, s))));
  const colorFiberTile = createPaperFiberTile(tileSize, 'color', 19900515);
  if (colorFiberTile) {
    const pattern = colorCtx.createPattern(colorFiberTile, 'repeat');
    if (pattern) {
      colorCtx.fillStyle = pattern;
      colorCtx.fillRect(0, 0, width, height);
    }
  }

  const bumpFiberTile = createPaperFiberTile(tileSize, 'bump', 19900516);
  if (bumpFiberTile) {
    const pattern = bumpCtx.createPattern(bumpFiberTile, 'repeat');
    if (pattern) {
      bumpCtx.fillStyle = pattern;
      bumpCtx.fillRect(0, 0, width, height);
    }
  }

  // Warm aged paper edge vignette
  const vignetteGrad = colorCtx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.28,
    width * 0.5,
    height * 0.5,
    Math.hypot(width * 0.55, height * 0.55),
  );
  vignetteGrad.addColorStop(0, 'rgba(255, 250, 238, 0.14)');
  vignetteGrad.addColorStop(0.72, 'rgba(239, 228, 203, 0.0)');
  vignetteGrad.addColorStop(1, 'rgba(154, 126, 86, 0.24)');
  colorCtx.fillStyle = vignetteGrad;
  colorCtx.fillRect(0, 0, width, height);

  // Subtle outer cut-sheet border toning
  colorCtx.strokeStyle = 'rgba(128, 102, 66, 0.38)';
  colorCtx.lineWidth = Math.max(1, 6 * s);
  colorCtx.strokeRect(3 * s, 3 * s, width - 6 * s, height - 6 * s);

  // ==========================================================================
  // 2. Top Printed Margin (worldZ in [-8.6, -6.5]): Masthead & 4 Ship Mats
  // ==========================================================================
  drawTopMarginMastheadAndMats(colorCtx, bumpCtx, worldToCanvasX, worldToCanvasY, s);

  // ==========================================================================
  // 3. Inner Nautical World Map (worldX in [-13.0, +13.0], worldZ in [-6.5, +6.5])
  // ==========================================================================
  const mapLeft = worldToCanvasX(-MAP_WORLD_WIDTH / 2);
  const mapRight = worldToCanvasX(MAP_WORLD_WIDTH / 2);
  const mapTop = worldToCanvasY(-MAP_WORLD_DEPTH / 2);
  const mapBottom = worldToCanvasY(MAP_WORLD_DEPTH / 2);
  const mapW = mapRight - mapLeft;
  const mapH = mapBottom - mapTop;

  colorCtx.save();
  colorCtx.beginPath();
  colorCtx.rect(mapLeft, mapTop, mapW, mapH);
  colorCtx.clip();

  // Vintage cyan-aquamarine ocean fill
  const oceanGrad = colorCtx.createLinearGradient(0, mapTop, 0, mapBottom);
  oceanGrad.addColorStop(0, '#bfdce2');
  oceanGrad.addColorStop(0.18, '#b2d3dc');
  oceanGrad.addColorStop(0.5, '#99c4d0');
  oceanGrad.addColorStop(0.82, '#8ebbc8');
  oceanGrad.addColorStop(1, '#aacdd6');
  colorCtx.fillStyle = oceanGrad;
  colorCtx.fillRect(mapLeft, mapTop, mapW, mapH);

  // Subtle halftone paper grain showing through ocean ink
  if (colorFiberTile) {
    const pattern = colorCtx.createPattern(colorFiberTile, 'repeat');
    if (pattern) {
      colorCtx.save();
      colorCtx.globalAlpha = 0.45;
      colorCtx.fillStyle = pattern;
      colorCtx.fillRect(mapLeft, mapTop, mapW, mapH);
      colorCtx.restore();
    }
  }

  // Graticules, Equator, Arctic Circle & Ocean Basin Titles
  drawGraticulesAndOceanLabels(colorCtx, mapToCanvas, mapLeft, mapRight, mapTop, mapBottom, s);

  // Bermuda Triangle red-hatched hazard zone around Surprise #5
  drawBermudaTriangleZone(colorCtx, mapToCanvas, s);

  // Vintage ink Compass Rose in open South Pacific waters
  const compassPos = projectGeoToMap(-163.0, -46.5);
  const compassCanvas = mapToCanvas(compassPos[0], compassPos[1]);
  drawCompassRose(colorCtx, compassCanvas.cx, compassCanvas.cy, 88 * s, s);

  // Landmasses (39 polygons from WORLD_LAND_POLYGONS)
  drawLandmasses(colorCtx, bumpCtx, mapToCanvas, s);

  // Shipping Lanes (364 edges, including 4 Pacific Date Line wraparound corridors)
  drawShippingLanes(colorCtx, bumpCtx, mapToCanvas, mapLeft, mapRight, s);

  // Maritime Nodes & Non-Overlapping Printed Port Labels
  drawMaritimeNodesAndLabels(
    colorCtx,
    bumpCtx,
    mapToCanvas,
    { x0: mapLeft + 10 * s, y0: mapTop + 10 * s, x1: mapRight - 10 * s, y1: mapBottom - 10 * s },
    useClassicNames,
    s,
  );

  colorCtx.restore();

  // Double-line cartographic neatline frame with alternating black/cream degree scale bars
  drawCartographicNeatlineFrame(
    colorCtx,
    bumpCtx,
    mapToCanvas,
    mapLeft,
    mapRight,
    mapTop,
    mapBottom,
    s,
  );

  // ==========================================================================
  // 4. Bottom Printed Margin (worldZ in [+6.5, +8.6]): 30 Port Certificate Slots
  // ==========================================================================
  drawBottomPortCertificateMatrix(
    colorCtx,
    bumpCtx,
    worldToCanvasX,
    worldToCanvasY,
    useClassicNames,
    s,
  );

  // ==========================================================================
  // 5. 4 × 2 Folded Poster Crease Pattern (Color Ink Wear + Strong Bump Relief)
  // ==========================================================================
  drawFoldCreases(colorCtx, bumpCtx, width, height, s);

  return { colorCanvas, bumpCanvas };
}

function drawTopMarginMastheadAndMats(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  worldToCanvasX: (wx: number) => number,
  worldToCanvasY: (wz: number) => number,
  s: number,
): void {
  const zTop = -8.36;
  const zBottom = -6.78;
  const y0 = worldToCanvasY(zTop);
  const y1 = worldToCanvasY(zBottom);
  const boxH = y1 - y0;

  // Central Vintage Masthead Banner (worldX in [-4.95, +4.95])
  const mx0 = worldToCanvasX(-4.95);
  const mx1 = worldToCanvasX(4.95);
  const mw = mx1 - mx0;
  const mcx = (mx0 + mx1) * 0.5;

  colorCtx.save();
  colorCtx.fillStyle = 'rgba(247, 239, 220, 0.78)';
  colorCtx.fillRect(mx0, y0, mw, boxH);

  // Outer navy rule & inner crimson rule
  colorCtx.strokeStyle = '#142b42';
  colorCtx.lineWidth = 3.2 * s;
  colorCtx.strokeRect(mx0, y0, mw, boxH);

  colorCtx.strokeStyle = '#a9211b';
  colorCtx.lineWidth = 1.6 * s;
  colorCtx.strokeRect(mx0 + 7 * s, y0 + 7 * s, mw - 14 * s, boxH - 14 * s);

  // Corner anchor dots
  for (const cx of [mx0 + 14 * s, mx1 - 14 * s]) {
    for (const cy of [y0 + 14 * s, y1 - 14 * s]) {
      colorCtx.fillStyle = '#142b42';
      colorCtx.beginPath();
      colorCtx.arc(cx, cy, 3.2 * s, 0, Math.PI * 2);
      colorCtx.fill();
    }
  }

  // Decorative top overline
  colorCtx.fillStyle = '#142b42';
  colorCtx.font = `700 ${Math.max(4, 17 * s)}px Georgia, "Times New Roman", serif`;
  colorCtx.textAlign = 'center';
  colorCtx.textBaseline = 'middle';
  colorCtx.fillText(
    'INTERNATIONAL MARITIME CORPORATION  •  1990 TABLETOP EDITION',
    mcx,
    y0 + boxH * 0.23,
  );

  // Main printed banner title in rich crimson & dark navy ink
  const bannerTitle = 'MERCURY  •  ON THE SHIPPING LINES OF THE WORLD';
  colorCtx.font = `900 ${Math.max(6, 33 * s)}px Georgia, "Times New Roman", serif`;
  colorCtx.fillStyle = '#142b42';
  colorCtx.fillText(bannerTitle, mcx + 1.2 * s, y0 + boxH * 0.53 + 1.2 * s, mw - 42 * s);
  colorCtx.fillStyle = '#a9211b';
  colorCtx.fillText(bannerTitle, mcx, y0 + boxH * 0.53, mw - 42 * s);

  // Bottom tariff legend ribbon inside masthead
  colorCtx.strokeStyle = 'rgba(20, 43, 66, 0.35)';
  colorCtx.lineWidth = 1.1 * s;
  colorCtx.beginPath();
  colorCtx.moveTo(mx0 + 28 * s, y0 + boxH * 0.72);
  colorCtx.lineTo(mx1 - 28 * s, y0 + boxH * 0.72);
  colorCtx.stroke();

  colorCtx.fillStyle = '#263849';
  colorCtx.font = `600 ${Math.max(4, 15.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
  colorCtx.fillText(
    '30 COMMERCIAL PORTS   •   PANAMA & SUEZ CANALS (3000 C.U.)   •   20 SURPRISE HAZARDS',
    mcx,
    y0 + boxH * 0.84,
    mw - 48 * s,
  );
  colorCtx.restore();

  // Bump emboss for masthead frame
  bumpCtx.strokeStyle = 'rgb(138, 138, 138)';
  bumpCtx.lineWidth = 3 * s;
  bumpCtx.strokeRect(mx0, y0, mw, boxH);

  // 4 Printed Ship Silhouette Mats (2 left, 2 right)
  for (const spec of SHIP_MAT_SPECS) {
    const sx0 = worldToCanvasX(spec.xMin);
    const sx1 = worldToCanvasX(spec.xMax);
    const sw = sx1 - sx0;
    drawShipSilhouetteMat(colorCtx, bumpCtx, sx0, y0, sw, boxH, spec, s);
  }
}

function drawShipSilhouetteMat(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  spec: (typeof SHIP_MAT_SPECS)[number],
  s: number,
): void {
  colorCtx.save();

  // Soft tinted mat background & double rule
  colorCtx.fillStyle = spec.wash;
  colorCtx.fillRect(x, y, w, h);

  colorCtx.strokeStyle = spec.ink;
  colorCtx.lineWidth = 2.4 * s;
  colorCtx.strokeRect(x, y, w, h);

  colorCtx.lineWidth = 1.0 * s;
  colorCtx.strokeRect(x + 5 * s, y + 5 * s, w - 10 * s, h - 10 * s);

  // Header caption
  colorCtx.fillStyle = spec.ink;
  colorCtx.font = `700 ${Math.max(4, 14.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
  colorCtx.textAlign = 'left';
  colorCtx.textBaseline = 'top';
  colorCtx.fillText(`${spec.label}  •  ${spec.tintName}`, x + 13 * s, y + 10 * s);

  colorCtx.textAlign = 'right';
  colorCtx.font = `600 ${Math.max(4, 13 * s)}px Georgia, serif`;
  colorCtx.fillText('2 CARGO HOLDS', x + w - 13 * s, y + 10 * s);

  // Side-profile 1990 cargo vessel silhouette (bow pointing right)
  const hullY = y + h * 0.77;
  const sternX = x + w * 0.055;
  const bowX = x + w * 0.955;

  colorCtx.beginPath();
  // Stern counter & poop deck
  colorCtx.moveTo(sternX + w * 0.015, hullY);
  colorCtx.lineTo(sternX, hullY - h * 0.16);
  colorCtx.lineTo(sternX + w * 0.03, hullY - h * 0.25);
  // Aft bridge superstructure & funnel
  colorCtx.lineTo(sternX + w * 0.055, hullY - h * 0.25);
  colorCtx.lineTo(sternX + w * 0.065, hullY - h * 0.43);
  colorCtx.lineTo(sternX + w * 0.11, hullY - h * 0.43);
  // Funnel stack
  colorCtx.lineTo(sternX + w * 0.12, hullY - h * 0.53);
  colorCtx.lineTo(sternX + w * 0.16, hullY - h * 0.53);
  colorCtx.lineTo(sternX + w * 0.168, hullY - h * 0.41);
  // Bridge front stepping down to main cargo deck well
  colorCtx.lineTo(sternX + w * 0.215, hullY - h * 0.41);
  colorCtx.lineTo(sternX + w * 0.225, hullY - h * 0.23);
  // Long midships cargo well coaming
  colorCtx.lineTo(x + w * 0.80, hullY - h * 0.23);
  // Raised forecastle & raked clipper/bulbous bow
  colorCtx.lineTo(x + w * 0.825, hullY - h * 0.30);
  colorCtx.lineTo(bowX, hullY - h * 0.32);
  colorCtx.lineTo(x + w * 0.905, hullY - h * 0.08);
  colorCtx.lineTo(x + w * 0.915, hullY - h * 0.03);
  colorCtx.lineTo(x + w * 0.88, hullY);
  colorCtx.closePath();

  colorCtx.fillStyle = spec.hullFill;
  colorCtx.fill();
  colorCtx.strokeStyle = spec.ink;
  colorCtx.lineWidth = 2.1 * s;
  colorCtx.stroke();

  // Radar mast & cargo derrick crane detail lines
  colorCtx.lineWidth = 1.3 * s;
  colorCtx.beginPath();
  // Bridge mast
  colorCtx.moveTo(sternX + w * 0.19, hullY - h * 0.41);
  colorCtx.lineTo(sternX + w * 0.19, hullY - h * 0.55);
  colorCtx.moveTo(sternX + w * 0.175, hullY - h * 0.50);
  colorCtx.lineTo(sternX + w * 0.205, hullY - h * 0.50);
  // Foremast
  colorCtx.moveTo(x + w * 0.855, hullY - h * 0.31);
  colorCtx.lineTo(x + w * 0.855, hullY - h * 0.47);
  // Waterline double wave rule
  colorCtx.moveTo(x + w * 0.035, hullY + 3.5 * s);
  colorCtx.lineTo(x + w * 0.94, hullY + 3.5 * s);
  colorCtx.stroke();

  // Anchor hawse mark at bow
  colorCtx.fillStyle = spec.ink;
  colorCtx.beginPath();
  colorCtx.arc(x + w * 0.89, hullY - h * 0.22, 2.4 * s, 0, Math.PI * 2);
  colorCtx.fill();

  // Printed CLASS register box (aft/left) + two dashed cargo slots HOLD I & HOLD II
  const slotTop = y + h * 0.25;
  const slotH = h * 0.63;

  const classX = x + w * 0.06;
  const classW = w * 0.205;
  const hold1X = x + w * 0.295;
  const holdW = w * 0.275;
  const hold2X = x + w * 0.595;

  // CLASS box (solid inner register frame)
  colorCtx.fillStyle = 'rgba(239, 228, 203, 0.86)';
  colorCtx.fillRect(classX, slotTop, classW, slotH);
  colorCtx.strokeStyle = spec.ink;
  colorCtx.lineWidth = 1.7 * s;
  colorCtx.strokeRect(classX, slotTop, classW, slotH);

  colorCtx.fillStyle = spec.ink;
  colorCtx.textAlign = 'center';
  colorCtx.textBaseline = 'middle';
  colorCtx.font = `800 ${Math.max(4, 14.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
  colorCtx.fillText('CLASS', classX + classW * 0.5, slotTop + slotH * 0.40);
  colorCtx.font = `italic ${Math.max(4, 11.5 * s)}px Georgia, serif`;
  colorCtx.fillText('REGISTER', classX + classW * 0.5, slotTop + slotH * 0.65);

  // HOLD I & HOLD II dashed printed rectangles
  for (const [holdX, holdTitle] of [
    [hold1X, 'HOLD I'],
    [hold2X, 'HOLD II'],
  ] as const) {
    colorCtx.fillStyle = 'rgba(239, 228, 203, 0.84)';
    colorCtx.fillRect(holdX, slotTop, holdW, slotH);

    colorCtx.save();
    colorCtx.setLineDash([7 * s, 4.5 * s]);
    colorCtx.strokeStyle = spec.ink;
    colorCtx.lineWidth = 1.9 * s;
    colorCtx.strokeRect(holdX, slotTop, holdW, slotH);
    colorCtx.restore();

    colorCtx.fillStyle = spec.ink;
    colorCtx.font = `800 ${Math.max(4, 15.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
    colorCtx.fillText(holdTitle, holdX + holdW * 0.5, slotTop + slotH * 0.42);
    colorCtx.font = `italic ${Math.max(4, 11.5 * s)}px Georgia, serif`;
    colorCtx.fillText('1 CERTIFICATE', holdX + holdW * 0.5, slotTop + slotH * 0.67);
  }

  colorCtx.restore();

  // Subtle bump relief for printed ship mat border & slots
  bumpCtx.strokeStyle = 'rgb(136, 136, 136)';
  bumpCtx.lineWidth = 2 * s;
  bumpCtx.strokeRect(x, y, w, h);
  bumpCtx.lineWidth = 1.2 * s;
  bumpCtx.strokeRect(classX, slotTop, classW, slotH);
  bumpCtx.strokeRect(hold1X, slotTop, holdW, slotH);
  bumpCtx.strokeRect(hold2X, slotTop, holdW, slotH);
}

function drawGraticulesAndOceanLabels(
  colorCtx: CanvasRenderingContext2D,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
  mapLeft: number,
  mapRight: number,
  mapTop: number,
  mapBottom: number,
  s: number,
): void {
  colorCtx.save();

  // Longitude meridians every 30°
  for (let lon = -150; lon <= 150; lon += 30) {
    const [mx] = projectGeoToMap(lon, 0);
    const { cx } = mapToCanvas(mx, 0);
    colorCtx.strokeStyle =
      lon === 0 ? 'rgba(24, 66, 92, 0.34)' : 'rgba(24, 66, 92, 0.20)';
    colorCtx.lineWidth = (lon === 0 ? 1.5 : 1.0) * s;
    colorCtx.beginPath();
    colorCtx.moveTo(cx, mapTop);
    colorCtx.lineTo(cx, mapBottom);
    colorCtx.stroke();
  }

  // Standard latitude parallels every 15°
  for (const lat of [-60, -45, -30, -15, 15, 30, 45, 60, 75]) {
    const [, my] = projectGeoToMap(0, lat);
    const { cy } = mapToCanvas(0, my);
    colorCtx.strokeStyle = 'rgba(24, 66, 92, 0.20)';
    colorCtx.lineWidth = 1.0 * s;
    colorCtx.beginPath();
    colorCtx.moveTo(mapLeft, cy);
    colorCtx.lineTo(mapRight, cy);
    colorCtx.stroke();
  }

  // Dashed EQUATOR (0°)
  {
    const [, eqMapY] = projectGeoToMap(0, 0);
    const { cy } = mapToCanvas(0, eqMapY);
    colorCtx.save();
    colorCtx.setLineDash([12 * s, 7 * s]);
    colorCtx.strokeStyle = 'rgba(18, 56, 82, 0.48)';
    colorCtx.lineWidth = 1.7 * s;
    colorCtx.beginPath();
    colorCtx.moveTo(mapLeft, cy);
    colorCtx.lineTo(mapRight, cy);
    colorCtx.stroke();
    colorCtx.restore();

    colorCtx.fillStyle = 'rgba(18, 56, 82, 0.62)';
    colorCtx.font = `700 ${Math.max(4, 14 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
    colorCtx.textAlign = 'center';
    colorCtx.textBaseline = 'bottom';
    const eqPac = mapToCanvas(...projectGeoToMap(-138, 0));
    const eqInd = mapToCanvas(...projectGeoToMap(65, 0));
    colorCtx.fillText('E Q U A T O R   0°', eqPac.cx, cy - 4 * s);
    colorCtx.fillText('E Q U A T O R   0°', eqInd.cx, cy - 4 * s);
  }

  // Dashed ARCTIC CIRCLE (66.5° N)
  {
    const [, arcMapY] = projectGeoToMap(0, 66.5);
    const { cy } = mapToCanvas(0, arcMapY);
    colorCtx.save();
    colorCtx.setLineDash([10 * s, 6 * s]);
    colorCtx.strokeStyle = 'rgba(20, 62, 92, 0.44)';
    colorCtx.lineWidth = 1.5 * s;
    colorCtx.beginPath();
    colorCtx.moveTo(mapLeft, cy);
    colorCtx.lineTo(mapRight, cy);
    colorCtx.stroke();
    colorCtx.restore();

    colorCtx.fillStyle = 'rgba(20, 62, 92, 0.60)';
    colorCtx.font = `700 ${Math.max(4, 13.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
    colorCtx.textAlign = 'center';
    colorCtx.textBaseline = 'bottom';
    const arcAtl = mapToCanvas(...projectGeoToMap(-32, 66.5));
    colorCtx.fillText('A R C T I C   C I R C L E', arcAtl.cx, cy - 4 * s);
  }

  // Subtle vintage ocean basin titles in open water
  const oceanTitles: ReadonlyArray<{ text: string; lon: number; lat: number; size: number }> = [
    { text: 'P A C I F I C   O C E A N', lon: -138, lat: -8, size: 30 },
    { text: 'A T L A N T I C   O C E A N', lon: -36, lat: -32, size: 25 },
    { text: 'I N D I A N   O C E A N', lon: 73, lat: -26, size: 26 },
    { text: 'A R C T I C   O C E A N', lon: -2, lat: 74.5, size: 21 },
  ];
  colorCtx.fillStyle = 'rgba(19, 58, 82, 0.25)';
  colorCtx.textAlign = 'center';
  colorCtx.textBaseline = 'middle';
  for (const title of oceanTitles) {
    const pt = mapToCanvas(...projectGeoToMap(title.lon, title.lat));
    colorCtx.font = `italic 700 ${Math.max(5, title.size * s)}px Georgia, "Times New Roman", serif`;
    colorCtx.fillText(title.text, pt.cx, pt.cy);
  }

  colorCtx.restore();
}

function drawBermudaTriangleZone(
  colorCtx: CanvasRenderingContext2D,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
  s: number,
): void {
  const pMiami = mapToCanvas(...projectGeoToMap(-80.0, 25.8));
  const pBermuda = mapToCanvas(...projectGeoToMap(-64.6, 32.4));
  const pSanJuan = mapToCanvas(...projectGeoToMap(-65.8, 18.4));

  colorCtx.save();
  colorCtx.beginPath();
  colorCtx.moveTo(pMiami.cx, pMiami.cy);
  colorCtx.lineTo(pBermuda.cx, pBermuda.cy);
  colorCtx.lineTo(pSanJuan.cx, pSanJuan.cy);
  colorCtx.closePath();

  colorCtx.fillStyle = 'rgba(201, 42, 34, 0.10)';
  colorCtx.fill();

  // Clip diagonal crimson hazard hatching inside triangle
  colorCtx.save();
  colorCtx.clip();
  const minX = Math.min(pMiami.cx, pBermuda.cx, pSanJuan.cx) - 40 * s;
  const maxX = Math.max(pMiami.cx, pBermuda.cx, pSanJuan.cx) + 40 * s;
  const minY = Math.min(pMiami.cy, pBermuda.cy, pSanJuan.cy) - 40 * s;
  const maxY = Math.max(pMiami.cy, pBermuda.cy, pSanJuan.cy) + 40 * s;
  const step = Math.max(3, 11 * s);

  colorCtx.strokeStyle = 'rgba(186, 36, 28, 0.28)';
  colorCtx.lineWidth = 1.2 * s;
  colorCtx.beginPath();
  for (let x = minX - (maxY - minY); x <= maxX + (maxY - minY); x += step) {
    colorCtx.moveTo(x, minY);
    colorCtx.lineTo(x + (maxY - minY), maxY);
  }
  colorCtx.stroke();
  colorCtx.restore();

  // Dashed crimson hazard boundary
  colorCtx.setLineDash([6 * s, 4 * s]);
  colorCtx.strokeStyle = 'rgba(176, 30, 24, 0.62)';
  colorCtx.lineWidth = 1.7 * s;
  colorCtx.stroke();
  colorCtx.setLineDash([]);

  // Vintage hazard caption beside the zone
  const labelPt = mapToCanvas(...projectGeoToMap(-62.5, 25.0));
  colorCtx.font = `700 ${Math.max(4, 13 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
  colorCtx.textAlign = 'left';
  colorCtx.textBaseline = 'middle';
  colorCtx.strokeStyle = 'rgba(215, 236, 241, 0.85)';
  colorCtx.lineWidth = 3 * s;
  colorCtx.strokeText('BERMUDA TRIANGLE', labelPt.cx, labelPt.cy);
  colorCtx.fillStyle = '#9e1e18';
  colorCtx.fillText('BERMUDA TRIANGLE', labelPt.cx, labelPt.cy);

  colorCtx.restore();
}

function drawCompassRose(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  s: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  const ink = 'rgba(23, 52, 74, 0.68)';
  const lightInk = 'rgba(239, 228, 203, 0.72)';

  // Outer degree rings
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.0 * s;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
  ctx.stroke();

  // 16 tick rays
  for (let i = 0; i < 16; i++) {
    const ang = (i * Math.PI) / 8;
    const inner = i % 2 === 0 ? radius * 0.22 : radius * 0.58;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
    ctx.lineTo(Math.cos(ang) * radius * 0.78, Math.sin(ang) * radius * 0.78);
    ctx.stroke();
  }

  // Ordinal 4-point star (NE, SE, SW, NW)
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI / 4 + (i * Math.PI) / 2;
    const tipR = radius * 0.66;
    const baseR = radius * 0.15;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang - 0.32) * baseR, Math.sin(ang - 0.32) * baseR);
    ctx.lineTo(Math.cos(ang) * tipR, Math.sin(ang) * tipR);
    ctx.closePath();
    ctx.fillStyle = ink;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * tipR, Math.sin(ang) * tipR);
    ctx.lineTo(Math.cos(ang + 0.32) * baseR, Math.sin(ang + 0.32) * baseR);
    ctx.closePath();
    ctx.fillStyle = lightInk;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.9 * s;
    ctx.stroke();
  }

  // Cardinal 4-point star (N, E, S, W)
  for (let i = 0; i < 4; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 2;
    const tipR = i === 0 ? radius * 1.02 : radius * 0.92;
    const baseR = radius * 0.21;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang - 0.35) * baseR, Math.sin(ang - 0.35) * baseR);
    ctx.lineTo(Math.cos(ang) * tipR, Math.sin(ang) * tipR);
    ctx.closePath();
    ctx.fillStyle = i === 0 ? 'rgba(169, 33, 27, 0.78)' : ink;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * tipR, Math.sin(ang) * tipR);
    ctx.lineTo(Math.cos(ang + 0.35) * baseR, Math.sin(ang + 0.35) * baseR);
    ctx.closePath();
    ctx.fillStyle = lightInk;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.1 * s;
    ctx.stroke();
  }

  // Center rosette eyelet
  ctx.fillStyle = '#efe4cb';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.4 * s;
  ctx.stroke();

  // Cardinal letters
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.max(4, 16 * s)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -radius * 1.18);
  ctx.fillText('S', 0, radius * 1.08);
  ctx.fillText('E', radius * 1.08, 0);
  ctx.fillText('W', -radius * 1.08, 0);

  ctx.restore();
}

function tracePolygonPath(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly [number, number]>,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
): void {
  if (points.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const { cx, cy } = mapToCanvas(points[i][0], points[i][1]);
    if (i === 0) {
      ctx.moveTo(cx, cy);
    } else {
      ctx.lineTo(cx, cy);
    }
  }
  ctx.closePath();
}

function drawLandmasses(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
  s: number,
): void {
  colorCtx.save();
  colorCtx.lineJoin = 'round';
  colorCtx.lineCap = 'round';

  // Pass 1: Soft shallow-water coastal halo (#cfe5e9) & classic nautical shoreline ripple
  for (const poly of WORLD_LAND_POLYGONS) {
    tracePolygonPath(colorCtx, poly.points, mapToCanvas);
    colorCtx.strokeStyle = '#cfe5e9';
    colorCtx.lineWidth = 15 * s;
    colorCtx.stroke();

    colorCtx.strokeStyle = 'rgba(72, 134, 156, 0.30)';
    colorCtx.lineWidth = 6.5 * s;
    colorCtx.stroke();
  }

  // Pass 2: Warm pastel/ochre ink fill (#dfd0ad), inner coastal tint (#d1bf97), and crisp sepia stroke (#5d4d35)
  for (const poly of WORLD_LAND_POLYGONS) {
    tracePolygonPath(colorCtx, poly.points, mapToCanvas);
    colorCtx.fillStyle = '#dfd0ad';
    colorCtx.fill();

    // Inner coastal lithographic tint band clipped inside landmass
    colorCtx.save();
    colorCtx.clip();
    colorCtx.strokeStyle = '#d1bf97';
    colorCtx.lineWidth = 13 * s;
    colorCtx.stroke();
    colorCtx.restore();

    tracePolygonPath(colorCtx, poly.points, mapToCanvas);
    colorCtx.strokeStyle = '#5d4d35';
    colorCtx.lineWidth = 2.3 * s;
    colorCtx.stroke();

    // Subtle lithographic ink layer step on bumpCanvas
    tracePolygonPath(bumpCtx, poly.points, mapToCanvas);
    bumpCtx.fillStyle = 'rgb(131, 131, 131)';
    bumpCtx.fill();
    bumpCtx.strokeStyle = 'rgb(136, 136, 136)';
    bumpCtx.lineWidth = 1.8 * s;
    bumpCtx.stroke();
  }

  // Subtle vintage continental cartographic titles inside major landmasses
  const continentTitles: ReadonlyArray<{ text: string; lon: number; lat: number; size: number }> = [
    { text: 'N O R T H   A M E R I C A', lon: -102, lat: 46, size: 22 },
    { text: 'S O U T H   A M E R I C A', lon: -59, lat: -14, size: 21 },
    { text: 'E U R A S I A', lon: 86, lat: 55, size: 28 },
    { text: 'A F R I C A', lon: 21, lat: 10, size: 24 },
    { text: 'A U S T R A L I A', lon: 134, lat: -25, size: 20 },
  ];
  colorCtx.fillStyle = 'rgba(93, 77, 53, 0.34)';
  colorCtx.textAlign = 'center';
  colorCtx.textBaseline = 'middle';
  for (const title of continentTitles) {
    const pt = mapToCanvas(...projectGeoToMap(title.lon, title.lat));
    colorCtx.font = `700 ${Math.max(5, title.size * s)}px Georgia, "Times New Roman", serif`;
    colorCtx.fillText(title.text, pt.cx, pt.cy);
  }

  colorCtx.restore();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  dirX: 1 | -1,
  size: number,
): void {
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - dirX * size, tipY - size * 0.58);
  ctx.lineTo(tipX - dirX * size * 0.76, tipY);
  ctx.lineTo(tipX - dirX * size, tipY + size * 0.58);
  ctx.closePath();
  ctx.fill();
}

function drawShippingLanes(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
  mapLeft: number,
  mapRight: number,
  s: number,
): void {
  colorCtx.save();
  colorCtx.lineCap = 'round';
  colorCtx.lineJoin = 'round';

  // Pass 1: Light water knock-out halo so narrow strait crossings remain crystal clear
  colorCtx.strokeStyle = 'rgba(218, 240, 246, 0.62)';
  colorCtx.lineWidth = 5.4 * s;
  colorCtx.beginPath();
  for (const edge of SHIPPING_GRAPH.edges) {
    if (edge.wrapsPacific) continue;
    const fromNode = NODES_BY_ID.get(edge.from);
    const toNode = NODES_BY_ID.get(edge.to);
    if (!fromNode || !toNode) continue;
    const a = mapToCanvas(fromNode.x, fromNode.y);
    const b = mapToCanvas(toNode.x, toNode.y);
    colorCtx.moveTo(a.cx, a.cy);
    colorCtx.lineTo(b.cx, b.cy);
  }
  colorCtx.stroke();

  // Pass 2: Prussian-blue offset ink shipping lines
  colorCtx.strokeStyle = '#17496f';
  colorCtx.lineWidth = 2.8 * s;
  colorCtx.beginPath();

  bumpCtx.save();
  bumpCtx.strokeStyle = 'rgb(134, 134, 134)';
  bumpCtx.lineWidth = 2.2 * s;
  bumpCtx.beginPath();

  for (const edge of SHIPPING_GRAPH.edges) {
    if (edge.wrapsPacific) continue;
    const fromNode = NODES_BY_ID.get(edge.from);
    const toNode = NODES_BY_ID.get(edge.to);
    if (!fromNode || !toNode) continue;
    const a = mapToCanvas(fromNode.x, fromNode.y);
    const b = mapToCanvas(toNode.x, toNode.y);
    colorCtx.moveTo(a.cx, a.cy);
    colorCtx.lineTo(b.cx, b.cy);
    bumpCtx.moveTo(a.cx, a.cy);
    bumpCtx.lineTo(b.cx, b.cy);
  }
  colorCtx.stroke();
  bumpCtx.stroke();
  bumpCtx.restore();

  // Pass 3: Pacific Date Line Wraparound Corridors (to left & right neatlines, NEVER across Eurasia!)
  for (const edge of SHIPPING_GRAPH.edges) {
    if (!edge.wrapsPacific) continue;
    const n1 = NODES_BY_ID.get(edge.from);
    const n2 = NODES_BY_ID.get(edge.to);
    if (!n1 || !n2) continue;

    // eastEdgeNode is near right edge of map (x ~ 1972, lon +175°); westEdgeNode is near left edge (x ~ 28, lon -175°)
    const eastEdgeNode = n1.x >= n2.x ? n1 : n2;
    const westEdgeNode = n1.x >= n2.x ? n2 : n1;

    const distRight = Math.max(0.1, MAP_WIDTH - eastEdgeNode.x);
    const distLeft = Math.max(0.1, westEdgeNode.x);
    const t = distRight / (distRight + distLeft);
    const crossingMapY = eastEdgeNode.y + (westEdgeNode.y - eastEdgeNode.y) * t;

    const eastPt = mapToCanvas(eastEdgeNode.x, eastEdgeNode.y);
    const westPt = mapToCanvas(westEdgeNode.x, westEdgeNode.y);
    const rightBorderPt = mapToCanvas(MAP_WIDTH, crossingMapY);
    const leftBorderPt = mapToCanvas(0, crossingMapY);

    const arrowInset = 5 * s;

    // Continuation segments to right and left neatlines
    colorCtx.strokeStyle = '#17496f';
    colorCtx.lineWidth = 2.8 * s;
    colorCtx.beginPath();
    colorCtx.moveTo(eastPt.cx, eastPt.cy);
    colorCtx.lineTo(mapRight - arrowInset, rightBorderPt.cy);
    colorCtx.moveTo(westPt.cx, westPt.cy);
    colorCtx.lineTo(mapLeft + arrowInset, leftBorderPt.cy);
    colorCtx.stroke();

    // Crisp printed arrowheads & PACIFIC continuation micro-labels
    colorCtx.fillStyle = '#133b5c';
    drawArrowhead(colorCtx, mapRight - 3 * s, rightBorderPt.cy, 1, 12 * s);
    drawArrowhead(colorCtx, mapLeft + 3 * s, leftBorderPt.cy, -1, 12 * s);

    colorCtx.font = `700 ${Math.max(4, 11.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
    colorCtx.textBaseline = 'bottom';
    colorCtx.textAlign = 'right';
    colorCtx.fillText('PACIFIC ►', mapRight - 14 * s, rightBorderPt.cy - 6 * s);

    colorCtx.textAlign = 'left';
    colorCtx.fillText('◄ PACIFIC', mapLeft + 14 * s, leftBorderPt.cy - 6 * s);
  }

  colorCtx.restore();
}

function drawMaritimeNodesAndLabels(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
  mapBounds: LabelBox,
  useClassicNames: boolean,
  s: number,
): void {
  const occupiedBoxes: LabelBox[] = [];

  // Reserve collision boxes around every node circle so labels never cover circles
  for (const node of SHIPPING_GRAPH.nodes) {
    const { cx, cy } = mapToCanvas(node.x, node.y);
    const r =
      node.kind === 'port'
        ? 19 * s
        : node.kind === 'canal'
          ? 18 * s
          : node.kind === 'surprise'
            ? 17 * s
            : node.kind === 'auxiliary_port'
              ? 14 * s
              : 10 * s;
    occupiedBoxes.push({ x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r });
  }

  // 1. Waypoints: Light-blue circles (#74c7f2) with dark navy ink rim (#13324c)
  for (const node of SHIPPING_GRAPH.nodes) {
    if (node.kind !== 'waypoint') continue;
    const { cx, cy } = mapToCanvas(node.x, node.y);
    const r = 9.2 * s;

    colorCtx.fillStyle = '#efe4cb';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, r + 1.8 * s, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.fillStyle = '#74c7f2';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, r, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.strokeStyle = '#13324c';
    colorCtx.lineWidth = 2.2 * s;
    colorCtx.stroke();

    bumpCtx.fillStyle = 'rgb(137, 137, 137)';
    bumpCtx.beginPath();
    bumpCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bumpCtx.fill();
  }

  // 2. Surprise Spaces: Bright vintage yellow circles (#f4c430) with dark rim & bold numeral 1..20
  for (const node of SHIPPING_GRAPH.nodes) {
    if (node.kind !== 'surprise') continue;
    const { cx, cy } = mapToCanvas(node.x, node.y);
    const r = 15.8 * s;

    colorCtx.fillStyle = '#efe4cb';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, r + 2.2 * s, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.fillStyle = '#f4c430';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, r, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.strokeStyle = '#182028';
    colorCtx.lineWidth = 2.7 * s;
    colorCtx.stroke();

    colorCtx.fillStyle = '#11161c';
    colorCtx.font = `900 ${Math.max(5, 16.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
    colorCtx.textAlign = 'center';
    colorCtx.textBaseline = 'middle';
    colorCtx.fillText(String(node.surpriseNumber ?? ''), cx, cy + 0.8 * s);

    bumpCtx.fillStyle = 'rgb(141, 141, 141)';
    bumpCtx.beginPath();
    bumpCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bumpCtx.fill();
  }

  // 3. Auxiliary Ports: Teal harbor ring (#2b8a88) + italic ink label (Brisbane, Santa Cruz)
  for (const node of AUXILIARY_PORTS) {
    const { cx, cy } = mapToCanvas(node.x, node.y);
    const rOuter = 13.5 * s;

    colorCtx.fillStyle = '#efe4cb';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rOuter + 2 * s, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.strokeStyle = '#2b8a88';
    colorCtx.lineWidth = 3.8 * s;
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rOuter - 1.9 * s, 0, Math.PI * 2);
    colorCtx.stroke();

    colorCtx.strokeStyle = '#103838';
    colorCtx.lineWidth = 1.4 * s;
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    colorCtx.stroke();

    colorCtx.fillStyle = '#2b8a88';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, 4.4 * s, 0, Math.PI * 2);
    colorCtx.fill();

    bumpCtx.fillStyle = 'rgb(140, 140, 140)';
    bumpCtx.beginPath();
    bumpCtx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    bumpCtx.fill();
  }

  // 4. Canals: Amber/gold diamond lock symbol (#e5a93b) with dark rim
  for (const node of CANALS) {
    const { cx, cy } = mapToCanvas(node.x, node.y);
    const r = 17.5 * s;

    colorCtx.save();
    colorCtx.translate(cx, cy);

    // Cream knock-out diamond
    colorCtx.fillStyle = '#efe4cb';
    colorCtx.beginPath();
    colorCtx.moveTo(0, -(r + 3 * s));
    colorCtx.lineTo(r + 3 * s, 0);
    colorCtx.lineTo(0, r + 3 * s);
    colorCtx.lineTo(-(r + 3 * s), 0);
    colorCtx.closePath();
    colorCtx.fill();

    // Amber/gold diamond body
    colorCtx.fillStyle = '#e5a93b';
    colorCtx.beginPath();
    colorCtx.moveTo(0, -r);
    colorCtx.lineTo(r, 0);
    colorCtx.lineTo(0, r);
    colorCtx.lineTo(-r, 0);
    colorCtx.closePath();
    colorCtx.fill();

    colorCtx.strokeStyle = '#261a06';
    colorCtx.lineWidth = 2.7 * s;
    colorCtx.stroke();

    // Canal lock chamber double bars
    colorCtx.strokeStyle = '#261a06';
    colorCtx.lineWidth = 2.0 * s;
    colorCtx.beginPath();
    colorCtx.moveTo(-6.5 * s, -4.2 * s);
    colorCtx.lineTo(6.5 * s, -4.2 * s);
    colorCtx.moveTo(-6.5 * s, 4.2 * s);
    colorCtx.lineTo(6.5 * s, 4.2 * s);
    colorCtx.stroke();

    colorCtx.restore();

    bumpCtx.fillStyle = 'rgb(143, 143, 143)';
    bumpCtx.beginPath();
    bumpCtx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    bumpCtx.fill();
  }

  // 5. Commercial Ports (30): Iconic Double Red Rings (#c92a22 outer ring, cream gap, #c92a22 inner ring/dot)
  for (const node of COMMERCIAL_PORTS) {
    const { cx, cy } = mapToCanvas(node.x, node.y);
    const rOuter = 17.5 * s;
    const rInner = 7.6 * s;

    // Cream paper knockout disc with crisp outer sepia hairline
    colorCtx.fillStyle = '#efe4cb';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rOuter + 2.4 * s, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.strokeStyle = 'rgba(42, 22, 18, 0.55)';
    colorCtx.lineWidth = 1.2 * s;
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rOuter + 0.6 * s, 0, Math.PI * 2);
    colorCtx.stroke();

    // Outer crimson ring
    colorCtx.strokeStyle = '#c92a22';
    colorCtx.lineWidth = 4.2 * s;
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rOuter - 2.1 * s, 0, Math.PI * 2);
    colorCtx.stroke();

    // Inner crimson ring/dot with tiny cream eyelet
    colorCtx.fillStyle = '#c92a22';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, rInner, 0, Math.PI * 2);
    colorCtx.fill();

    colorCtx.fillStyle = '#efe4cb';
    colorCtx.beginPath();
    colorCtx.arc(cx, cy, 2.3 * s, 0, Math.PI * 2);
    colorCtx.fill();

    bumpCtx.strokeStyle = 'rgb(145, 145, 145)';
    bumpCtx.lineWidth = 4 * s;
    bumpCtx.beginPath();
    bumpCtx.arc(cx, cy, rOuter - 2 * s, 0, Math.PI * 2);
    bumpCtx.stroke();
  }

  // 6. Non-Overlapping Dark-Ink Labels for Ports, Canals, and Auxiliary Ports
  const labeledNodes: Array<{
    node: MaritimeNode;
    label: string;
    font: string;
    fontHeight: number;
    color: string;
  }> = [
    ...COMMERCIAL_PORTS.map((node) => ({
      node,
      label: getNodeDisplayName(node, useClassicNames),
      font: `700 ${Math.max(5, 20.5 * s)}px Georgia, "Times New Roman", serif`,
      fontHeight: 21 * s,
      color: '#1b1d22',
    })),
    ...CANALS.map((node) => ({
      node,
      label: node.id === 'panama_canal' ? 'PANAMA' : 'SUEZ',
      font: `800 ${Math.max(5, 18.5 * s)}px "Trebuchet MS", Helvetica, sans-serif`,
      fontHeight: 19 * s,
      color: '#5a3406',
    })),
    ...AUXILIARY_PORTS.map((node) => ({
      node,
      label: getNodeDisplayName(node, useClassicNames),
      font: `italic 700 ${Math.max(5, 17.5 * s)}px Georgia, "Times New Roman", serif`,
      fontHeight: 18 * s,
      color: '#114544',
    })),
  ];

  const candidateOffsets: ReadonlyArray<PreferredOffset> = [
    { dx: 1.05, dy: -0.35, align: 'left' },
    { dx: -1.05, dy: -0.35, align: 'right' },
    { dx: 1.05, dy: 0.45, align: 'left' },
    { dx: -1.05, dy: 0.45, align: 'right' },
    { dx: 0, dy: -1.2, align: 'center' },
    { dx: 0, dy: 1.25, align: 'center' },
    { dx: 1.12, dy: 0, align: 'left' },
    { dx: -1.12, dy: 0, align: 'right' },
    { dx: 0.85, dy: -1.05, align: 'left' },
    { dx: -0.85, dy: -1.05, align: 'right' },
    { dx: 0.85, dy: 1.1, align: 'left' },
    { dx: -0.85, dy: 1.1, align: 'right' },
  ];

  colorCtx.save();
  colorCtx.lineJoin = 'round';
  colorCtx.textBaseline = 'middle';

  for (const item of labeledNodes) {
    const { cx, cy } = mapToCanvas(item.node.x, item.node.y);
    colorCtx.font = item.font;

    // Estimate width reliably even when jsdom lacks font metrics (measureText returns 0 in headless jsdom)
    const measured = colorCtx.measureText(item.label).width;
    const textW =
      measured > 1 ? measured : item.label.length * item.fontHeight * 0.56;
    const textH = item.fontHeight;
    const distUnit = 22.5 * s;

    const preferred = PREFERRED_PORT_LABEL_OFFSETS[item.node.id];
    const trials = preferred ? [preferred, ...candidateOffsets] : candidateOffsets;

    let chosenAnchorX = cx + distUnit;
    let chosenAnchorY = cy - distUnit * 0.35;
    let chosenAlign: CanvasTextAlign = 'left';
    let chosenBox: LabelBox | null = null;
    let bestCollisions = Number.POSITIVE_INFINITY;

    for (let idx = 0; idx < trials.length; idx++) {
      const trial = trials[idx];
      const radiusScale = idx === 0 && preferred ? 1.0 : 1.0 + Math.floor(idx / 6) * 0.22;
      const ax = cx + trial.dx * distUnit * radiusScale;
      const ay = cy + trial.dy * distUnit * radiusScale;

      const x0 =
        trial.align === 'left'
          ? ax
          : trial.align === 'right'
            ? ax - textW
            : ax - textW * 0.5;
      const x1 = x0 + textW;
      const y0 = ay - textH * 0.52;
      const y1 = ay + textH * 0.52;

      const pad = 2.5 * s;
      const candidateBox: LabelBox = {
        x0: x0 - pad,
        y0: y0 - pad,
        x1: x1 + pad,
        y1: y1 + pad,
      };

      let penalty = 0;
      if (
        candidateBox.x0 < mapBounds.x0 ||
        candidateBox.x1 > mapBounds.x1 ||
        candidateBox.y0 < mapBounds.y0 ||
        candidateBox.y1 > mapBounds.y1
      ) {
        penalty += 100;
      }

      for (const existing of occupiedBoxes) {
        if (boxesOverlap(candidateBox, existing)) {
          penalty += 1;
        }
      }

      if (penalty < bestCollisions) {
        bestCollisions = penalty;
        chosenAnchorX = ax;
        chosenAnchorY = ay;
        chosenAlign = trial.align;
        chosenBox = candidateBox;
        if (penalty === 0) break;
      }
    }

    if (chosenBox) {
      occupiedBoxes.push(chosenBox);
    }

    colorCtx.textAlign = chosenAlign;
    // Soft warm paper halo behind ink letters so coastlines/graticules never muddy legibility
    colorCtx.strokeStyle = 'rgba(239, 228, 203, 0.90)';
    colorCtx.lineWidth = 5.2 * s;
    colorCtx.strokeText(item.label, chosenAnchorX, chosenAnchorY);

    colorCtx.fillStyle = item.color;
    colorCtx.fillText(item.label, chosenAnchorX, chosenAnchorY);
  }

  colorCtx.restore();
}

function drawCartographicNeatlineFrame(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  mapToCanvas: (mx: number, my: number) => { cx: number; cy: number },
  mapLeft: number,
  mapRight: number,
  mapTop: number,
  mapBottom: number,
  s: number,
): void {
  const barThickness = 11.5 * s;
  const mapW = mapRight - mapLeft;
  const mapH = mapBottom - mapTop;

  colorCtx.save();

  // Alternating black/cream longitude degree scale bars along top & bottom neatlines (every 10°, 36 segments)
  for (let i = 0; i < 36; i++) {
    const lon0 = -180 + i * 10;
    const lon1 = lon0 + 10;
    const x0 = i === 0 ? mapLeft : mapToCanvas(projectGeoToMap(lon0, 0)[0], 0).cx;
    const x1 = i === 35 ? mapRight : mapToCanvas(projectGeoToMap(lon1, 0)[0], 0).cx;
    colorCtx.fillStyle = i % 2 === 0 ? '#241f1a' : '#efe4cb';
    colorCtx.fillRect(x0, mapTop - barThickness, x1 - x0, barThickness);
    colorCtx.fillRect(x0, mapBottom, x1 - x0, barThickness);
  }

  // Alternating black/cream latitude degree scale bars along left & right neatlines (every 10°)
  const latStops = [78, 70, 60, 50, 40, 30, 20, 10, 0, -10, -20, -30, -40, -50, -62];
  for (let i = 0; i < latStops.length - 1; i++) {
    const y0 =
      i === 0 ? mapTop : mapToCanvas(0, projectGeoToMap(0, latStops[i])[1]).cy;
    const y1 =
      i === latStops.length - 2
        ? mapBottom
        : mapToCanvas(0, projectGeoToMap(0, latStops[i + 1])[1]).cy;
    colorCtx.fillStyle = i % 2 === 0 ? '#241f1a' : '#efe4cb';
    colorCtx.fillRect(mapLeft - barThickness, y0, barThickness, y1 - y0);
    colorCtx.fillRect(mapRight, y0, barThickness, y1 - y0);
  }

  // Corner rosette squares
  colorCtx.fillStyle = '#a9211b';
  for (const cx of [mapLeft - barThickness, mapRight]) {
    for (const cy of [mapTop - barThickness, mapBottom]) {
      colorCtx.fillRect(cx, cy, barThickness, barThickness);
    }
  }

  // Crisp inner and outer neatline strokes
  colorCtx.strokeStyle = '#1b1814';
  colorCtx.lineWidth = 2.2 * s;
  colorCtx.strokeRect(mapLeft, mapTop, mapW, mapH);

  colorCtx.lineWidth = 2.6 * s;
  colorCtx.strokeRect(
    mapLeft - barThickness,
    mapTop - barThickness,
    mapW + barThickness * 2,
    mapH + barThickness * 2,
  );

  colorCtx.restore();

  bumpCtx.strokeStyle = 'rgb(140, 140, 140)';
  bumpCtx.lineWidth = 3 * s;
  bumpCtx.strokeRect(
    mapLeft - barThickness,
    mapTop - barThickness,
    mapW + barThickness * 2,
    mapH + barThickness * 2,
  );
}

function drawBottomPortCertificateMatrix(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  worldToCanvasX: (wx: number) => number,
  worldToCanvasY: (wz: number) => number,
  useClassicNames: boolean,
  s: number,
): void {
  const cols = 15;
  const rows = 2;

  const xStart = worldToCanvasX(-13.88);
  const xEnd = worldToCanvasX(13.88);
  const yStart = worldToCanvasY(6.72);
  const yEnd = worldToCanvasY(8.42);

  const totalW = xEnd - xStart;
  const totalH = yEnd - yStart;
  const gapX = 10 * s;
  const gapY = 12 * s;
  const cellW = (totalW - gapX * (cols - 1)) / cols;
  const cellH = (totalH - gapY * (rows - 1)) / rows;

  colorCtx.save();

  for (let idx = 0; idx < COMMERCIAL_PORTS.length; idx++) {
    const port = COMMERCIAL_PORTS[idx];
    const row = Math.floor(idx / cols);
    const col = idx % cols;

    const x = xStart + col * (cellW + gapX);
    const y = yStart + row * (cellH + gapY);

    const tariff = port.tariff ?? 1000;
    const stampColor =
      tariff === 3000 ? '#a9211b' : tariff === 2000 ? '#1b5079' : '#2f5d3a';
    const washColor =
      tariff === 3000
        ? 'rgba(169, 33, 27, 0.055)'
        : tariff === 2000
          ? 'rgba(27, 80, 121, 0.055)'
          : 'rgba(47, 93, 58, 0.055)';

    // Slot paper tint & outer ruled ink box
    colorCtx.fillStyle = washColor;
    colorCtx.fillRect(x, y, cellW, cellH);

    colorCtx.strokeStyle = '#2d2822';
    colorCtx.lineWidth = 1.9 * s;
    colorCtx.strokeRect(x, y, cellW, cellH);

    // Light ruled corner marks where physical cargo certificate cards sit
    const inset = 6.5 * s;
    const markLen = 11 * s;
    colorCtx.strokeStyle = 'rgba(45, 40, 34, 0.55)';
    colorCtx.lineWidth = 1.3 * s;
    colorCtx.beginPath();
    // Top-left L
    colorCtx.moveTo(x + inset, y + inset + markLen);
    colorCtx.lineTo(x + inset, y + inset);
    colorCtx.lineTo(x + inset + markLen, y + inset);
    // Top-right L
    colorCtx.moveTo(x + cellW - inset - markLen, y + inset);
    colorCtx.lineTo(x + cellW - inset, y + inset);
    colorCtx.lineTo(x + cellW - inset, y + inset + markLen);
    // Bottom-left L
    colorCtx.moveTo(x + inset, y + cellH - inset - markLen);
    colorCtx.lineTo(x + inset, y + cellH - inset);
    colorCtx.lineTo(x + inset + markLen, y + cellH - inset);
    // Bottom-right L
    colorCtx.moveTo(x + cellW - inset - markLen, y + cellH - inset);
    colorCtx.lineTo(x + cellW - inset, y + cellH - inset);
    colorCtx.lineTo(x + cellW - inset, y + cellH - inset - markLen);
    colorCtx.stroke();

    // Port display name
    const portName = getNodeDisplayName(port, useClassicNames);
    colorCtx.fillStyle = '#182028';
    colorCtx.font = `700 ${Math.max(4, 17.5 * s)}px Georgia, "Times New Roman", serif`;
    colorCtx.textAlign = 'center';
    colorCtx.textBaseline = 'middle';
    colorCtx.fillText(portName, x + cellW * 0.5, y + cellH * 0.32, cellW - 22 * s);

    // Country sub-caption
    if (port.country) {
      colorCtx.fillStyle = 'rgba(46, 42, 35, 0.72)';
      colorCtx.font = `italic ${Math.max(3, 11.5 * s)}px Georgia, serif`;
      colorCtx.fillText(port.country, x + cellW * 0.5, y + cellH * 0.53, cellW - 24 * s);
    }

    // Vintage boxed tariff stamp (3000 / 2000 / 1000)
    const stampW = cellW * 0.56;
    const stampH = cellH * 0.25;
    const stampX = x + (cellW - stampW) * 0.5;
    const stampY = y + cellH * 0.67;

    colorCtx.fillStyle = 'rgba(239, 228, 203, 0.85)';
    colorCtx.fillRect(stampX, stampY, stampW, stampH);
    colorCtx.strokeStyle = stampColor;
    colorCtx.lineWidth = 1.4 * s;
    colorCtx.strokeRect(stampX, stampY, stampW, stampH);

    colorCtx.fillStyle = stampColor;
    colorCtx.font = `800 ${Math.max(4, 14 * s)}px "Trebuchet MS", Helvetica, sans-serif`;
    colorCtx.fillText(
      `${tariff} C.U.`,
      x + cellW * 0.5,
      stampY + stampH * 0.53,
      stampW - 8 * s,
    );

    // Bump rule trace
    bumpCtx.strokeStyle = 'rgb(135, 135, 135)';
    bumpCtx.lineWidth = 1.6 * s;
    bumpCtx.strokeRect(x, y, cellW, cellH);
  }

  colorCtx.restore();
}

function drawFoldCreases(
  colorCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  s: number,
): void {
  const verticalFolds: ReadonlyArray<{ frac: number; ridge: boolean }> = [
    { frac: 0.25, ridge: false },
    { frac: 0.5, ridge: true },
    { frac: 0.75, ridge: false },
  ];
  const horizontalFoldY = height * 0.5;

  const bandHalf = Math.max(3, 22 * s);
  const bumpHalf = Math.max(4, 30 * s);

  colorCtx.save();

  // 3 Vertical accordion fold creases (25%, 50%, 75%)
  for (const fold of verticalFolds) {
    const fx = width * fold.frac;

    const cGrad = colorCtx.createLinearGradient(fx - bandHalf, 0, fx + bandHalf, 0);
    cGrad.addColorStop(0, 'rgba(92, 73, 46, 0)');
    cGrad.addColorStop(0.38, 'rgba(92, 73, 46, 0.095)');
    cGrad.addColorStop(0.5, 'rgba(255, 250, 238, 0.26)');
    cGrad.addColorStop(0.62, 'rgba(92, 73, 46, 0.11)');
    cGrad.addColorStop(1, 'rgba(92, 73, 46, 0)');
    colorCtx.fillStyle = cGrad;
    colorCtx.fillRect(fx - bandHalf, 0, bandHalf * 2, height);

    // Faint white worn paper fiber line right along the fold spine
    colorCtx.strokeStyle = 'rgba(250, 244, 230, 0.34)';
    colorCtx.lineWidth = Math.max(0.8, 1.4 * s);
    colorCtx.beginPath();
    colorCtx.moveTo(fx, 0);
    colorCtx.lineTo(fx, height);
    colorCtx.stroke();

    // Strong bump relief gradient so tabletop lamp rakes across creases
    const peak = fold.ridge ? 236 : 26;
    const shoulder = fold.ridge ? 102 : 154;
    const bGrad = bumpCtx.createLinearGradient(fx - bumpHalf, 0, fx + bumpHalf, 0);
    bGrad.addColorStop(0, 'rgba(128, 128, 128, 0)');
    bGrad.addColorStop(0.28, `rgba(${shoulder}, ${shoulder}, ${shoulder}, 0.55)`);
    bGrad.addColorStop(0.5, `rgba(${peak}, ${peak}, ${peak}, 0.92)`);
    bGrad.addColorStop(0.72, `rgba(${shoulder}, ${shoulder}, ${shoulder}, 0.55)`);
    bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bumpCtx.fillStyle = bGrad;
    bumpCtx.fillRect(fx - bumpHalf, 0, bumpHalf * 2, height);
  }

  // 1 Horizontal center fold crease (50% down the paper)
  {
    const cGrad = colorCtx.createLinearGradient(
      0,
      horizontalFoldY - bandHalf,
      0,
      horizontalFoldY + bandHalf,
    );
    cGrad.addColorStop(0, 'rgba(92, 73, 46, 0)');
    cGrad.addColorStop(0.38, 'rgba(92, 73, 46, 0.095)');
    cGrad.addColorStop(0.5, 'rgba(255, 250, 238, 0.28)');
    cGrad.addColorStop(0.62, 'rgba(92, 73, 46, 0.115)');
    cGrad.addColorStop(1, 'rgba(92, 73, 46, 0)');
    colorCtx.fillStyle = cGrad;
    colorCtx.fillRect(0, horizontalFoldY - bandHalf, width, bandHalf * 2);

    colorCtx.strokeStyle = 'rgba(250, 244, 230, 0.36)';
    colorCtx.lineWidth = Math.max(0.8, 1.5 * s);
    colorCtx.beginPath();
    colorCtx.moveTo(0, horizontalFoldY);
    colorCtx.lineTo(width, horizontalFoldY);
    colorCtx.stroke();

    const bGrad = bumpCtx.createLinearGradient(
      0,
      horizontalFoldY - bumpHalf,
      0,
      horizontalFoldY + bumpHalf,
    );
    bGrad.addColorStop(0, 'rgba(128, 128, 128, 0)');
    bGrad.addColorStop(0.28, 'rgba(104, 104, 104, 0.55)');
    bGrad.addColorStop(0.5, 'rgba(234, 234, 234, 0.90)');
    bGrad.addColorStop(0.72, 'rgba(104, 104, 104, 0.55)');
    bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bumpCtx.fillStyle = bGrad;
    bumpCtx.fillRect(0, horizontalFoldY - bumpHalf, width, bumpHalf * 2);
  }

  // Authentic paper corner-pinch wear diamonds where vertical and horizontal creases intersect
  for (const fold of verticalFolds) {
    const ix = width * fold.frac;
    const iy = horizontalFoldY;
    const r = Math.max(3, 18 * s);
    const pinch = colorCtx.createRadialGradient(ix, iy, 0, ix, iy, r);
    pinch.addColorStop(0, 'rgba(252, 247, 235, 0.42)');
    pinch.addColorStop(0.55, 'rgba(120, 96, 62, 0.10)');
    pinch.addColorStop(1, 'rgba(120, 96, 62, 0)');
    colorCtx.fillStyle = pinch;
    colorCtx.beginPath();
    colorCtx.arc(ix, iy, r, 0, Math.PI * 2);
    colorCtx.fill();
  }

  colorCtx.restore();
}

/**
 * Builds the 3D unfolded printed paper board mesh geometry (`28.4 × 17.2` world units,
 * lying flat in the XZ plane) with subtle physical vertex Y-displacement (`±0.022` world units)
 * along the 4 × 2 poster fold lines (`x = -7.1, 0, +7.1`, `z = 0`) and gentle corner rest curl.
 */
export function createPaperBoardGeometry(
  widthSegments = 96,
  depthSegments = 64,
): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(
    PAPER_WORLD_WIDTH,
    PAPER_WORLD_DEPTH,
    widthSegments,
    depthSegments,
  );
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const halfW = PAPER_WORLD_WIDTH * 0.5; // 14.2
  const halfD = PAPER_WORLD_DEPTH * 0.5; // 8.6
  const quarterW = PAPER_WORLD_WIDTH * 0.25; // 7.1

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // 3 vertical accordion fold creases at x = -7.1 (valley), x = 0 (tent ridge), x = +7.1 (valley)
    const foldLeft = -0.016 * Math.exp(-(((x + quarterW) / 0.32) ** 2));
    const foldCenter = 0.020 * Math.exp(-((x / 0.34) ** 2));
    const foldRight = -0.016 * Math.exp(-(((x - quarterW) / 0.32) ** 2));

    // 1 horizontal center tent crease at z = 0
    const foldHoriz = 0.018 * Math.exp(-((z / 0.32) ** 2));

    // Gentle natural poster panel rest wave + slight outer corner lift
    const nx = x / halfW;
    const nz = z / halfD;
    const panelWave =
      0.0035 * Math.cos((x / quarterW) * Math.PI) * Math.cos(nz * Math.PI);
    const cornerCurl = 0.007 * (nx * nx) * (nz * nz);

    const rawY =
      foldLeft + foldCenter + foldRight + foldHoriz * 0.85 + panelWave + cornerCurl;
    const clampedY = Math.max(-0.022, Math.min(0.022, rawY));
    pos.setY(i, clampedY);
  }

  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  return geom;
}
