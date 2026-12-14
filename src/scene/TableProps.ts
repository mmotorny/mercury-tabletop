import * as THREE from 'three';
import {
  BOARD_SURFACE_Y,
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
  TABLE_SURFACE_Y,
} from '../types/tabletop3d';

export interface TabletopEnvironment {
  group: THREE.Group;
  compassGroup: THREE.Group;
  namesStampGroup: THREE.Group;
}

interface WalnutWoodMaps {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

interface ColorAndRoughnessMaps {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

interface WoodPoreSample {
  x: number;
  y: number;
  len: number;
  depth: number;
}

function configureTiledWalnutTexture(
  texture: THREE.CanvasTexture,
  isColor: boolean,
): THREE.CanvasTexture {
  if (isColor) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = 8;
  return texture;
}

/**
 * Co-generates matching 1024x512 tileable American Black Walnut PBR textures:
 * - `colorMap` (sRGB): Multi-plank walnut heartwood grain, open dark pores, and plank seams
 * - `roughnessMap`: Smooth satin heartwood (~0.28-0.36) vs rougher open pores & seams (~0.58-0.72)
 * - `normalMap`: Tangent-space RGB normal map (#8080ff fallback) encoding V-grooves & wood pores
 * - `aoMap`: Plank-seam and deep pore ambient occlusion
 */
function createWalnutWoodMaps(): WalnutWoodMaps {
  const width = 1024;
  const height = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const colorCtx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d');

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = width;
  aoCanvas.height = height;
  const aoCtx = aoCanvas.getContext('2d');

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = width;
  normalCanvas.height = height;
  const normalCtx = normalCanvas.getContext('2d');

  // Always fill neutral tangent-space normal (#8080ff) first as a safe fallback
  if (normalCtx) {
    normalCtx.fillStyle = '#8080ff';
    normalCtx.fillRect(0, 0, width, height);
  }

  const plankCount = 8;
  const plankH = height / plankCount; // 64 px per plank (divides 512 cleanly for seamless Y tiling)
  const buttJointX: readonly number[] = [312, 784, 148, 620, 916, 428, 224, 692];
  const plankBaseColors: readonly string[] = [
    '#3e2316',
    '#4a2a1b',
    '#371f13',
    '#452718',
    '#3b2115',
    '#4d2c1d',
    '#392014',
    '#432517',
  ];
  const plankRoughBase: readonly number[] = [80, 76, 86, 78, 84, 74, 88, 80]; // ~0.29 - 0.345

  // Deterministic co-registered wood pores shared across color, roughness, AO, and height/normal
  const pores: WoodPoreSample[] = [];
  for (let p = 0; p < plankCount; p += 1) {
    const y0 = p * plankH;
    for (let i = 0; i < 68; i += 1) {
      const seed = p * 97 + i * 31;
      const px = (seed * 173 + p * 53) % width;
      const py = y0 + 5 + ((seed * 43 + i * 19) % (plankH - 10));
      const len = 6 + (seed % 11);
      const depth = 0.55 + ((seed * 7) % 5) * 0.11;
      pores.push({ x: px, y: py, len, depth });
    }
  }

  if (colorCtx) {
    colorCtx.fillStyle = '#3d2215';
    colorCtx.fillRect(0, 0, width, height);
  }
  if (roughCtx) {
    roughCtx.fillStyle = 'rgb(82, 82, 82)'; // ~0.32 satin heartwood baseline
    roughCtx.fillRect(0, 0, width, height);
  }
  if (aoCtx) {
    aoCtx.fillStyle = '#ffffff';
    aoCtx.fillRect(0, 0, width, height);
  }

  const twoPiOverW = (Math.PI * 2) / width;

  for (let p = 0; p < plankCount; p += 1) {
    const y0 = p * plankH;
    const jointX = buttJointX[p] ?? 512;

    if (colorCtx) {
      colorCtx.fillStyle = plankBaseColors[p] ?? '#3f2417';
      colorCtx.fillRect(0, y0, width, plankH);

      // Subtle warm sapwood/heartwood modulation across plank width (periodic in X)
      const bandGrad = colorCtx.createLinearGradient(0, y0, 0, y0 + plankH);
      bandGrad.addColorStop(0, 'rgba(20, 9, 4, 0.14)');
      bandGrad.addColorStop(0.25, 'rgba(255, 206, 162, 0.04)');
      bandGrad.addColorStop(0.55, 'rgba(120, 66, 36, 0.06)');
      bandGrad.addColorStop(1, 'rgba(18, 8, 4, 0.16)');
      colorCtx.fillStyle = bandGrad;
      colorCtx.fillRect(0, y0, width, plankH);
    }

    if (roughCtx) {
      const rVal = plankRoughBase[p] ?? 80;
      roughCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
      roughCtx.fillRect(0, y0, width, plankH);
    }

    // Periodic organic grain fibers (integer harmonic frequencies so x=0 and x=1024 join seamlessly)
    for (let g = 0; g < 36; g += 1) {
      const gy = y0 + ((g + 0.5) / 36) * plankH;
      const amp = 1.4 + ((p * 11 + g * 7) % 5) * 0.62;
      const harmonic = 1 + ((g * 3 + p * 2) % 4); // 1..4 full cycles per 1024px
      const freq = harmonic * twoPiOverW;
      const phase = ((p * 2.3 + g * 0.67) % 1) * Math.PI * 2;
      const isDarkVein = g % 3 === 0;
      const lineW = g % 5 === 0 ? 1.65 : 0.95;

      if (colorCtx) {
        colorCtx.beginPath();
        for (let x = 0; x <= width; x += 32) {
          const wy = gy + Math.sin(x * freq + phase) * amp;
          if (x === 0) colorCtx.moveTo(x, wy);
          else colorCtx.lineTo(x, wy);
        }
        colorCtx.strokeStyle = isDarkVein
          ? 'rgba(20, 8, 3, 0.25)'
          : 'rgba(168, 108, 68, 0.10)';
        colorCtx.lineWidth = lineW;
        colorCtx.stroke();
      }

      if (roughCtx) {
        roughCtx.beginPath();
        for (let x = 0; x <= width; x += 32) {
          const wy = gy + Math.sin(x * freq + phase) * amp;
          if (x === 0) roughCtx.moveTo(x, wy);
          else roughCtx.lineTo(x, wy);
        }
        // Darker earlywood veins are slightly rougher (~0.43), dense latewood slightly smoother (~0.28)
        roughCtx.strokeStyle = isDarkVein
          ? 'rgba(116, 116, 116, 0.36)'
          : 'rgba(68, 68, 68, 0.28)';
        roughCtx.lineWidth = lineW;
        roughCtx.stroke();
      }
    }

    // Horizontal V-groove plank seam & staggered vertical butt joint
    if (colorCtx) {
      colorCtx.fillStyle = 'rgba(12, 5, 2, 0.52)';
      colorCtx.fillRect(0, y0, width, 2);
      colorCtx.fillStyle = 'rgba(128, 78, 48, 0.14)';
      colorCtx.fillRect(0, y0 + 2, width, 1.2);

      colorCtx.fillStyle = 'rgba(14, 6, 2, 0.44)';
      colorCtx.fillRect(jointX, y0, 2, plankH);
    }

    if (roughCtx) {
      // Seams are unpolished matte recesses (~0.66 - 0.72 -> byte 168 - 184)
      roughCtx.fillStyle = 'rgb(178, 178, 178)';
      roughCtx.fillRect(0, y0, width, 2.5);
      roughCtx.fillStyle = 'rgba(156, 156, 156, 0.55)';
      roughCtx.fillRect(0, y0 + 2.5, width, 2);

      roughCtx.fillStyle = 'rgb(172, 172, 172)';
      roughCtx.fillRect(jointX, y0, 2.2, plankH);
    }

    if (aoCtx) {
      // Soft plank-seam ambient occlusion trough (wrapping across top/bottom edge)
      aoCtx.fillStyle = 'rgba(88, 88, 88, 0.65)';
      aoCtx.fillRect(0, y0 - 1, width, 4.5);
      aoCtx.fillStyle = 'rgb(96, 96, 96)';
      aoCtx.fillRect(0, y0, width, 2);
      if (p === 0) {
        aoCtx.fillStyle = 'rgba(88, 88, 88, 0.65)';
        aoCtx.fillRect(0, height - 2, width, 2);
      }

      aoCtx.fillStyle = 'rgba(104, 104, 104, 0.75)';
      aoCtx.fillRect(jointX - 1, y0, 4, plankH);
    }
  }

  // Co-stamp open dark walnut vessel pores into color, roughness, and AO canvases
  for (const pore of pores) {
    const drawWrappedPore = (
      ctx: CanvasRenderingContext2D,
      style: string,
      hPx: number,
    ) => {
      ctx.fillStyle = style;
      ctx.fillRect(pore.x, pore.y, pore.len, hPx);
      if (pore.x + pore.len > width) {
        ctx.fillRect(0, pore.y, pore.x + pore.len - width, hPx);
      }
    };

    if (colorCtx) {
      drawWrappedPore(colorCtx, 'rgba(16, 7, 3, 0.42)', 1.4);
    }
    if (roughCtx) {
      // Open wood pores interrupt lacquer smoothness (~0.60 - 0.70 -> byte 154 - 178)
      const rByte = Math.round(154 + pore.depth * 24);
      drawWrappedPore(roughCtx, `rgb(${rByte}, ${rByte}, ${rByte})`, 1.6);
    }
    if (aoCtx) {
      drawWrappedPore(aoCtx, 'rgba(176, 176, 176, 0.55)', 1.4);
    }
  }

  // Synthesize tangent-space RGB normal map from a tileable heightfield if ImageData is supported
  if (
    normalCtx &&
    typeof normalCtx.getImageData === 'function' &&
    typeof normalCtx.putImageData === 'function'
  ) {
    try {
      const imgData = normalCtx.getImageData(0, 0, width, height);
      if (imgData && imgData.data && imgData.data.length === width * height * 4) {
        const heightField = new Float32Array(width * height);

        // Precompute periodic X wave tables for fast heightfield generation
        const wave1 = new Float32Array(width);
        const wave2 = new Float32Array(width);
        for (let x = 0; x < width; x += 1) {
          wave1[x] = Math.sin(x * twoPiOverW * 2);
          wave2[x] = Math.cos(x * twoPiOverW * 5);
        }

        for (let y = 0; y < height; y += 1) {
          const plankIdx = Math.min(plankCount - 1, Math.floor(y / plankH));
          const localY = y - plankIdx * plankH;
          const distToHSeam = Math.min(localY, plankH - localY);
          // Crisp V-groove depression along horizontal plank seams
          const seamGroove =
            distToHSeam < 3.0 ? -0.85 * (1 - distToHSeam / 3.0) : 0;
          const jointX = buttJointX[plankIdx] ?? 512;
          const rowOffset = y * width;

          for (let x = 0; x < width; x += 1) {
            const rawDx = Math.abs(x - jointX);
            const distToVJoint = Math.min(rawDx, width - rawDx);
            const buttGroove =
              distToVJoint < 2.5 ? -0.68 * (1 - distToVJoint / 2.5) : 0;

            // Fine undulating wood-fiber micro-relief
            const grainPhase = localY * 0.52 + plankIdx * 1.7 + (wave1[x] ?? 0) * 1.4;
            const fiberRelief =
              Math.sin(grainPhase) * 0.08 +
              Math.sin(grainPhase * 2.3 + (wave2[x] ?? 0) * 0.9) * 0.04;

            heightField[rowOffset + x] = seamGroove + buttGroove + fiberRelief;
          }
        }

        // Stamp recessed open pores into heightfield (wrapping X seamlessly)
        for (const pore of pores) {
          const py0 = Math.max(0, Math.min(height - 1, Math.round(pore.y)));
          const py1 = (py0 + 1) % height;
          const lenInt = Math.max(2, Math.round(pore.len));
          for (let dx = 0; dx < lenInt; dx += 1) {
            const wx = (Math.round(pore.x) + dx) % width;
            const taper = Math.sin(((dx + 0.5) / lenInt) * Math.PI);
            const dip = -0.52 * pore.depth * taper;
            heightField[py0 * width + wx] += dip;
            heightField[py1 * width + wx] += dip * 0.45;
          }
        }

        const out = imgData.data;
        const normalStrength = 2.15;
        for (let y = 0; y < height; y += 1) {
          const yPrev = ((y - 1 + height) % height) * width;
          const yCurr = y * width;
          const yNext = ((y + 1) % height) * width;

          for (let x = 0; x < width; x += 1) {
            const xPrev = (x - 1 + width) % width;
            const xNext = (x + 1) % width;

            const dhDu =
              (heightField[yCurr + xNext] ?? 0) - (heightField[yCurr + xPrev] ?? 0);
            // Canvas Y increases downward while UV V increases upward (flipY = true)
            const dhDv =
              (heightField[yPrev + x] ?? 0) - (heightField[yNext + x] ?? 0);

            const nx = -dhDu * normalStrength;
            const ny = -dhDv * normalStrength;
            const nz = 1.0;
            const invLen = 1 / Math.hypot(nx, ny, nz);

            const idx = (yCurr + x) * 4;
            out[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
            out[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
            out[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
            out[idx + 3] = 255;
          }
        }

        normalCtx.putImageData(imgData, 0, 0);
      }
    } catch {
      // Keep neutral #8080ff fallback already filled on normalCanvas
    }
  }

  return {
    colorMap: configureTiledWalnutTexture(
      new THREE.CanvasTexture(colorCanvas),
      true,
    ),
    roughnessMap: configureTiledWalnutTexture(
      new THREE.CanvasTexture(roughCanvas),
      false,
    ),
    normalMap: configureTiledWalnutTexture(
      new THREE.CanvasTexture(normalCanvas),
      false,
    ),
    aoMap: configureTiledWalnutTexture(new THREE.CanvasTexture(aoCanvas), false),
  };
}

/**
 * Generates a subtle unbleached kraft cellulose fiber texture for the 1990 triangular tube.
 */
function createKraftCardboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#e8d7be';
    ctx.fillRect(0, 0, 512, 256);

    // Diagonal spiral-wound cardboard seam lines
    ctx.strokeStyle = 'rgba(92, 62, 32, 0.11)';
    ctx.lineWidth = 2;
    for (let sx = -256; sx < 768; sx += 170) {
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx + 150, 256);
      ctx.stroke();
    }

    // Raw cellulose pulp flecks
    for (let i = 0; i < 520; i += 1) {
      const x = (i * 137) % 512;
      const y = (i * 89) % 256;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(82, 54, 26, 0.16)' : 'rgba(255, 245, 224, 0.15)';
      ctx.fillRect(x, y, 3 + (i % 4), 1.3);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 1);
  texture.anisotropy = 4;
  return texture;
}

/**
 * Co-generates the 1990 triangular tube's printed vintage label `colorMap` and offset-ink `roughnessMap`
 * (matte raw kraft ~0.88, uncoated cream label stock ~0.76, satin offset-printed ink ~0.46-0.52).
 */
function createTubeLabelMaps(): ColorAndRoughnessMaps {
  const width = 1024;
  const height = 256;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext('2d');

  const lx = 150;
  const ly = 22;
  const lw = 724;
  const lh = 212;
  const cx = lx + 88;
  const cy = ly + lh * 0.5;

  if (ctx) {
    // Raw 1990 Soviet kraft cardboard base
    ctx.fillStyle = '#b99668';
    ctx.fillRect(0, 0, width, height);

    // Subtle cardboard fiber speckles
    for (let i = 0; i < 420; i += 1) {
      const x = (i * 173) % width;
      const y = (i * 97) % height;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(72, 48, 24, 0.14)' : 'rgba(245, 226, 194, 0.12)';
      ctx.fillRect(x, y, 4, 1.5);
    }

    // Glued offset-printed vintage cream paper label in the center of the tube
    ctx.fillStyle = '#efe4c8';
    ctx.fillRect(lx, ly, lw, lh);

    // Double crimson & navy maritime border
    ctx.strokeStyle = '#1c3b5e';
    ctx.lineWidth = 6;
    ctx.strokeRect(lx + 10, ly + 10, lw - 20, lh - 20);

    ctx.strokeStyle = '#b92b22';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(lx + 18, ly + 18, lw - 36, lh - 36);

    // Left nautical anchor/compass medallion
    ctx.beginPath();
    ctx.arc(cx, cy, 46, 0, Math.PI * 2);
    ctx.fillStyle = '#1c3b5e';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.strokeStyle = '#e5b95c';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 4-point compass star in medallion
    ctx.fillStyle = '#efe4c8';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 32);
    ctx.lineTo(cx + 8, cy - 8);
    ctx.lineTo(cx + 32, cy);
    ctx.lineTo(cx + 8, cy + 8);
    ctx.lineTo(cx, cy + 32);
    ctx.lineTo(cx - 8, cy + 8);
    ctx.lineTo(cx - 32, cy);
    ctx.lineTo(cx - 8, cy - 8);
    ctx.closePath();
    ctx.fill();

    // Vintage 1990 bilingual title typography
    ctx.fillStyle = '#b92b22';
    ctx.font = 'bold 46px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('МЕРКУРИЙ • MERCURY', lx + 156, ly + 78);

    ctx.fillStyle = '#18324f';
    ctx.font = 'bold 22px "Trebuchet MS", Arial, sans-serif';
    ctx.fillText('SHIPPING LINES OF THE WORLD • 1990 EDITION', lx + 158, ly + 128);

    ctx.fillStyle = '#5a4633';
    ctx.font = 'bold 17px "Courier New", monospace';
    ctx.fillText(
      '30 WORLD PORTS  •  120 FREIGHT CERTIFICATES  •  TRIANGULAR TUBE',
      lx + 158,
      ly + 166,
    );
  }

  if (rCtx) {
    // Raw kraft fiber surround (~0.88 roughness)
    rCtx.fillStyle = 'rgb(225, 225, 225)';
    rCtx.fillRect(0, 0, width, height);

    // Calendered vintage paper label stock (~0.75 roughness)
    rCtx.fillStyle = 'rgb(192, 192, 192)';
    rCtx.fillRect(lx, ly, lw, lh);

    // Subtle paper grain modulation on label stock
    for (let i = 0; i < 240; i += 1) {
      const gx = lx + ((i * 131) % lw);
      const gy = ly + ((i * 73) % lh);
      rCtx.fillStyle =
        i % 2 === 0 ? 'rgba(212, 212, 212, 0.35)' : 'rgba(174, 174, 174, 0.3)';
      rCtx.fillRect(gx, gy, 5, 1.5);
    }

    // Offset lithography ink deposits carry a smoother satin sheen (~0.46 - 0.52 roughness)
    const inkRough = 'rgb(120, 120, 120)';
    rCtx.strokeStyle = inkRough;
    rCtx.lineWidth = 6;
    rCtx.strokeRect(lx + 10, ly + 10, lw - 20, lh - 20);
    rCtx.lineWidth = 2.5;
    rCtx.strokeRect(lx + 18, ly + 18, lw - 36, lh - 36);

    rCtx.beginPath();
    rCtx.arc(cx, cy, 46, 0, Math.PI * 2);
    rCtx.fillStyle = inkRough;
    rCtx.fill();

    rCtx.fillStyle = inkRough;
    rCtx.textAlign = 'left';
    rCtx.textBaseline = 'middle';
    rCtx.font = 'bold 46px Georgia, "Times New Roman", serif';
    rCtx.fillText('МЕРКУРИЙ • MERCURY', lx + 156, ly + 78);

    rCtx.font = 'bold 22px "Trebuchet MS", Arial, sans-serif';
    rCtx.fillText('SHIPPING LINES OF THE WORLD • 1990 EDITION', lx + 158, ly + 128);

    rCtx.fillStyle = 'rgb(138, 138, 138)';
    rCtx.font = 'bold 17px "Courier New", monospace';
    rCtx.fillText(
      '30 WORLD PORTS  •  120 FREIGHT CERTIFICATES  •  TRIANGULAR TUBE',
      lx + 158,
      ly + 166,
    );
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 8;

  return { colorMap, roughnessMap };
}

/**
 * Procedural radial-brushed lathe-turned brass roughness map in the [0.18, 0.38] range
 * (grayscale bytes 46..97) for the mariner's compass housing, bezel, and needle cap.
 */
function createRadialBrushedBrassRoughnessTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size * 0.5;
    // Mid-satin brass baseline (~0.26 -> byte 66)
    ctx.fillStyle = 'rgb(66, 66, 66)';
    ctx.fillRect(0, 0, size, size);

    // Concentric lathe-turned micro-grooves spanning [0.18..0.38] (bytes 46..97)
    for (let r = 3; r < half * 1.42; r += 1.6) {
      const wave =
        Math.sin(r * 0.85) * 0.5 +
        Math.cos(r * 2.15) * 0.3 +
        Math.sin(r * 4.7) * 0.2;
      const byteVal = Math.max(46, Math.min(97, Math.round(69 + wave * 25)));
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgb(${byteVal}, ${byteVal}, ${byteVal})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // Subtle radial polish streaks for anisotropic specular breakup
    for (let i = 0; i < 96; i += 1) {
      const angle = (i / 96) * Math.PI * 2;
      const isBrightPolish = i % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(angle) * 6, half + Math.sin(angle) * 6);
      ctx.lineTo(
        half + Math.cos(angle) * half * 1.4,
        half + Math.sin(angle) * half * 1.4,
      );
      ctx.strokeStyle = isBrightPolish
        ? 'rgba(46, 46, 46, 0.16)'
        : 'rgba(96, 96, 96, 0.16)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function createCompassDialTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = 256;
    const cy = 256;

    const grad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 248);
    grad.addColorStop(0, '#fbf3dc');
    grad.addColorStop(0.82, '#e8d7b0');
    grad.addColorStop(1, '#bfa472');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 250, 0, Math.PI * 2);
    ctx.fill();

