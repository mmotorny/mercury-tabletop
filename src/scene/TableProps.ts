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

function createWalnutWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const baseGrad = ctx.createLinearGradient(0, 0, 1024, 512);
    baseGrad.addColorStop(0, '#361f14');
    baseGrad.addColorStop(0.35, '#4b2b1c');
    baseGrad.addColorStop(0.68, '#3f2417');
    baseGrad.addColorStop(1, '#2f1a10');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 1024, 512);

    // Horizontal wide walnut planks with subtle tone variation
    const plankCount = 7;
    const plankH = 512 / plankCount;
    for (let p = 0; p < plankCount; p += 1) {
      const y0 = p * plankH;
      const shade = p % 2 === 0 ? 'rgba(255, 214, 175, 0.035)' : 'rgba(18, 8, 4, 0.08)';
      ctx.fillStyle = shade;
      ctx.fillRect(0, y0, 1024, plankH);

      // Plank seam
      ctx.fillStyle = 'rgba(14, 6, 3, 0.34)';
      ctx.fillRect(0, y0, 1024, 1.5);

      // Organic wood grain fibers along plank
      for (let g = 0; g < 42; g += 1) {
        const gy = y0 + ((g + 0.5) / 42) * plankH;
        const amp = 1.6 + ((p * 13 + g * 7) % 5) * 0.7;
        const freq = 0.006 + ((g * 3 + p) % 4) * 0.0025;
        const phase = (p * 2.1 + g * 0.7) % (Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= 1024; x += 32) {
          const wy = gy + Math.sin(x * freq + phase) * amp;
          ctx.lineTo(x, wy);
        }
        ctx.strokeStyle =
          g % 3 === 0 ? 'rgba(24, 10, 4, 0.22)' : 'rgba(155, 98, 62, 0.09)';
        ctx.lineWidth = g % 5 === 0 ? 1.7 : 0.9;
        ctx.stroke();
      }
    }

    // Warm tabletop vignette around outer perimeter
    const vignette = ctx.createRadialGradient(512, 256, 170, 512, 256, 560);
    vignette.addColorStop(0, 'rgba(255, 224, 186, 0.05)');
    vignette.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(12, 5, 2, 0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, 1024, 512);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = 8;
  return texture;
}

function createTubeLabelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Raw 1990 Soviet kraft cardboard base
    ctx.fillStyle = '#b99668';
    ctx.fillRect(0, 0, 1024, 256);

    // Subtle cardboard fiber speckles
    for (let i = 0; i < 420; i += 1) {
      const x = (i * 173) % 1024;
      const y = (i * 97) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(72, 48, 24, 0.14)' : 'rgba(245, 226, 194, 0.12)';
      ctx.fillRect(x, y, 4, 1.5);
    }

    // Glued offset-printed vintage cream paper label in the center of the tube
    const lx = 150;
    const ly = 22;
    const lw = 724;
    const lh = 212;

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
    const cx = lx + 88;
    const cy = ly + lh * 0.5;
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
    ctx.fillText('30 WORLD PORTS  •  120 FREIGHT CERTIFICATES  •  TRIANGULAR TUBE', lx + 158, ly + 166);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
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

function createEraPlaqueTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 320);
    grad.addColorStop(0, '#dfb860');
    grad.addColorStop(0.5, '#c79b42');
    grad.addColorStop(1, '#9d7429');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 320);

    // Engraved dark bronze border & corner rivets
    ctx.strokeStyle = '#30210d';
    ctx.lineWidth = 10;
    ctx.strokeRect(16, 16, 480, 288);
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, 456, 264);

    const corners: ReadonlyArray<readonly [number, number]> = [
      [42, 42],
      [470, 42],
      [42, 278],
      [470, 278],
    ];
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

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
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
 * Builds the 1990 triangular cardboard packaging tube (`Треугольный картонный тубус`)
 * resting flat on one of its 3 prism faces behind the paper map.
 */
