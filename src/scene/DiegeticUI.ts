import * as THREE from 'three';
import type {
  MaritimeNode,
  ReachableNodeInfo,
  SurpriseEventDef,
} from '../types/map';
import {
  BOARD_SURFACE_Y,
  MAP_WORLD_WIDTH,
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
  TABLE_SURFACE_Y,
  mapPointToWorld,
  type DieBodyState,
} from '../types/tabletop3d';

export type DieProjectionMode = 'idle' | 'rolling' | 'settled' | 'sailing';

export interface CalloutDisplayOptions {
  useClassicNames?: boolean;
  nearestPortName?: string;
}

interface PulsingRingEntry {
  nodeId: string;
  docksInPort: boolean;
  outerMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  phaseOffset: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrapWorldX(rawX: number): number {
  const halfW = MAP_WORLD_WIDTH * 0.5;
  if (rawX > halfW) return rawX - MAP_WORLD_WIDTH;
  if (rawX < -halfW) return rawX + MAP_WORLD_WIDTH;
  return rawX;
}

function formatNodeDisplayName(node: MaritimeNode, useClassicNames: boolean): string {
  if (useClassicNames && node.classicName) {
    return node.classicName.toUpperCase();
  }
  if (node.name) {
    return node.name.toUpperCase();
  }
  return node.id.replace(/[_-]+/g, ' ').toUpperCase();
}

function formatSurpriseImpact(
  surpriseDef: SurpriseEventDef | undefined,
  nearestPortName?: string,
): string {
  if (!surpriseDef) {
    return 'MARITIME HAZARD • RESOLVE EVENT';
  }
  const parts: string[] = [];
  if (surpriseDef.sinksShip) {
    parts.push('SHIP LOST');
  } else if (surpriseDef.divertTo === 'nearest_port') {
    parts.push(
      nearestPortName
        ? `DIVERT TO ${nearestPortName.toUpperCase()}`
        : 'DIVERT NEAREST PORT',
    );
  } else if (surpriseDef.divertTo === 'brisbane') {
    parts.push('REPAIR IN BRISBANE');
  } else if (surpriseDef.divertTo === 'santa_cruz') {
    parts.push('DIVERT TO SANTA CRUZ');
  }

  if (surpriseDef.skipTurns > 0) {
    parts.push(
      `SKIP ${surpriseDef.skipTurns} TURN${surpriseDef.skipTurns === 1 ? '' : 'S'}`,
    );
  }

  if (surpriseDef.cashDelta < 0) {
    parts.push(`${Math.abs(surpriseDef.cashDelta).toLocaleString('en-US')} C.U.`);
  } else if (surpriseDef.cashDelta > 0) {
    parts.push(`REWARD +${surpriseDef.cashDelta.toLocaleString('en-US')} C.U.`);
  }

  return parts.length > 0 ? parts.join(' • ') : 'HOLD POSITION AT SEA';
}

function createDockBadgeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 88;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, 256, 88);
    ctx.fillStyle = 'rgba(20, 14, 12, 0.86)';
    ctx.fillRect(14, 14, 228, 60);

    ctx.strokeStyle = '#f2be54';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, 228, 60);

    ctx.fillStyle = '#fff5dd';
    ctx.font = '900 38px "Arial Narrow", "Impact", "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DOCK', 128, 46);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function drawWoodStencilCanvas(
  canvas: HTMLCanvasElement,
  headline: string,
  subline: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle architectural top rule projected onto dark walnut grain
  ctx.strokeStyle = 'rgba(240, 202, 135, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32, 18);
  ctx.lineTo(w - 32, 18);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.shadowColor = 'rgba(8, 3, 1, 0.85)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;

  ctx.fillStyle = 'rgba(248, 232, 198, 0.92)';
  ctx.font = '900 44px "Arial Narrow", "Impact", "Trebuchet MS", sans-serif';
  ctx.fillText(headline, w * 0.5, 64);

  ctx.fillStyle = 'rgba(226, 185, 114, 0.84)';
  ctx.font = 'bold 22px "Courier New", monospace';
  ctx.fillText(subline, w * 0.5, 110);
}