    // Degree tick ring
    ctx.strokeStyle = '#2a2219';
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const inner = deg % 30 === 0 ? 196 : deg % 15 === 0 ? 208 : 218;
      ctx.lineWidth = deg % 30 === 0 ? 3.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(rad) * inner, cy - Math.cos(rad) * inner);
      ctx.lineTo(cx + Math.sin(rad) * 232, cy - Math.cos(rad) * 232);
      ctx.stroke();
    }

    // Classic 8-point compass rose star
    for (let i = 0; i < 8; i += 1) {
      const rad = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? 142 : 98;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rad);
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(18, 0);
      ctx.lineTo(0, -14);
      ctx.closePath();
      ctx.fillStyle = i === 0 ? '#b92b22' : '#241d15';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-18, 0);
      ctx.lineTo(0, -14);
      ctx.closePath();
      ctx.fillStyle = i === 0 ? '#8c1d16' : '#8b734b';
      ctx.fill();
      ctx.restore();
    }

    // Cardinal letters N, E, S, W
    ctx.font = 'bold 46px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#b92b22';
    ctx.fillText('N', cx, cy - 166);
    ctx.fillStyle = '#231b13';
    ctx.fillText('E', cx + 166, cy + 2);
    ctx.fillText('S', cx, cy + 168);
    ctx.fillText('W', cx - 166, cy + 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Procedural fine rosewood/mahogany grain texture for the turned lacquered Era Stamp handle & block.
 */
function createRosewoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#4c1e14');
    grad.addColorStop(0.45, '#3b160e');
    grad.addColorStop(1, '#2b0f09');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 48; i += 1) {
      const y = (i / 48) * 256;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 256; x += 16) {
        ctx.lineTo(x, y + Math.sin(x * 0.04 + i * 0.6) * 2.4);
      }
      ctx.strokeStyle =
        i % 3 === 0 ? 'rgba(18, 5, 3, 0.38)' : 'rgba(130, 56, 36, 0.16)';
      ctx.lineWidth = i % 4 === 0 ? 1.8 : 1.0;
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Co-generates the brushed-brass Cartographer's Era Stamp plaque `colorMap` and `roughnessMap`.
 * Note: `roughnessMap` is normalized near [0.84..1.0] so scalar `roughness: 0.24` governs the
 * brushed brass flats while engraved ink-filled grooves read slightly more matte.
 */