function createTriangularTubeMesh(): THREE.Group {
  const tubeGroup = new THREE.Group();
  tubeGroup.name = 'Vintage1990TriangularTube';

  const length = 15.2;
  const radius = 0.95; // Circumradius; flat face apothem = radius * 0.5 = 0.475

  // Orient 3-sided prism so its flat face rests squarely at y = 0 and its length runs along X
  const prismGeo = new THREE.CylinderGeometry(radius, radius, length, 3, 1, true);
  prismGeo.rotateX(-Math.PI / 2);
  prismGeo.rotateY(Math.PI / 2);
  prismGeo.translate(0, radius * 0.5, 0);
  prismGeo.computeVertexNormals();

  const kraftMat = new THREE.MeshStandardMaterial({
    color: 0xb69162,
    roughness: 0.84,
    metalness: 0.02,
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

  const endCapMat = new THREE.MeshStandardMaterial({
    color: 0x9b794e,
    roughness: 0.88,
    metalness: 0.02,
  });

  for (const endSign of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, endCapMat);
    cap.position.x = endSign * (length * 0.5 - 0.09);
    cap.castShadow = true;
    cap.receiveShadow = true;
    tubeGroup.add(cap);
  }

  // Printed vintage label applied flush onto the front-facing sloped prism side (+Z face)!
  // On our equilateral triangle with bottom vertices at (z = ±√3/2 * R, y = 0)
  // and top ridge at (z = 0, y = 1.5 * R):
  // Front face midpoint is at z = +√3/4 * R, y = 0.75 * R, sloped 60° from horizontal
  // (normal pointing (+Z * sin 60°, +Y * cos 60°) => plane pitched -30° from vertical = -Math.PI / 6).
  const faceWidth = Math.sqrt(3) * radius; // ~1.645
  const labelTex = createTubeLabelTexture();
  const labelMat = new THREE.MeshStandardMaterial({
    map: labelTex,
    roughness: 0.72,
    metalness: 0.02,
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
 * Builds the interactive 3D Brass Mariner's Compass resting off the front-left corner of the map.
 */
function createBrassCompassGroup(): THREE.Group {
  const compassGroup = new THREE.Group();
  compassGroup.name = 'BrassMarinersCompass';
  compassGroup.userData = { interactable: 'compass' };

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd8ad52,
    roughness: 0.28,
    metalness: 0.82,
  });
  const darkBrassMat = new THREE.MeshStandardMaterial({
    color: 0x8f6b29,
    roughness: 0.38,
    metalness: 0.76,
  });

  // Heavy turned brass housing base
  const baseCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.8, 0.16, 36),
    brassMat,
  );
  baseCylinder.position.y = 0.08;
  compassGroup.add(baseCylinder);

  // Raised knurled brass bezel ring
  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.06, 14, 36),
    darkBrassMat,
  );
  bezel.rotation.x = Math.PI / 2;
  bezel.position.y = 0.175;
  compassGroup.add(bezel);

  // Printed mariner's rose dial
  const dialMat = new THREE.MeshStandardMaterial({
    map: createCompassDialTexture(),
    roughness: 0.52,
    metalness: 0.05,
  });
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.68, 36), dialMat);
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.164;
  compassGroup.add(dial);

  // Magnetized 3D red/steel compass needle assembly
  const needlePivot = new THREE.Group();
  needlePivot.name = 'CompassNeedlePivot';
  needlePivot.position.y = 0.19;

  const northHalf = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.5, 4),
    new THREE.MeshStandardMaterial({
      color: 0xc92a22,
      roughness: 0.32,
      metalness: 0.35,
    }),
  );
  northHalf.rotation.x = -Math.PI / 2;
  northHalf.scale.set(1, 1, 0.28);
  northHalf.position.z = -0.25;
  needlePivot.add(northHalf);

  const southHalf = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.5, 4),
    new THREE.MeshStandardMaterial({
      color: 0x2c3540,
      roughness: 0.32,
      metalness: 0.65,
    }),
  );
  southHalf.rotation.x = Math.PI / 2;
  southHalf.scale.set(1, 1, 0.28);
  southHalf.position.z = 0.25;
  needlePivot.add(southHalf);

  const centerCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.075, 0.04, 16),
    brassMat,
  );
  needlePivot.add(centerCap);
  compassGroup.add(needlePivot);

  // Subtle watch-glass crystal dome glint
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.69, 32), glassMat);
  glass.rotation.x = -Math.PI / 2;
  glass.position.y = 0.215;
  compassGroup.add(glass);

  // Classic brass lanyard ring at top (-Z) edge
  const bailRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.032, 10, 24),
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
 * Builds the interactive 3D Vintage Brass/Mahogany Cartographer's Era Stamp Plaque
 * resting off the front-right corner of the paper map.
 */