/**
 * *Splinter Cell: Conviction*-style world-integrated spatial UI projected directly onto
 * the 3D paper map and walnut table surfaces (zero 2D HTML HUD chrome).
 */
export class DiegeticUI {
  public readonly group = new THREE.Group();

  private readonly maxAnisotropy: number;

  // 1. Diegetic Die Projection (beside physical 3D die)
  private readonly dieProjectionGroup = new THREE.Group();
  private readonly dieBracketMesh: THREE.LineSegments;
  private readonly dieLabelCanvas: HTMLCanvasElement;
  private readonly dieLabelTexture: THREE.CanvasTexture;
  private readonly dieLabelMesh: THREE.Mesh;
  private lastDieRenderKey = '';

  // 2. Glowing Reachable Rings & Stepping Path Dots
  private readonly reachableGroup = new THREE.Group();
  private readonly pathPreviewGroup = new THREE.Group();
  private readonly dockBadgeTexture: THREE.CanvasTexture;
  private readonly invisibleHitMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  private pulsingRings: PulsingRingEntry[] = [];
  private reachableById = new Map<string, ReachableNodeInfo>();
  private hoveredReachableId: string | null = null;

  // 3. Spatial World Callout Plane (tilted ~24° off paper with 3D leader line)
  private readonly calloutGroup = new THREE.Group();
  private readonly calloutCanvas: HTMLCanvasElement;
  private readonly calloutTexture: THREE.CanvasTexture;
  private readonly calloutPlaneMesh: THREE.Mesh;
  private readonly calloutShadowMesh: THREE.Mesh;
  private readonly calloutAnchorRing: THREE.Mesh;
  private readonly calloutLeaderLine: THREE.Line;
  private readonly calloutLeaderPositions = new Float32Array(6);
  private calloutReveal = 1;

  // 4. Wooden-table stencil projections beside physical Brass Compass & Era Plaque
  private readonly eraStencilCanvas: HTMLCanvasElement;
  private readonly eraStencilTexture: THREE.CanvasTexture;

  private elapsed = 0;

  public constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    this.group.name = 'DiegeticWorldUI';

    this.dockBadgeTexture = createDockBadgeTexture(this.maxAnisotropy);

    // --- 1. Diegetic Die Projection ---
    this.dieBracketMesh = this.createDieCornerBrackets();
    this.dieProjectionGroup.add(this.dieBracketMesh);

    this.dieLabelCanvas = document.createElement('canvas');
    this.dieLabelCanvas.width = 640;
    this.dieLabelCanvas.height = 224;
    this.dieLabelTexture = new THREE.CanvasTexture(this.dieLabelCanvas);
    this.dieLabelTexture.colorSpace = THREE.SRGBColorSpace;
    this.dieLabelTexture.anisotropy = this.maxAnisotropy;