function createEraPlaqueMaps(): ColorAndRoughnessMaps {
  const width = 512;
  const height = 320;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext('2d');

  const corners: ReadonlyArray<readonly [number, number]> = [
    [42, 42],
    [470, 42],
    [42, 278],
    [470, 278],
  ];

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#e5c16b');
    grad.addColorStop(0.5, '#cfa349');
    grad.addColorStop(1, '#a67c2e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Fine horizontal linear-brushed brass grain
    for (let y = 0; y < height; y += 2) {
      ctx.fillStyle =
        y % 4 === 0 ? 'rgba(255, 242, 200, 0.08)' : 'rgba(62, 42, 12, 0.07)';
      ctx.fillRect(0, y, width, 1);
    }

    // Engraved dark bronze border & corner rivets
    ctx.strokeStyle = '#30210d';
    ctx.lineWidth = 10;
    ctx.strokeRect(16, 16, 480, 288);
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, 456, 264);

    for (const [rx, ry] of corners) {
      ctx.beginPath();
      ctx.arc(rx, ry, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#3b2810';
      ctx.fill();
    }

    ctx.fillStyle = '#251808';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 24px "Courier New", monospace';
    ctx.fillText('CARTOGRAPHER GAZETTEER', 256, 78);

    ctx.font = 'bold 48px Georgia, serif';
    ctx.fillText('1990 ⇄ MODERN', 256, 148);

    ctx.fillStyle = '#3a240c';
    ctx.font = 'bold 21px "Trebuchet MS", Arial, sans-serif';
    ctx.fillText('LENINGRAD • BOMBAY • SAIGON', 256, 208);

    ctx.font = 'bold 18px "Courier New", monospace';
    ctx.fillText('TAP STAMP TO SWITCH ERA', 256, 252);
  }

  if (rCtx) {
    rCtx.fillStyle = 'rgb(228, 228, 228)';
    rCtx.fillRect(0, 0, width, height);

    for (let y = 0; y < height; y += 2) {
      const b = y % 4 === 0 ? 214 : 240;
      rCtx.fillStyle = `rgb(${b}, ${b}, ${b})`;
      rCtx.fillRect(0, y, width, 1);
    }

    // Etched oxidized-bronze lettering & borders are slightly rougher (byte 255)
    rCtx.strokeStyle = 'rgb(255, 255, 255)';
    rCtx.lineWidth = 10;
    rCtx.strokeRect(16, 16, 480, 288);
    rCtx.lineWidth = 3;
    rCtx.strokeRect(28, 28, 456, 264);

    rCtx.fillStyle = 'rgb(255, 255, 255)';
    rCtx.textAlign = 'center';
    rCtx.textBaseline = 'middle';
    rCtx.font = 'bold 24px "Courier New", monospace';
    rCtx.fillText('CARTOGRAPHER GAZETTEER', 256, 78);
    rCtx.font = 'bold 48px Georgia, serif';
    rCtx.fillText('1990 ⇄ MODERN', 256, 148);
    rCtx.font = 'bold 21px "Trebuchet MS", Arial, sans-serif';
    rCtx.fillText('LENINGRAD • BOMBAY • SAIGON', 256, 208);
    rCtx.font = 'bold 18px "Courier New", monospace';
    rCtx.fillText('TAP STAMP TO SWITCH ERA', 256, 252);
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 8;

  return { colorMap, roughnessMap };
}

function createCertificateCardTexture(
  accentHex: string,
  portCode: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#f2ead4';
    ctx.fillRect(0, 0, 256, 144);

    // Subtle cardstock cellulose speckles
    for (let i = 0; i < 90; i += 1) {
      const x = (i * 79) % 256;
      const y = (i * 53) % 144;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(120, 98, 66, 0.07)' : 'rgba(255, 252, 242, 0.14)';
      ctx.fillRect(x, y, 3, 1.2);
    }

    // Register cargo color band along top edge
    ctx.fillStyle = accentHex;
    ctx.fillRect(10, 10, 236, 26);

    ctx.strokeStyle = '#2e2922';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 124);

    // Stylized flag block + departure port code on front face
    ctx.fillStyle = '#1e3c5e';
    ctx.fillRect(22, 50, 48, 32);
    ctx.fillStyle = '#c92a22';
    ctx.fillRect(22, 66, 48, 16);

    ctx.fillStyle = '#1f1b16';
    ctx.font = 'bold 24px "Trebuchet MS", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(portCode, 82, 66);

    ctx.fillStyle = '#625645';
    ctx.font = 'bold 15px "Courier New", monospace';
    ctx.fillText('FREIGHT CERT.', 22, 108);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Shared offset-ink vs matte cardstock roughness map for Freight Certificate cards.
 */
function createCertificateCardRoughnessTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Uncoated cardstock (~0.80)
    ctx.fillStyle = 'rgb(204, 204, 204)';
    ctx.fillRect(0, 0, 256, 144);

    // Offset-printed top register band, flag block & border carry satin ink sheen (~0.50)
    ctx.fillStyle = 'rgb(128, 128, 128)';
    ctx.fillRect(10, 10, 236, 26);
    ctx.fillRect(22, 50, 48, 32);

    ctx.strokeStyle = 'rgb(124, 124, 124)';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 124);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/**
 * Horizontal cut-cardstock layer striations along the sides of stacked certificate decks.
 */
function createCardStackEdgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#ebe1c8';
    ctx.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      ctx.fillStyle = 'rgba(78, 62, 42, 0.24)';
      ctx.fillRect(0, y, 64, 1.5);
      ctx.fillStyle = 'rgba(255, 250, 236, 0.22)';
      ctx.fillRect(0, y + 2, 64, 1.5);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Soft radial contact Ambient Occlusion shadow texture for circular tabletop props (compass, bail ring).
 */
function createRadialContactAoTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, size * 0.14, half, half, half);
    grad.addColorStop(0, 'rgba(10, 5, 2, 0.82)');
    grad.addColorStop(0.46, 'rgba(12, 6, 3, 0.64)');
    grad.addColorStop(0.74, 'rgba(14, 7, 3, 0.24)');
    grad.addColorStop(1, 'rgba(14, 7, 3, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function fillRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

/**
 * Smooth rounded-rectangle contact Ambient Occlusion texture for rectangular/prismatic tabletop props
 * (unfolded paper board perimeter, 1990 triangular kraft tube, cartographer's era stamp, card stacks).
 */
function createRoundedRectContactAoTexture(options: {
  widthPx: number;
  heightPx: number;
  marginRatioX: number;
  marginRatioY: number;
  cornerRadiusPx: number;
  peakAlpha?: number;
}): THREE.CanvasTexture {
  const {
    widthPx,
    heightPx,
    marginRatioX,
    marginRatioY,
    cornerRadiusPx,
    peakAlpha = 0.78,
  } = options;

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const maxPadX = widthPx * marginRatioX;
    const maxPadY = heightPx * marginRatioY;

    // Layer 28 concentric rounded-rectangle shells for smooth distance-field contact occlusion
    const steps = 28;
    const layerAlpha = 1 - Math.pow(Math.max(0.02, 1 - peakAlpha), 1 / steps);
    ctx.fillStyle = `rgba(10, 5, 2, ${layerAlpha.toFixed(4)})`;

    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1); // 0 = outer feathered boundary, 1 = tight inner footprint
      const eased = t * t * (3 - 2 * t);
      const padX = maxPadX * eased;
      const padY = maxPadY * eased;
      const rectW = Math.max(2, widthPx - padX * 2);
      const rectH = Math.max(2, heightPx - padY * 2);
      const rad = Math.max(1, cornerRadiusPx + (1 - eased) * Math.min(maxPadX, maxPadY) * 0.65);
      fillRoundedRectPath(ctx, padX, padY, rectW, rectH, rad);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Creates a horizontal contact Ambient Occlusion decal plane resting flush against a surface.
 */
function createContactAoDecalMesh(params: {
  name: string;
  width: number;
  depth: number;
  map: THREE.CanvasTexture;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  opacity?: number;
}): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(params.width, params.depth);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshBasicMaterial({
    map: params.map,
    transparent: true,
    opacity: params.opacity ?? 1.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = params.name;
  mesh.position.set(params.x, params.y, params.z);
  if (params.yaw) {
    mesh.rotation.y = params.yaw;
  }
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * Builds the 1990 triangular cardboard packaging tube (`Треугольный картонный тубус`)
 * resting flat on one of its 3 prism faces behind the paper map, upgraded with cellulose
 * fiber PBR sheen and an offset-ink roughness map on the vintage glued label.
 */
function createTriangularTubeMesh(): THREE.Group {
  const tubeGroup = new THREE.Group();
  tubeGroup.name = 'Vintage1990TriangularTube';

  const length = 15.2;
  const radius = 0.95; // Circumradius; flat face apothem = radius * 0.5 = 0.475
  const celluloseSheenColor = new THREE.Color(0xf5e6cc);

  // Orient 3-sided prism so its flat face rests squarely at y = 0 and its length runs along X
  const prismGeo = new THREE.CylinderGeometry(radius, radius, length, 3, 1, true);
  prismGeo.rotateX(-Math.PI / 2);
  prismGeo.rotateY(Math.PI / 2);
  prismGeo.translate(0, radius * 0.5, 0);
  prismGeo.computeVertexNormals();

  const kraftMat = new THREE.MeshPhysicalMaterial({
    map: createKraftCardboardTexture(),
    color: 0xc8a272,
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.84,
    sheenColor: celluloseSheenColor,
    envMapIntensity: 0.68,
    side: THREE.DoubleSide,
  });

  const prismMesh = new THREE.Mesh(prismGeo, kraftMat);
  prismMesh.castShadow = true;
  prismMesh.receiveShadow = true;
  tubeGroup.add(prismMesh);

  // Recessed triangular cardboard end-plugs at left & right ends
  const capGeo = new THREE.CylinderGeometry(radius * 0.96, radius * 0.96, 0.12, 3, 1);
  capGeo.rotateX(-Math.PI / 2);
  capGeo.rotateY(Math.PI / 2);
  capGeo.translate(0, radius * 0.5, 0);
  capGeo.computeVertexNormals();

  const endCapMat = new THREE.MeshPhysicalMaterial({
    color: 0x9b794e,
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.84,
    sheenColor: celluloseSheenColor,
    envMapIntensity: 0.62,
  });

  for (const endSign of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, endCapMat);
    cap.position.x = endSign * (length * 0.5 - 0.09);
    cap.castShadow = true;
    cap.receiveShadow = true;
    tubeGroup.add(cap);
  }

  // Printed vintage label applied flush onto the front-facing sloped prism side (+Z face)
  const faceWidth = Math.sqrt(3) * radius; // ~1.645
  const labelMaps = createTubeLabelMaps();
  const labelMat = new THREE.MeshPhysicalMaterial({
    map: labelMaps.colorMap,
    roughnessMap: labelMaps.roughnessMap,
    roughness: 0.96,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.84,
    sheenColor: celluloseSheenColor,
    clearcoat: 0.08,
    clearcoatRoughness: 0.58,
    envMapIntensity: 0.82,
  });
  const labelGeo = new THREE.PlaneGeometry(length * 0.78, faceWidth * 0.84);
  const labelMesh = new THREE.Mesh(labelGeo, labelMat);
  const normalOffset = 0.006;
  const sin60 = Math.sqrt(3) * 0.5;
  labelMesh.position.set(
    0,
    0.75 * radius + normalOffset * 0.5,
    (Math.sqrt(3) / 4) * radius + normalOffset * sin60,
  );
  labelMesh.rotation.x = -Math.PI / 6;
  labelMesh.receiveShadow = true;
  tubeGroup.add(labelMesh);

  tubeGroup.position.set(-2.4, TABLE_SURFACE_Y, -10.45);
  tubeGroup.rotation.y = 0.045; // Organic resting angle on the walnut table
  return tubeGroup;
}

/**
 * Builds the interactive 3D Brass Mariner's Compass resting off the front-left corner of the map,
 * featuring radial-brushed turned brass PBR materials and a curved crystal watch-glass dome lens.
 */
function createBrassCompassGroup(): THREE.Group {
  const compassGroup = new THREE.Group();
  compassGroup.name = 'BrassMarinersCompass';
  compassGroup.userData = { interactable: 'compass' };

  const brassRoughnessMap = createRadialBrushedBrassRoughnessTexture();

  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdab054,
    roughness: 0.98,
    roughnessMap: brassRoughnessMap,
    metalness: 0.94,
    clearcoat: 0.22,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.42,
  });
  const darkBrassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9b742d,
    roughness: 1.0,
    roughnessMap: brassRoughnessMap,
    metalness: 0.94,
    clearcoat: 0.22,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.42,
  });

  // Heavy turned brass housing base
  const baseCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.8, 0.16, 40),
    brassMat,
  );
  baseCylinder.position.y = 0.08;
  compassGroup.add(baseCylinder);

  // Raised knurled brass bezel ring
  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.06, 16, 40),
    darkBrassMat,
  );
  bezel.rotation.x = Math.PI / 2;
  bezel.position.y = 0.175;
  compassGroup.add(bezel);

  // Printed mariner's rose dial
  const dialMat = new THREE.MeshPhysicalMaterial({
    map: createCompassDialTexture(),
    roughness: 0.64,
    metalness: 0.02,
    sheen: 0.36,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color(0xf5e6cc),
    envMapIntensity: 0.85,
  });
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.68, 40), dialMat);
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.164;
  compassGroup.add(dial);

  // Magnetized 3D crimson-enamel / blued-steel compass needle assembly
  const needlePivot = new THREE.Group();
  needlePivot.name = 'CompassNeedlePivot';
  needlePivot.position.y = 0.19;

  const northHalf = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.5, 4),
    new THREE.MeshPhysicalMaterial({
      color: 0xc92a22,
      roughness: 0.28,
      metalness: 0.32,
      clearcoat: 0.65,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.25,
    }),
  );
  northHalf.rotation.x = -Math.PI / 2;
  northHalf.scale.set(1, 1, 0.28);
  northHalf.position.z = -0.25;
  needlePivot.add(northHalf);

  const southHalf = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.5, 4),
    new THREE.MeshPhysicalMaterial({
      color: 0x2c3642,
      roughness: 0.26,
      metalness: 0.88,
      clearcoat: 0.2,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.35,
    }),
  );
  southHalf.rotation.x = Math.PI / 2;
  southHalf.scale.set(1, 1, 0.28);
  southHalf.position.z = 0.25;
  needlePivot.add(southHalf);

  const centerCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.075, 0.04, 20),
    brassMat,
  );
  needlePivot.add(centerCap);
  compassGroup.add(needlePivot);

  // Domed crystal watch-glass cover lens sitting inside the brass bezel over the compass rose
  const lensRimRadius = 0.7;
  const domeRise = 0.088;
  const sphereRadius =
    (lensRimRadius * lensRimRadius + domeRise * domeRise) / (2 * domeRise);
  const thetaMax = Math.asin(lensRimRadius / sphereRadius);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4fbff,
    transparent: true,
    opacity: 0.22,
    roughness: 0.04,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    ior: 1.52,
    reflectivity: 0.92,
    envMapIntensity: 1.85,
    depthWrite: false,
  });
  const glassDomeGeo = new THREE.SphereGeometry(
    sphereRadius,
    40,
    16,
    0,
    Math.PI * 2,
    0,
    thetaMax,
  );
  const glass = new THREE.Mesh(glassDomeGeo, glassMat);
  glass.name = 'CompassCrystalDome';
  glass.position.y = 0.184 - (sphereRadius - domeRise);
  glass.renderOrder = 2;
  glass.userData = { interactable: 'compass' };
  compassGroup.add(glass);

  // Classic brass lanyard ring at top (-Z) edge
  const bailRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.032, 12, 26),
    brassMat,
  );
  bailRing.rotation.x = Math.PI / 2;
  bailRing.position.set(0, 0.09, -0.92);
  compassGroup.add(bailRing);

  // Forgiving invisible touch hit cylinder for mobile finger taps
  const hitDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.98, 0.98, 0.34, 20),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hitDisc.position.y = 0.17;
  compassGroup.add(hitDisc);

  compassGroup.traverse((child) => {
    child.userData = { interactable: 'compass' };
    if (child instanceof THREE.Mesh && child !== hitDisc && child !== glass) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  compassGroup.position.set(-15.55, TABLE_SURFACE_Y, 7.15);
  compassGroup.rotation.y = 0.14;
  return compassGroup;
}

/**
 * Builds the interactive 3D Vintage Cartographer's Era Stamp resting off the front-right corner
 * of the map, upgraded with a turned lacquered rosewood/mahogany knob & body and brushed brass stamp plate.
 */
function createEraStampPlaqueGroup(): THREE.Group {
  const stampGroup = new THREE.Group();
  stampGroup.name = 'CartographerEraStamp';
  stampGroup.userData = { interactable: 'era_toggle' };

  const rosewoodMat = new THREE.MeshPhysicalMaterial({
    map: createRosewoodTexture(),
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.0,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
    ior: 1.52,
    envMapIntensity: 1.18,
  });

  const stampBrassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8ad52,
    roughness: 0.24,
    metalness: 0.93,
    clearcoat: 0.18,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.38,
  });

  const rubberPadMat = new THREE.MeshPhysicalMaterial({
    color: 0x242021,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });

  // Dark rubber stamp cushion base resting on table
  const rubberPad = new THREE.Mesh(
    new THREE.BoxGeometry(1.74, 0.045, 1.12),
    rubberPadMat,
  );
  rubberPad.position.y = 0.0225;
  stampGroup.add(rubberPad);

  // Lacquered rosewood/mahogany stamp block
  const woodBlock = new THREE.Mesh(
    new THREE.BoxGeometry(1.68, 0.14, 1.06),
    rosewoodMat,
  );
  woodBlock.position.y = 0.115;
  stampGroup.add(woodBlock);

  // Solid 3D brushed brass backing plate + flush engraved gazetteer top face
  const brassPlateBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.58, 0.018, 0.98),
    stampBrassMat,
  );
  brassPlateBase.position.y = 0.194;
  stampGroup.add(brassPlateBase);

  const plaqueMaps = createEraPlaqueMaps();
  const plaqueFaceMat = new THREE.MeshPhysicalMaterial({
    map: plaqueMaps.colorMap,
    roughnessMap: plaqueMaps.roughnessMap,
    roughness: 0.24,
    metalness: 0.93,
    clearcoat: 0.16,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.38,
  });
  const plaquePlate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.54, 0.94),
    plaqueFaceMat,
  );
  plaquePlate.rotation.x = -Math.PI / 2;
  plaquePlate.position.y = 0.204;
  stampGroup.add(plaquePlate);

  // Brushed brass ferrule collar + turned lacquered rosewood/mahogany stamp knob near back edge
  const ferruleCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.145, 0.032, 22),
    stampBrassMat,
  );
  ferruleCollar.position.set(0, 0.22, -0.38);
  stampGroup.add(ferruleCollar);

  const knobNeck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.105, 0.055, 22),
    rosewoodMat,
  );
  knobNeck.position.set(0, 0.261, -0.38);
  stampGroup.add(knobNeck);

  const turnedRosewoodKnob = new THREE.Mesh(
    new THREE.SphereGeometry(0.125, 24, 18),
    rosewoodMat,
  );
  turnedRosewoodKnob.scale.set(1, 0.78, 1);
  turnedRosewoodKnob.position.set(0, 0.331, -0.38);
  stampGroup.add(turnedRosewoodKnob);

  // Generous invisible touch hit box for effortless mobile taps
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 0.52, 1.42),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hitBox.position.y = 0.26;
  stampGroup.add(hitBox);

  stampGroup.traverse((child) => {
    child.userData = { interactable: 'era_toggle' };
    if (child instanceof THREE.Mesh && child !== hitBox) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  stampGroup.position.set(15.55, TABLE_SURFACE_Y, 7.15);
  stampGroup.rotation.y = -0.11;
  return stampGroup;
}

/**
 * Adds physical 3D stacks of Freight Certificate cards along the lower printed port matrix
 * of the unfolded paper board with cellulose cardstock sheen, offset-ink roughness, and contact AO.
 */
function createPortCertificateStacks(): THREE.Group {
  const stacksGroup = new THREE.Group();
  stacksGroup.name = 'PortCertificateStacks';

  const cardSpecs: ReadonlyArray<{
    col: number;
    row: number;
    accent: string;
    code: string;
    cards: number;
    jitterYaw: number;
  }> = [
    { col: 0, row: 0, accent: '#c92a22', code: 'LON', cards: 4, jitterYaw: 0.03 },
    { col: 2, row: 0, accent: '#1f5e9c', code: 'NYC', cards: 3, jitterYaw: -0.04 },
    { col: 4, row: 0, accent: '#2e7d47', code: 'ODS', cards: 4, jitterYaw: 0.02 },
    { col: 6, row: 0, accent: '#23272e', code: 'RTM', cards: 3, jitterYaw: -0.02 },
    { col: 9, row: 0, accent: '#c92a22', code: 'KWT', cards: 4, jitterYaw: 0.035 },
    { col: 11, row: 0, accent: '#1f5e9c', code: 'SIN', cards: 3, jitterYaw: -0.03 },
    { col: 14, row: 0, accent: '#1f5e9c', code: 'YOK', cards: 4, jitterYaw: 0.025 },
    { col: 1, row: 1, accent: '#2e7d47', code: 'HAV', cards: 3, jitterYaw: -0.025 },
    { col: 5, row: 1, accent: '#c92a22', code: 'ALX', cards: 3, jitterYaw: 0.04 },
    { col: 8, row: 1, accent: '#2e7d47', code: 'BOM', cards: 4, jitterYaw: -0.03 },
    { col: 12, row: 1, accent: '#23272e', code: 'SHA', cards: 3, jitterYaw: 0.02 },
    { col: 13, row: 1, accent: '#2e7d47', code: 'SYD', cards: 3, jitterYaw: -0.035 },
  ];

  const celluloseSheenColor = new THREE.Color(0xf5e6cc);
  const cardRoughnessMap = createCertificateCardRoughnessTexture();

  const cardEdgeMat = new THREE.MeshPhysicalMaterial({
    map: createCardStackEdgeTexture(),
    color: 0xf0e6ce,
    roughness: 0.8,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.84,
    sheenColor: celluloseSheenColor,
    envMapIntensity: 0.65,
  });

  const cardW = 1.16;
  const cardD = 0.58;
  const stackAoGeo = new THREE.PlaneGeometry(cardW + 0.22, cardD + 0.22);
  stackAoGeo.rotateX(-Math.PI / 2);
  const stackAoMat = new THREE.MeshBasicMaterial({
    map: createRoundedRectContactAoTexture({
      widthPx: 128,
      heightPx: 64,
      marginRatioX: 0.14,
      marginRatioY: 0.22,
      cornerRadiusPx: 6,
      peakAlpha: 0.56,
    }),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Match the 15x2 lower port certificate matrix band on the unfolded paper (z in [+6.75, +8.35])
  const gridLeftX = -12.15;
  const colSpacing = 24.3 / 14;
  const rowZ = [7.18, 7.98];

  for (const spec of cardSpecs) {
    const faceMat = new THREE.MeshPhysicalMaterial({
      map: createCertificateCardTexture(spec.accent, spec.code),
      roughnessMap: cardRoughnessMap,
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.42,
      sheenRoughness: 0.84,
      sheenColor: celluloseSheenColor,
      clearcoat: 0.06,
      clearcoatRoughness: 0.62,
      envMapIntensity: 0.72,
    });
    const stackThickness = 0.014 * spec.cards;

    const x = gridLeftX + spec.col * colSpacing;
    const z = rowZ[spec.row] ?? rowZ[0];

    const aoDecal = new THREE.Mesh(stackAoGeo, stackAoMat);
    aoDecal.position.set(x, BOARD_SURFACE_Y + 0.0018, z);
    aoDecal.rotation.y = spec.jitterYaw;
    aoDecal.renderOrder = 1;
    stacksGroup.add(aoDecal);

    const stackMesh = new THREE.Mesh(
      new THREE.BoxGeometry(cardW, stackThickness, cardD),
      [cardEdgeMat, cardEdgeMat, faceMat, cardEdgeMat, cardEdgeMat, cardEdgeMat],
    );
    stackMesh.position.set(x, BOARD_SURFACE_Y + stackThickness * 0.5 + 0.003, z);
    stackMesh.rotation.y = spec.jitterYaw;
    stackMesh.castShadow = true;
    stackMesh.receiveShadow = true;
    stacksGroup.add(stackMesh);
  }

  return stacksGroup;
}

/**
 * Creates the complete 3D physical tabletop surroundings around the unfolded paper board:
 * hand-rubbed lacquered walnut wooden table, contact Ambient Occlusion grounding decals,
 * 1990 triangular kraft cardboard tube, interactive 3D brass mariner's compass with crystal dome,
 * turned-rosewood & brushed-brass cartographer's era stamp, and physical freight card stacks.
 */
export function createTabletopEnvironment(): TabletopEnvironment {
  const group = new THREE.Group();
  group.name = 'TabletopEnvironment';

  // 1. Hand-Rubbed Lacquered Walnut Tabletop (72 x 48 world units, top face at y = TABLE_SURFACE_Y = 0)
  const tableThickness = 0.9;
  const tableGeo = new THREE.BoxGeometry(72, tableThickness, 48);
  const tableUv = tableGeo.getAttribute('uv');
  if (tableUv) {
    tableGeo.setAttribute('uv1', tableUv.clone());
  }

  const walnutMaps = createWalnutWoodMaps();
  const tableMat = new THREE.MeshPhysicalMaterial({
    map: walnutMaps.colorMap,
    normalMap: walnutMaps.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: walnutMaps.roughnessMap,
    aoMap: walnutMaps.aoMap,
    aoMapIntensity: 0.65,
    roughness: 0.95,
    metalness: 0.0,
    clearcoat: 0.56,
    clearcoatRoughness: 0.25,
    ior: 1.5,
    envMapIntensity: 1.05,
  });
  const tableMesh = new THREE.Mesh(tableGeo, tableMat);
  tableMesh.name = 'LacqueredWalnutTabletop';
  tableMesh.position.set(0, TABLE_SURFACE_Y - tableThickness * 0.5, 0);
  tableMesh.receiveShadow = true;
  group.add(tableMesh);

  // Recessed dark backing riser right beneath the unfolded paper sheet so fold valleys never leak light
  const underPadGeo = new THREE.BoxGeometry(
    PAPER_WORLD_WIDTH - 0.06,
    0.016,
    PAPER_WORLD_DEPTH - 0.06,
  );
  const underPadMat = new THREE.MeshPhysicalMaterial({
    color: 0x170d07,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.25,
  });
  const underPad = new THREE.Mesh(underPadGeo, underPadMat);
  underPad.position.set(0, TABLE_SURFACE_Y + 0.008, 0);
  underPad.receiveShadow = true;
  group.add(underPad);

  // 2. Contact Ambient Occlusion Grounding Decals on the Walnut Surface (TABLE_SURFACE_Y + 0.002)
  const tabletopAoY = TABLE_SURFACE_Y + 0.002;

  // 2a. Unfolded Paper Board Perimeter Contact AO Halo
  group.add(
    createContactAoDecalMesh({
      name: 'PaperBoardPerimeterContactAO',
      width: PAPER_WORLD_WIDTH + 1.45,
      depth: PAPER_WORLD_DEPTH + 1.45,
      map: createRoundedRectContactAoTexture({
        widthPx: 384,
        heightPx: 256,
        marginRatioX: 0.032,
        marginRatioY: 0.052,
        cornerRadiusPx: 8,
        peakAlpha: 0.78,
      }),
      x: 0,
      y: tabletopAoY,
      z: 0,
    }),
  );

  // 2b. 1990 Triangular Kraft Cardboard Tube Contact AO Footprint
  group.add(
    createContactAoDecalMesh({
      name: 'TriangularTubeContactAO',
      width: 16.4,
      depth: 2.62,
      map: createRoundedRectContactAoTexture({
        widthPx: 384,
        heightPx: 96,
        marginRatioX: 0.048,
        marginRatioY: 0.24,
        cornerRadiusPx: 10,
        peakAlpha: 0.76,
      }),
      x: -2.4,
      y: tabletopAoY,
      z: -10.45,
      yaw: 0.045,
    }),
  );

  // 2c. Brass Mariner's Compass & Lanyard Bail Ring Contact AO Decals
  const radialAoTex = createRadialContactAoTexture(256);
  const compassX = -15.55;
  const compassZ = 7.15;
  const compassYaw = 0.14;
  group.add(
    createContactAoDecalMesh({
      name: 'BrassCompassContactAO',
      width: 2.34,
      depth: 2.34,
      map: radialAoTex,
      x: compassX,
      y: tabletopAoY,
      z: compassZ,
    }),
  );
  group.add(
    createContactAoDecalMesh({
      name: 'BrassCompassBailContactAO',
      width: 0.72,
      depth: 0.72,
      map: radialAoTex,
      x: compassX - Math.sin(compassYaw) * 0.92,
      y: tabletopAoY,
      z: compassZ - Math.cos(compassYaw) * 0.92,
      opacity: 0.62,
    }),
  );

  // 2d. Cartographer's Era Stamp Contact AO Footprint
  group.add(
    createContactAoDecalMesh({
      name: 'EraStampContactAO',
      width: 2.48,
      depth: 1.84,
      map: createRoundedRectContactAoTexture({
        widthPx: 192,
        heightPx: 144,
        marginRatioX: 0.17,
        marginRatioY: 0.22,
        cornerRadiusPx: 12,
        peakAlpha: 0.78,
      }),
      x: 15.55,
      y: tabletopAoY,
      z: 7.15,
      yaw: -0.11,
    }),
  );

  // 3. Vintage 1990 Triangular Cardboard Packaging Tube behind top edge of paper map
  const tubeGroup = createTriangularTubeMesh();
  group.add(tubeGroup);

  // 4. Interactive 3D Brass Mariner's Compass (resets camera view on tap)
  const compassGroup = createBrassCompassGroup();
  group.add(compassGroup);

  // 5. Interactive 3D Turned-Rosewood & Brushed-Brass Cartographer's Era Stamp (toggles 1990 / Modern names)
  const namesStampGroup = createEraStampPlaqueGroup();
  group.add(namesStampGroup);

  // 6. Physical stacks of Cargo Certificate Cards along the bottom printed matrix strip
  const cardStacks = createPortCertificateStacks();
  group.add(cardStacks);

  return {
    group,
    compassGroup,
    namesStampGroup,
  };
}