function createEraStampPlaqueGroup(): THREE.Group {
  const stampGroup = new THREE.Group();
  stampGroup.name = 'CartographerEraStamp';
  stampGroup.userData = { interactable: 'era_toggle' };

  const mahoganyMat = new THREE.MeshStandardMaterial({
    color: 0x3a1c12,
    roughness: 0.44,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd7ab50,
    roughness: 0.3,
    metalness: 0.8,
  });
  const rubberPadMat = new THREE.MeshStandardMaterial({
    color: 0x242021,
    roughness: 0.85,
    metalness: 0.04,
  });

  // Dark rubber stamp cushion base resting on table
  const rubberPad = new THREE.Mesh(
    new THREE.BoxGeometry(1.74, 0.045, 1.12),
    rubberPadMat,
  );
  rubberPad.position.y = 0.0225;
  stampGroup.add(rubberPad);

  // Polished mahogany stamp block
  const woodBlock = new THREE.Mesh(
    new THREE.BoxGeometry(1.68, 0.14, 1.06),
    mahoganyMat,
  );
  woodBlock.position.y = 0.115;
  stampGroup.add(woodBlock);

  // Engraved brass plaque face plate on top
  const plaqueFaceMat = new THREE.MeshStandardMaterial({
    map: createEraPlaqueTexture(),
    roughness: 0.34,
    metalness: 0.62,
  });
  const plaquePlate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.54, 0.94),
    plaqueFaceMat,
  );
  plaquePlate.rotation.x = -Math.PI / 2;
  plaquePlate.position.y = 0.187;
  stampGroup.add(plaquePlate);

  // Small turned brass grip stud near back edge of plaque so text remains completely unobstructed
  const studCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.14, 0.06, 18),
    brassMat,
  );
  studCollar.position.set(0, 0.215, -0.37);
  stampGroup.add(studCollar);

  const studKnob = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 18, 14),
    brassMat,
  );
  studKnob.scale.set(1, 0.72, 1);
  studKnob.position.set(0, 0.275, -0.37);
  stampGroup.add(studKnob);

  // Generous invisible touch hit box for effortless mobile taps
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 0.48, 1.42),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  hitBox.position.y = 0.24;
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
 * of the unfolded paper board for tangible shadow-casting tabletop relief.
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

  const cardEdgeMat = new THREE.MeshStandardMaterial({
    color: 0xe6dcc2,
    roughness: 0.78,
    metalness: 0.02,
  });

  // Match the 15x2 lower port certificate matrix band on the unfolded paper (z in [+6.75, +8.35])
  const gridLeftX = -12.15;
  const colSpacing = (24.3) / 14;
  const rowZ = [7.18, 7.98];

  for (const spec of cardSpecs) {
    const faceMat = new THREE.MeshStandardMaterial({
      map: createCertificateCardTexture(spec.accent, spec.code),
      roughness: 0.68,
      metalness: 0.02,
    });
    const stackThickness = 0.014 * spec.cards;
    const cardW = 1.16;
    const cardD = 0.58;

    const stackMesh = new THREE.Mesh(
      new THREE.BoxGeometry(cardW, stackThickness, cardD),
      [cardEdgeMat, cardEdgeMat, faceMat, cardEdgeMat, cardEdgeMat, cardEdgeMat],
    );
    const x = gridLeftX + spec.col * colSpacing;
    const z = rowZ[spec.row] ?? rowZ[0];
    stackMesh.position.set(x, BOARD_SURFACE_Y + stackThickness * 0.5 + 0.002, z);
    stackMesh.rotation.y = spec.jitterYaw;
    stackMesh.castShadow = true;
    stackMesh.receiveShadow = true;
    stacksGroup.add(stackMesh);
  }

  return stacksGroup;
}

/**
 * Creates the complete 3D physical tabletop surroundings around the unfolded paper board:
 * walnut wooden table, recessed shadow pad, 1990 triangular cardboard packaging tube,
 * interactive 3D brass mariner's compass, cartographer's era stamp plaque, and physical card stacks.
 */
export function createTabletopEnvironment(): TabletopEnvironment {
  const group = new THREE.Group();
  group.name = 'TabletopEnvironment';

  // 1. Rich Walnut/Mahogany Wooden Table (72 x 48 world units, top face at y = TABLE_SURFACE_Y = 0)
  const tableThickness = 0.9;
  const tableGeo = new THREE.BoxGeometry(72, tableThickness, 48);
  const tableMat = new THREE.MeshStandardMaterial({
    map: createWalnutWoodTexture(),
    roughness: 0.58,
    metalness: 0.05,
  });
  const tableMesh = new THREE.Mesh(tableGeo, tableMat);
  tableMesh.position.set(0, TABLE_SURFACE_Y - tableThickness * 0.5, 0);
  tableMesh.receiveShadow = true;
  group.add(tableMesh);

  // Subtle dark felt/contact-shadow border right beneath the unfolded paper sheet
  const underPadGeo = new THREE.BoxGeometry(
    PAPER_WORLD_WIDTH + 0.16,
    0.018,
    PAPER_WORLD_DEPTH + 0.16,
  );
  const underPadMat = new THREE.MeshStandardMaterial({
    color: 0x190e08,
    roughness: 0.92,
    metalness: 0.0,
  });
  const underPad = new THREE.Mesh(underPadGeo, underPadMat);
  underPad.position.set(0, TABLE_SURFACE_Y + 0.009, 0);
  underPad.receiveShadow = true;
  group.add(underPad);

  // 2. Vintage 1990 Triangular Cardboard Packaging Tube behind top edge of paper map
  const tubeGroup = createTriangularTubeMesh();
  group.add(tubeGroup);

  // 3. Interactive 3D Brass Mariner's Compass (resets camera view on tap)
  const compassGroup = createBrassCompassGroup();
  group.add(compassGroup);

  // 4. Interactive 3D Vintage Brass/Rubber Cartographer's Era Stamp Plaque (toggles 1990 / Modern names)
  const namesStampGroup = createEraStampPlaqueGroup();
  group.add(namesStampGroup);

  // 5. Physical stacks of Cargo Certificate Cards along the bottom printed matrix strip
  const cardStacks = createPortCertificateStacks();
  group.add(cardStacks);

  return {
    group,
    compassGroup,
    namesStampGroup,
  };
}