    const dieLabelMat = new THREE.MeshBasicMaterial({
      map: this.dieLabelTexture,
      transparent: true,
      depthWrite: false,
    });
    this.dieLabelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.95, 1.03),
      dieLabelMat,
    );
    this.dieLabelMesh.rotation.x = -Math.PI / 2;
    this.dieLabelMesh.renderOrder = 14;
    this.dieProjectionGroup.add(this.dieLabelMesh);
    this.group.add(this.dieProjectionGroup);

    // --- 2. Reachability Rings & Path Dots ---
    this.group.add(this.reachableGroup);
    this.group.add(this.pathPreviewGroup);

    // --- 3. Spatial World Callout ---
    this.calloutCanvas = document.createElement('canvas');
    this.calloutCanvas.width = 1024;
    this.calloutCanvas.height = 384;
    this.calloutTexture = new THREE.CanvasTexture(this.calloutCanvas);
    this.calloutTexture.colorSpace = THREE.SRGBColorSpace;
    this.calloutTexture.anisotropy = this.maxAnisotropy;

    const calloutMat = new THREE.MeshBasicMaterial({
      map: this.calloutTexture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.calloutPlaneMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.75, 1.4),
      calloutMat,
    );
    // Pitched up ~24° from the flat paper plane (-90° + 24° = -66°) for tactile Conviction projection
    this.calloutPlaneMesh.rotation.x = -Math.PI / 2 + THREE.MathUtils.degToRad(26);
    this.calloutPlaneMesh.renderOrder = 22;
    this.calloutGroup.add(this.calloutPlaneMesh);

    this.calloutShadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 1.15),
      new THREE.MeshBasicMaterial({
        color: 0x090706,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );
    this.calloutShadowMesh.rotation.x = -Math.PI / 2;
    this.calloutShadowMesh.renderOrder = 10;
    this.calloutGroup.add(this.calloutShadowMesh);

    this.calloutAnchorRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.25, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf7e8c6,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.calloutAnchorRing.rotation.x = -Math.PI / 2;
    this.calloutAnchorRing.renderOrder = 20;
    this.calloutGroup.add(this.calloutAnchorRing);

    const leaderGeo = new THREE.BufferGeometry();
    leaderGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.calloutLeaderPositions, 3),
    );
    this.calloutLeaderLine = new THREE.Line(
      leaderGeo,
      new THREE.LineBasicMaterial({
        color: 0xf5e5c0,
        transparent: true,
        opacity: 0.92,
      }),
    );
    this.calloutLeaderLine.renderOrder = 21;
    this.calloutGroup.add(this.calloutLeaderLine);

    this.calloutGroup.visible = false;
    this.group.add(this.calloutGroup);

    // --- 4. Wooden-Table Stencil Projections beside Compass & Era Plaque ---
    const compassStencilCanvas = document.createElement('canvas');
    compassStencilCanvas.width = 512;
    compassStencilCanvas.height = 148;
    drawWoodStencilCanvas(compassStencilCanvas, 'FRAME TABLE', 'TAP COMPASS • RESET');
    const compassStencilTex = new THREE.CanvasTexture(compassStencilCanvas);
    compassStencilTex.colorSpace = THREE.SRGBColorSpace;
    compassStencilTex.anisotropy = this.maxAnisotropy;

    const compassStencilMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 0.71),
      new THREE.MeshBasicMaterial({
        map: compassStencilTex,
        transparent: true,
        depthWrite: false,
      }),
    );
    compassStencilMesh.rotation.x = -Math.PI / 2;
    compassStencilMesh.position.set(-15.55, TABLE_SURFACE_Y + 0.011, 8.32);
    this.group.add(compassStencilMesh);

    this.eraStencilCanvas = document.createElement('canvas');
    this.eraStencilCanvas.width = 576;
    this.eraStencilCanvas.height = 148;
    drawWoodStencilCanvas(
      this.eraStencilCanvas,
      '1990 / MODERN MAP',
      'ACTIVE • MODERN NAMES',
    );
    this.eraStencilTexture = new THREE.CanvasTexture(this.eraStencilCanvas);
    this.eraStencilTexture.colorSpace = THREE.SRGBColorSpace;
    this.eraStencilTexture.anisotropy = this.maxAnisotropy;

    const eraStencilMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.75, 0.71),
      new THREE.MeshBasicMaterial({
        map: this.eraStencilTexture,
        transparent: true,
        depthWrite: false,
      }),
    );
    eraStencilMesh.rotation.x = -Math.PI / 2;
    eraStencilMesh.position.set(15.55, TABLE_SURFACE_Y + 0.011, 8.15);
    this.group.add(eraStencilMesh);
  }

  /**
   * Updates the wood-projected stencil beside the Era Stamp Plaque when toggling 1990 / Modern names.
   */
  public setEraLabelMode(useClassicNames: boolean): void {
    drawWoodStencilCanvas(
      this.eraStencilCanvas,
      '1990 / MODERN MAP',
      useClassicNames ? 'ACTIVE • 1990 CLASSIC' : 'ACTIVE • MODERN NAMES',
    );
    this.eraStencilTexture.needsUpdate = true;
  }

  /**
   * Projects diegetic Conviction-style typography directly onto the paper/table beside the 3D die.
   */
  public updateDieProjection(
    die: DieBodyState,
    mode: DieProjectionMode,
    extraLabel = '',
  ): void {
    const [dx, , dz] = die.position;
    const onPaper =
      Math.abs(dx) <= PAPER_WORLD_WIDTH * 0.5 &&
      Math.abs(dz) <= PAPER_WORLD_DEPTH * 0.5;
    const surfaceY = (onPaper ? BOARD_SURFACE_Y : TABLE_SURFACE_Y) + 0.014;

    this.dieBracketMesh.position.set(dx, surfaceY, dz);
    this.dieBracketMesh.visible = mode !== 'rolling';

    // Place projected callout cleanly to the right of the die (or left if near eastern edge)
    const placeLeft = dx > 9.4;
    const labelOffsetX = placeLeft ? -2.06 : 2.06;
    this.dieLabelMesh.position.set(dx + labelOffsetX, surfaceY, dz);
    this.dieLabelMesh.visible = mode !== 'rolling';

    if (mode === 'rolling') {
      return;
    }

    let headline = 'ROLL DIE';
    let subline = 'TAP DIE OR PRESS SPACE';
    let accent = '#c92a22';

    if (mode === 'settled' && die.value !== null) {
      headline = `${die.value} ${die.value === 1 ? 'PIP' : 'PIPS'}`;
      subline = 'CHOOSE GLOWING CIRCLE';
      accent = '#0e7fa6';
    } else if (mode === 'sailing') {
      headline = 'UNDERWAY';
      subline = extraLabel ? `BOUND FOR ${extraLabel.toUpperCase()}` : 'STEAMING ON COURSE';
      accent = '#1e5b8f';
    }

    const renderKey = `${mode}|${headline}|${subline}|${placeLeft ? 'L' : 'R'}`;
    if (renderKey !== this.lastDieRenderKey) {
      this.lastDieRenderKey = renderKey;
      this.drawDieLabelCanvas(headline, subline, accent, placeLeft);
      this.dieLabelTexture.needsUpdate = true;
    }
  }

  /**
   * Places glowing reachability rings & generous 3D raycast discs on all reachable nodes.
   */
  public setReachableNodes(
    reachable: ReadonlyArray<ReachableNodeInfo>,
    nodesById: ReadonlyMap<string, MaritimeNode>,
  ): void {
    this.clearReachableNodes();

    for (let i = 0; i < reachable.length; i += 1) {
      const info = reachable[i];
      const node = nodesById.get(info.nodeId);
      if (!node) continue;

      this.reachableById.set(info.nodeId, info);
      const wp = mapPointToWorld(node.x, node.y, 0.012);

      if (info.docksInPort) {
        // Warm pulsing crimson-gold double beacon ring (r ~ 0.42) + tiny world-space DOCK projection
        const outerMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.32, 0.44, 36),
          new THREE.MeshBasicMaterial({
            color: 0xd93829,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        outerMesh.rotation.x = -Math.PI / 2;
        outerMesh.position.set(wp.x, wp.y, wp.z);
        outerMesh.renderOrder = 16;
        this.reachableGroup.add(outerMesh);

        const innerMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.2, 0.275, 32),
          new THREE.MeshBasicMaterial({
            color: 0xf6c453,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        innerMesh.rotation.x = -Math.PI / 2;
        innerMesh.position.set(wp.x, wp.y + 0.001, wp.z);
        innerMesh.renderOrder = 17;
        this.reachableGroup.add(innerMesh);

        const dockPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(0.74, 0.25),
          new THREE.MeshBasicMaterial({
            map: this.dockBadgeTexture,
            transparent: true,
            depthWrite: false,
          }),
        );
        dockPlane.rotation.x = -Math.PI / 2;
        const dockZOffset = wp.z > 5.4 ? -0.56 : 0.56;
        dockPlane.position.set(wp.x, wp.y + 0.003, wp.z + dockZOffset);
        dockPlane.renderOrder = 18;
        this.reachableGroup.add(dockPlane);

        this.pulsingRings.push({
          nodeId: info.nodeId,
          docksInPort: true,
          outerMesh,
          innerMesh,
          phaseOffset: i * 0.45,
        });
      } else {
        // Exact-pip sea circle: bright cyan-white pulsing ring (r ~ 0.30)
        const outerMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.22, 0.32, 32),
          new THREE.MeshBasicMaterial({
            color: 0x3be4ff,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        outerMesh.rotation.x = -Math.PI / 2;
        outerMesh.position.set(wp.x, wp.y, wp.z);
        outerMesh.renderOrder = 16;
        this.reachableGroup.add(outerMesh);

        const innerMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.13, 0.18, 28),
          new THREE.MeshBasicMaterial({
            color: 0xeaffff,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        innerMesh.rotation.x = -Math.PI / 2;
        innerMesh.position.set(wp.x, wp.y + 0.001, wp.z);
        innerMesh.renderOrder = 17;
        this.reachableGroup.add(innerMesh);

        this.pulsingRings.push({
          nodeId: info.nodeId,
          docksInPort: false,
          outerMesh,
          innerMesh,
          phaseOffset: i * 0.35,
        });
      }

      // Generous invisible 3D raycast disc (r = 0.44) for effortless mobile touch & pointer clicks
      const hitDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.44, 24),
        this.invisibleHitMaterial,
      );
      hitDisc.rotation.x = -Math.PI / 2;
      hitDisc.position.set(wp.x, BOARD_SURFACE_Y + 0.017, wp.z);
      hitDisc.userData = {
        interactable: 'reachable',
        nodeId: info.nodeId,
      };
      this.reachableGroup.add(hitDisc);
    }
  }

  public clearReachableNodes(): void {
    this.hoveredReachableId = null;
    this.clearGroupMeshes(this.pathPreviewGroup);
    this.clearGroupMeshes(this.reachableGroup);
    this.pulsingRings = [];
    this.reachableById.clear();
  }

  /**
   * Renders glowing stepping dots along `info.path` when hovering or previewing a reachable destination.
   */
  public setHoveredReachable(
    nodeId: string | null,
    nodesById: ReadonlyMap<string, MaritimeNode>,
  ): void {
    if (this.hoveredReachableId === nodeId) return;
    this.hoveredReachableId = nodeId;
    this.clearGroupMeshes(this.pathPreviewGroup);

    if (!nodeId) return;
    const info = this.reachableById.get(nodeId);
    if (!info || info.path.length < 2) return;

    const accentHex = info.docksInPort ? 0xf6c453 : 0x6ff0ff;
    const dotMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const subDotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });

    for (let s = 0; s < info.path.length - 1; s += 1) {
      const nA = nodesById.get(info.path[s]);
      const nB = nodesById.get(info.path[s + 1]);
      if (!nA || !nB) continue;

      const pA = mapPointToWorld(nA.x, nA.y, 0.016);
      const pB = mapPointToWorld(nB.x, nB.y, 0.016);

      let dx = pB.x - pA.x;
      if (dx > MAP_WORLD_WIDTH * 0.5) dx -= MAP_WORLD_WIDTH;
      else if (dx < -MAP_WORLD_WIDTH * 0.5) dx += MAP_WORLD_WIDTH;
      const dz = pB.z - pA.z;

      // Two intermediate stepping pips along each traversed sea edge
      for (const frac of [0.33, 0.67]) {
        const subDot = new THREE.Mesh(new THREE.CircleGeometry(0.055, 14), subDotMat);
        subDot.rotation.x = -Math.PI / 2;
        subDot.position.set(wrapWorldX(pA.x + dx * frac), pA.y, pA.z + dz * frac);
        subDot.renderOrder = 19;
        this.pathPreviewGroup.add(subDot);
      }

      // Brighter stepping ring at each intermediate node along the route
      if (s + 1 < info.path.length - 1) {
        const stepDot = new THREE.Mesh(new THREE.CircleGeometry(0.105, 18), dotMat);
        stepDot.rotation.x = -Math.PI / 2;
        stepDot.position.set(pB.x, pB.y, pB.z);
        stepDot.renderOrder = 19;
        this.pathPreviewGroup.add(stepDot);
      }
    }
  }

  /**
   * Projects a spatial world-space Conviction callout tilted ~24° above the paper surface
   * with a crisp 3D leader line dropping directly to the inspected port/canal/surprise circle.
   */
  public showNodeCallout(
    node: MaritimeNode,
    surpriseDef: SurpriseEventDef | undefined,
    isShipHere: boolean,
    options: CalloutDisplayOptions = {},
  ): void {
    const useClassic = options.useClassicNames ?? false;
    const wp = mapPointToWorld(node.x, node.y, 0);

    // Position callout slightly north (or south near Arctic edge) so it never covers the port ring
    const placeSouth = wp.z < -4.2;
    const calloutZ = wp.z + (placeSouth ? 1.16 : -1.12);
    const calloutX = clamp(wp.x, -10.8, 10.8);
    const calloutY = BOARD_SURFACE_Y + 0.39;

    this.calloutPlaneMesh.position.set(calloutX, calloutY, calloutZ);
    this.calloutShadowMesh.position.set(calloutX, BOARD_SURFACE_Y + 0.008, calloutZ + 0.08);
    this.calloutAnchorRing.position.set(wp.x, BOARD_SURFACE_Y + 0.013, wp.z);

    // Connect bottom/top edge of tilted plane directly to the node's paper circle
    const planeHalfD = 0.7 * Math.cos(THREE.MathUtils.degToRad(26));
    const planeHalfH = 0.7 * Math.sin(THREE.MathUtils.degToRad(26));
    const attachZ = placeSouth ? calloutZ - planeHalfD : calloutZ + planeHalfD;
    const attachY = placeSouth ? calloutY + planeHalfH : calloutY - planeHalfH;

    this.calloutLeaderPositions[0] = wp.x;
    this.calloutLeaderPositions[1] = BOARD_SURFACE_Y + 0.014;
    this.calloutLeaderPositions[2] = wp.z;
    this.calloutLeaderPositions[3] = clamp(wp.x, calloutX - 1.5, calloutX + 1.5);
    this.calloutLeaderPositions[4] = Math.max(BOARD_SURFACE_Y + 0.08, attachY);
    this.calloutLeaderPositions[5] = attachZ;
    this.calloutLeaderLine.geometry.attributes.position.needsUpdate = true;

    this.drawCalloutCanvas(node, surpriseDef, isShipHere, useClassic, options.nearestPortName);
    this.calloutTexture.needsUpdate = true;

    this.calloutReveal = 0.01;
    this.calloutGroup.visible = true;
  }

  public hideNodeCallout(): void {
    this.calloutGroup.visible = false;
  }

  public update(dtSeconds: number): void {
    this.elapsed += Math.max(0, dtSeconds);

    // Animate pulsing glow on reachable ports & sea circles
    for (const entry of this.pulsingRings) {
      const isHovered = entry.nodeId === this.hoveredReachableId;
      const wave = 0.5 + 0.5 * Math.sin(this.elapsed * 5.2 + entry.phaseOffset);
      const scale = isHovered ? 1.18 : 0.94 + wave * 0.14;
      entry.outerMesh.scale.setScalar(scale);

      const outerMat = entry.outerMesh.material as THREE.MeshBasicMaterial;
      outerMat.opacity = isHovered ? 1.0 : 0.62 + wave * 0.34;

      const innerMat = entry.innerMesh.material as THREE.MeshBasicMaterial;
      innerMat.opacity = isHovered ? 1.0 : 0.78 + wave * 0.22;
    }

    // Subtle breathing bracket around the physical 3D die
    if (this.dieBracketMesh.visible) {
      const bracketScale = 0.97 + 0.04 * Math.sin(this.elapsed * 3.8);
      this.dieBracketMesh.scale.setScalar(bracketScale);
    }

    // Crisp Conviction snap-in animation on world callout plane
    if (this.calloutGroup.visible && this.calloutReveal < 1) {
      this.calloutReveal = Math.min(1, this.calloutReveal + dtSeconds * 7.5);
      const eased = 1 - Math.pow(1 - this.calloutReveal, 3);
      this.calloutPlaneMesh.scale.set(0.92 + 0.08 * eased, 0.86 + 0.14 * eased, 1);
    }
  }

  public dispose(): void {
    this.clearReachableNodes();
    this.dockBadgeTexture.dispose();
    this.dieLabelTexture.dispose();
    this.calloutTexture.dispose();
    this.eraStencilTexture.dispose();
    this.invisibleHitMaterial.dispose();
  }

  private createDieCornerBrackets(): THREE.LineSegments {
    const r = 0.64;
    const arm = 0.24;
    const pts: number[] = [
      // Front-left corner
      -r, 0, r, -r + arm, 0, r,
      -r, 0, r, -r, 0, r - arm,
      // Front-right corner
      r, 0, r, r - arm, 0, r,
      r, 0, r, r, 0, r - arm,
      // Back-left corner
      -r, 0, -r, -r + arm, 0, -r,
      -r, 0, -r, -r, 0, -r + arm,
      // Back-right corner
      r, 0, -r, r - arm, 0, -r,
      r, 0, -r, r, 0, -r + arm,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x1d1915,
      transparent: true,
      opacity: 0.82,
    });
    const segs = new THREE.LineSegments(geo, mat);
    segs.renderOrder = 14;
    return segs;
  }

  private drawDieLabelCanvas(
    headline: string,
    subline: string,
    accentHex: string,
    alignRight: boolean,
  ): void {
    const ctx = this.dieLabelCanvas.getContext('2d');
    if (!ctx) return;

    const w = this.dieLabelCanvas.width;
    const h = this.dieLabelCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Translucent dark ink backing wash so stenciled projection reads razor-sharp over oceans & continents
    ctx.fillStyle = 'rgba(20, 18, 15, 0.82)';
    ctx.fillRect(18, 22, w - 36, h - 44);

    // Bold Conviction vertical accent bar on the side facing the 3D die
    ctx.fillStyle = accentHex;
    if (alignRight) {
      ctx.fillRect(w - 30, 22, 12, h - 44);
    } else {
      ctx.fillRect(18, 22, 12, h - 44);
    }

    ctx.textAlign = alignRight ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    const textX = alignRight ? w - 50 : 50;

    ctx.fillStyle = '#fbf4e2';
    ctx.font = '900 72px "Arial Narrow", "Impact", "Trebuchet MS", sans-serif';
    ctx.fillText(headline, textX, 90);

    ctx.fillStyle = '#e7c16a';
    ctx.font = 'bold 25px "Courier New", monospace';
    ctx.fillText(subline, textX, 154);
  }

  private drawCalloutCanvas(
    node: MaritimeNode,
    surpriseDef: SurpriseEventDef | undefined,
    isShipHere: boolean,
    useClassicNames: boolean,
    nearestPortName?: string,
  ): void {
    const ctx = this.calloutCanvas.getContext('2d');
    if (!ctx) return;

    const w = this.calloutCanvas.width;
    const h = this.calloutCanvas.height;
    ctx.clearRect(0, 0, w, h);

    let accentHex = '#c92a22';
    let kicker = '';
    let title = formatNodeDisplayName(node, useClassicNames);
    let stampLine = '';
    let statusLine = '';

    if (node.kind === 'port') {
      accentHex = '#d13428';
      const country = (node.country ?? 'MARITIME PORT').toUpperCase();
      const region = (node.region ?? '').toUpperCase();
      kicker = region ? `${country}  •  ${region}` : country;
      const tariffStr = (node.tariff ?? 1000).toLocaleString('en-US');
      stampLine = `PORT DUES • ${tariffStr} C.U.`;
      statusLine = isShipHere ? 'VESSEL IN PORT' : 'DOUBLE-RING COMMERCIAL PORT';
    } else if (node.kind === 'canal') {
      accentHex = '#1e7ca8';
      const country = (node.country ?? 'INTEROCEANIC').toUpperCase();
      kicker = `${country}  •  ${(node.region ?? 'CANAL ZONE').toUpperCase()}`;
      const tariffStr = (node.tariff ?? 3000).toLocaleString('en-US');
      stampLine = `INTEROCEANIC TOLL • ${tariffStr} C.U.`;
      statusLine = isShipHere
        ? 'VESSEL TRANSITING CANAL'
        : 'HIGH-TOLL MARITIME SHORTCUT';
    } else if (node.kind === 'surprise') {
      accentHex = '#e09f24';
      const num = node.surpriseNumber ?? surpriseDef?.number ?? 0;
      const sectorName = (node.name ?? surpriseDef?.title ?? 'HAZARD ZONE').toUpperCase();
      title = `SURPRISE #${num} • ${sectorName}`;
      kicker = (surpriseDef?.title ?? node.region ?? 'MARITIME SURPRISE EVENT').toUpperCase();
      stampLine = formatSurpriseImpact(surpriseDef, nearestPortName);
      statusLine = isShipHere
        ? 'VESSEL STOPPED ON SURPRISE CIRCLE'
        : `YELLOW HAZARD CIRCLE #${num}`;
    } else if (node.kind === 'auxiliary_port') {
      accentHex = '#2f855a';
      kicker = `${(node.country ?? '').toUpperCase()}  •  ${(node.region ?? '').toUpperCase()}`;
      stampLine = 'EMERGENCY REPAIR & MEDICAL HARBOR';
      statusLine = isShipHere
        ? 'VESSEL MOORED IN HARBOR'
        : 'AUXILIARY DIVERSION HARBOR • NO DUES';
    } else {
      accentHex = '#2c88b8';
      kicker = `${(node.region ?? 'OPEN OCEAN').toUpperCase()}  •  SHIPPING LANE`;
      stampLine = 'LIGHT-BLUE NAVIGATION CIRCLE';
      statusLine = isShipHere ? 'VESSEL AT SEA' : 'MARITIME JUNCTION';
    }

    // Architectural dark ink slab with bold top & left stencil rules
    ctx.fillStyle = 'rgba(17, 16, 15, 0.90)';
    ctx.fillRect(24, 18, w - 48, h - 36);

    ctx.fillStyle = accentHex;
    ctx.fillRect(24, 18, 18, h - 36);
    ctx.fillRect(24, 18, w - 48, 8);

    // Subtle right architectural corner bracket
    ctx.strokeStyle = 'rgba(247, 234, 202, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w - 72, h - 22);
    ctx.lineTo(w - 26, h - 22);
    ctx.lineTo(w - 26, h - 68);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    // Kicker (country / region / event header)
    ctx.fillStyle = '#d8c59e';
    ctx.font = 'bold 24px "Courier New", monospace';
    ctx.fillText(kicker, 66, 68, w - 110);

    // Bold Splinter Cell: Conviction condensed uppercase headline
    ctx.fillStyle = '#fff9ec';
    const titleFontPx = title.length > 26 ? 56 : 68;
    ctx.font = `900 ${titleFontPx}px "Arial Narrow", "Impact", "Trebuchet MS", sans-serif`;
    ctx.fillText(title, 64, 148, w - 106);

    // Stamped tariff / rule impact badge bar
    ctx.fillStyle = accentHex;
    ctx.fillRect(64, 210, w - 124, 62);

    ctx.fillStyle = '#fffaf0';
    ctx.font = '900 34px "Arial Narrow", "Trebuchet MS", sans-serif';
    ctx.fillText(stampLine, 84, 243, w - 164);

    // Bottom vessel / node status line
    ctx.fillStyle = isShipHere ? '#7ef29d' : '#f2ca6b';
    ctx.font = 'bold 24px "Courier New", monospace';
    ctx.fillText(statusLine, 66, 316, w - 110);
  }

  private clearGroupMeshes(targetGroup: THREE.Group): void {
    while (targetGroup.children.length > 0) {
      const child = targetGroup.children[targetGroup.children.length - 1];
      targetGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mat = child.material;
        if (mat !== this.invisibleHitMaterial) {
          if (Array.isArray(mat)) {
            for (const m of mat) m.dispose();
          } else {
            mat.dispose();
          }
        }
      }
    }
  }
}
