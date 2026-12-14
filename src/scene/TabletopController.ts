import * as THREE from 'three';
import {
  COMMERCIAL_PORTS,
  NODES_BY_ID,
  SHIPPING_GRAPH,
} from '../data/shippingGraph';
import { SURPRISE_BY_NUMBER } from '../data/surprises';
import {
  createDieBody,
  stepDiePhysics,
  throwDie,
} from '../dice/dicePhysics';
import { createPhysicalDieMesh } from '../dice/dieMesh';
import {
  findNearestCommercialPort,
  findReachableNodes,
} from '../graph/pathfinding';
import {
  createPaperBoardGeometry,
  generatePaperBoardTextures,
} from '../map/paperMapTexture';
import type { MaritimeNode, ReachableNodeInfo } from '../types/map';
import {
  BOARD_SURFACE_Y,
  DIE_SIZE,
  mapPointToWorld,
  type DieBodyState,
} from '../types/tabletop3d';
import { DiegeticUI } from './DiegeticUI';
import {
  bakeTabletopPbrEnvironment,
  computeContactAoParams,
  createContactAoTexture,
} from './pbrEnvironment';
import {
  applyShipTransform,
  computeShipNodePose,
  createShipMiniatureMesh,
  stepShipVoyage,
  type ShipVoyageAnim,
} from './ShipMiniature';
import { TabletopCameraController } from './TabletopCameraController';
import { createTabletopEnvironment } from './TableProps';

export interface TabletopSnapshot {
  shipNodeId: string;
  selectedNodeId: string | null;
  die: DieBodyState;
  reachableNodes: ReachableNodeInfo[];
  useClassicNames: boolean;
  isShipMoving: boolean;
  webglActive: boolean;
}

export interface TabletopControllerOptions {
  initialShipNodeId?: string;
  rng?: () => number;
  onStateChange?: (snapshot: TabletopSnapshot) => void;
}

const MAX_SIM_SUBSTEP = 1 / 90;
const NODE_TAP_RADIUS_WORLD = 0.48;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl =
      probe.getContext('webgl2') ??
      probe.getContext('webgl') ??
      probe.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

interface WebGLSceneBundle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  pbrEnvironmentTarget: THREE.WebGLRenderTarget;
  cameraController: TabletopCameraController;
  diegeticUI: DiegeticUI;
  boardMesh: THREE.Mesh;
  boardMaterial: THREE.MeshPhysicalMaterial;
  boardColorTexture: THREE.CanvasTexture;
  boardNormalTexture: THREE.CanvasTexture;
  boardRoughnessTexture: THREE.CanvasTexture;
  boardAoTexture: THREE.CanvasTexture;
  contactAoTexture: THREE.CanvasTexture;
  dieContactAoMesh: THREE.Mesh;
  dieContactAoMat: THREE.MeshBasicMaterial;
  shipContactAoMesh: THREE.Mesh;
  shipContactAoMat: THREE.MeshBasicMaterial;
  shipGroup: THREE.Group;
  dieWrapperGroup: THREE.Group;
  compassGroup: THREE.Group;
  namesStampGroup: THREE.Group;
  interactiveRoots: THREE.Object3D[];
}

/**
 * Framework-agnostic 3D Tabletop controller orchestrating the physical 3D die,
 * sculpted ship miniature, printed paper board, tactile tabletop camera, and
 * *Splinter Cell: Conviction*-style world-integrated spatial UI.
 *
 * Gracefully falls back to headless deterministic simulation when WebGL is unavailable (e.g. jsdom).
 */
export class TabletopController {
  private readonly container: HTMLElement;
  private readonly rng: () => number;
  private readonly onStateChange?: (snapshot: TabletopSnapshot) => void;

  private shipNodeId: string;
  private selectedNodeId: string | null;
  private die: DieBodyState;
  private reachableNodes: ReachableNodeInfo[] = [];
  private useClassicNames = false;
  private awaitingRollSettle = false;

  private shipAnim: ShipVoyageAnim | null = null;
  private shipYaw = Math.PI * 0.42;

  private webglBundle: WebGLSceneBundle | null = null;
  private rafId: number | null = null;
  private lastFrameTimeMs: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private compassSpinVel = 0;
  private stampPressAnim = 0;
  private disposed = false;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcVec = new THREE.Vector2();
  private readonly paperPlane = new THREE.Plane(
    new THREE.Vector3(0, 1, 0),
    -BOARD_SURFACE_Y,
  );
  private readonly planeHit = new THREE.Vector3();

  public constructor(
    container: HTMLElement,
    options: TabletopControllerOptions = {},
  ) {
    this.container = container;
    this.rng = options.rng ?? Math.random;
    this.onStateChange = options.onStateChange;

    const defaultPortId = NODES_BY_ID.has('odessa')
      ? 'odessa'
      : (COMMERCIAL_PORTS[0]?.id ?? 'london');
    this.shipNodeId =
      options.initialShipNodeId && NODES_BY_ID.has(options.initialShipNodeId)
        ? options.initialShipNodeId
        : defaultPortId;
    this.selectedNodeId = this.shipNodeId;

    const initialDiePos = this.computeDieLandingTarget(this.shipNodeId);
    this.die = createDieBody(
      [initialDiePos.x, BOARD_SURFACE_Y + DIE_SIZE * 0.5, initialDiePos.z],
      6,
    );

    this.initWebGLIfAvailable();
    this.syncDieAndShipVisuals();

    if (this.selectedNodeId) {
      this.projectCalloutForNode(this.selectedNodeId);
    }
    this.webglBundle?.diegeticUI.updateDieProjection(this.die, 'idle');
    this.emitStateChange();
  }

  public getSnapshot(): TabletopSnapshot {
    return {
      shipNodeId: this.shipNodeId,
      selectedNodeId: this.selectedNodeId,
      die: {
        ...this.die,
        position: [...this.die.position] as [number, number, number],
        velocity: [...this.die.velocity] as [number, number, number],
        quaternion: [...this.die.quaternion] as [number, number, number, number],
        angularVelocity: [...this.die.angularVelocity] as [
          number,
          number,
          number,
        ],
      },
      reachableNodes: this.reachableNodes.map((info) => ({
        ...info,
        path: [...info.path],
      })),
      useClassicNames: this.useClassicNames,
      isShipMoving: this.shipAnim !== null,
      webglActive: this.webglBundle !== null,
    };
  }

  /**
   * Throws the physical 3D die onto the paper map near the vessel's operating region.
   */
  public rollDie(): void {
    if (this.disposed || this.shipAnim !== null) return;

    const landing = this.computeDieLandingTarget(this.shipNodeId);
    this.die = throwDie(this.die, {
      targetX: landing.x,
      targetZ: landing.z,
      rng: this.rng,
    });
    this.reachableNodes = [];
    this.awaitingRollSettle = true;

    if (this.webglBundle) {
      this.webglBundle.diegeticUI.clearReachableNodes();
      this.webglBundle.diegeticUI.updateDieProjection(this.die, 'rolling');
      this.syncDieAndShipVisuals();
    }

    if (this.die.settled && this.die.value !== null) {
      this.onDieSettled();
    } else {
      this.emitStateChange();
    }
  }

  /**
   * Steps die physics, ship hop-by-hop animation, camera damping, and diegetic projections,
   * and renders a Three.js frame when WebGL is active.
   */
  public advanceSimulation(dtSeconds: number): void {
    if (this.disposed) return;

    const clampedTotalDt =
      Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(dtSeconds, 12) : 0;

    let remaining = clampedTotalDt;
    let settledDuringStep = false;
    let arrivedNodeId: string | null = null;

    while (remaining > 0) {
      const subDt = Math.min(remaining, MAX_SIM_SUBSTEP);
      remaining -= subDt;

      // 1. Step 3D rigid-body die physics
      if (!this.die.settled || this.awaitingRollSettle) {
        this.die = stepDiePhysics(this.die, subDt);
        if (this.awaitingRollSettle && this.die.settled && this.die.value !== null) {
          settledDuringStep = true;
          this.awaitingRollSettle = false;
          this.reachableNodes = findReachableNodes(
            SHIPPING_GRAPH,
            this.shipNodeId,
            this.die.value,
          );
        }
      }

      // 2. Step sculpted ship hop-by-hop voyage animation
      if (this.shipAnim) {
        const sample = stepShipVoyage(
          this.shipAnim,
          subDt,
          NODES_BY_ID,
          this.shipYaw,
        );
        this.shipYaw = sample.yaw;
        if (this.webglBundle) {
          applyShipTransform(this.webglBundle.shipGroup, sample);
        }

        if (sample.finished) {
          const completedCallback = this.shipAnim.onComplete;
          const destinationId =
            this.shipAnim.path[this.shipAnim.path.length - 1] ?? this.shipNodeId;
          this.shipAnim = null;
          this.shipNodeId = destinationId;
          this.selectedNodeId = destinationId;
          arrivedNodeId = destinationId;
          completedCallback?.();
        }
      }
    }

    if (settledDuringStep) {
      if (this.webglBundle) {
        this.webglBundle.diegeticUI.setReachableNodes(
          this.reachableNodes,
          NODES_BY_ID,
        );
        this.webglBundle.diegeticUI.updateDieProjection(this.die, 'settled');
      }
      this.emitStateChange();
    }

    if (arrivedNodeId) {
      this.projectCalloutForNode(arrivedNodeId);
      this.webglBundle?.diegeticUI.updateDieProjection(this.die, 'idle');
      this.emitStateChange();
    }

    // 3. Update Three.js visuals, tactile props, camera damping, and render frame
    if (this.webglBundle) {
      if (!this.shipAnim) {
        const restPose = computeShipNodePose(
          this.shipNodeId,
          NODES_BY_ID,
          this.shipYaw,
        );
        applyShipTransform(this.webglBundle.shipGroup, restPose);
      }

      this.syncDieMeshOnly();
      this.syncShipContactAo();
      if (this.awaitingRollSettle) {
        this.webglBundle.diegeticUI.updateDieProjection(this.die, 'rolling');
      }

      // Animate brass compass needle spin & era stamp press feedback
      if (Math.abs(this.compassSpinVel) > 0.001) {
        const needle = this.webglBundle.compassGroup.getObjectByName(
          'CompassNeedlePivot',
        );
        if (needle) {
          needle.rotation.y += this.compassSpinVel * Math.min(clampedTotalDt, 0.05);
          this.compassSpinVel *= Math.exp(-4.5 * Math.min(clampedTotalDt, 0.05));
          if (Math.abs(this.compassSpinVel) <= 0.02) {
            needle.rotation.y *= 0.85;
          }
        }
      }

      if (this.stampPressAnim > 0) {
        this.stampPressAnim = Math.max(
          0,
          this.stampPressAnim - Math.min(clampedTotalDt, 0.05) * 5,
        );
        const pressOffset = Math.sin(this.stampPressAnim * Math.PI) * 0.035;
        this.webglBundle.namesStampGroup.position.y = -pressOffset;
      }

      const frameDt = Math.min(clampedTotalDt || 1 / 60, 0.1);
      this.webglBundle.cameraController.update(frameDt);
      this.webglBundle.diegeticUI.update(frameDt);
      this.webglBundle.renderer.render(
        this.webglBundle.scene,
        this.webglBundle.cameraController.camera,
      );
    }
  }

  /**
   * Launches the 3D ship along the shortest valid maritime track to `nodeId`
   * if `nodeId` is among the currently illuminated reachable destinations.
   */
  public selectReachableDestination(nodeId: string): boolean {
    if (this.disposed || this.shipAnim !== null) return false;
    const match = this.reachableNodes.find((item) => item.nodeId === nodeId);
    if (!match) return false;

    this.shipAnim = {
      path: [...match.path],
      segmentIndex: 0,
      progress: 0,
    };
    this.reachableNodes = [];
    this.selectedNodeId = nodeId;

    if (this.webglBundle) {
      this.webglBundle.diegeticUI.clearReachableNodes();
      const destNode = NODES_BY_ID.get(nodeId);
      const destLabel = this.formatDestinationShortName(destNode);
      this.webglBundle.diegeticUI.updateDieProjection(
        this.die,
        'sailing',
        destLabel,
      );
    }

    this.emitStateChange();
    return true;
  }

  /**
   * Projects the *Splinter Cell: Conviction* spatial world callout onto `nodeId`.
   */
  public inspectNode(nodeId: string): void {
    if (this.disposed || !NODES_BY_ID.has(nodeId)) return;
    this.selectedNodeId = nodeId;
    this.projectCalloutForNode(nodeId);
    this.emitStateChange();
  }

  /**
   * Toggles the printed paper map and all diegetic world callouts between Modern port names
   * and 1990 Classic Soviet-edition names (*Leningrad*, *Bombay*, *Saigon*, *El-Kuwait*).
   */
  public toggleClassicNames(): void {
    if (this.disposed) return;
    this.useClassicNames = !this.useClassicNames;
    this.stampPressAnim = 1;

    if (this.webglBundle) {
      const { colorCanvas, roughnessCanvas } = generatePaperBoardTextures({
        useClassicNames: this.useClassicNames,
      });
      const maxAniso = this.webglBundle.renderer.capabilities.getMaxAnisotropy();

      const nextColorTex = new THREE.CanvasTexture(colorCanvas);
      nextColorTex.colorSpace = THREE.SRGBColorSpace;
      nextColorTex.anisotropy = maxAniso;

      const nextRoughnessTex = new THREE.CanvasTexture(roughnessCanvas);
      nextRoughnessTex.anisotropy = Math.min(8, maxAniso);

      const prevColorTex = this.webglBundle.boardColorTexture;
      const prevRoughnessTex = this.webglBundle.boardRoughnessTexture;
      this.webglBundle.boardColorTexture = nextColorTex;
      this.webglBundle.boardRoughnessTexture = nextRoughnessTex;
      this.webglBundle.boardMaterial.map = nextColorTex;
      this.webglBundle.boardMaterial.roughnessMap = nextRoughnessTex;
      this.webglBundle.boardMaterial.needsUpdate = true;
      prevColorTex.dispose();
      prevRoughnessTex.dispose();

      this.webglBundle.diegeticUI.setEraLabelMode(this.useClassicNames);
      if (this.selectedNodeId) {
        this.projectCalloutForNode(this.selectedNodeId);
      }
    }

    this.emitStateChange();
  }

  /**
   * Smoothly reframes the tabletop camera over the entire unfolded paper board.
   */
  public resetCameraView(): void {
    if (this.disposed) return;
    this.compassSpinVel = 14;
    this.webglBundle?.cameraController.resetView();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    window.removeEventListener('resize', this.handleWindowResize);

    if (this.webglBundle) {
      const bundle = this.webglBundle;
      this.webglBundle = null;

      bundle.cameraController.dispose();
      bundle.diegeticUI.dispose();
      bundle.pbrEnvironmentTarget.dispose();
      bundle.boardColorTexture.dispose();
      bundle.boardNormalTexture.dispose();
      bundle.boardRoughnessTexture.dispose();
      bundle.boardAoTexture.dispose();
      bundle.contactAoTexture.dispose();
      bundle.boardMaterial.dispose();
      bundle.boardMesh.geometry.dispose();

      bundle.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            for (const m of mat) m.dispose();
          } else if (mat) {
            mat.dispose();
          }
        }
      });

      bundle.renderer.dispose();
      if (bundle.renderer.domElement.parentElement === this.container) {
        this.container.removeChild(bundle.renderer.domElement);
      }
    }
  }

  private onDieSettled(): void {
    if (this.die.value === null) return;
    this.awaitingRollSettle = false;
    this.reachableNodes = findReachableNodes(
      SHIPPING_GRAPH,
      this.shipNodeId,
      this.die.value,
    );
    if (this.webglBundle) {
      this.webglBundle.diegeticUI.setReachableNodes(
        this.reachableNodes,
        NODES_BY_ID,
      );
      this.webglBundle.diegeticUI.updateDieProjection(this.die, 'settled');
    }
    this.emitStateChange();
  }

  private computeDieLandingTarget(aroundNodeId: string): { x: number; z: number } {
    const node = NODES_BY_ID.get(aroundNodeId);
    if (!node) {
      return { x: 2.2, z: 1.8 };
    }
    const wp = mapPointToWorld(node.x, node.y, 0);
    // Offset the die ~2.4 world units away from the ship toward the open center of the map
    const offsetX = wp.x > 4 ? -2.5 : 2.5;
    const offsetZ = wp.z > 2.5 ? -1.8 : 1.8;
    return {
      x: clamp(wp.x + offsetX, -9.8, 9.8),
      z: clamp(wp.z + offsetZ, -4.6, 4.6),
    };
  }

  private formatDestinationShortName(node: MaritimeNode | undefined): string {
    if (!node) return 'SEA SECTOR';
    if (this.useClassicNames && node.classicName) return node.classicName;
    if (node.name) return node.name;
    return node.id;
  }

  private projectCalloutForNode(nodeId: string): void {
    if (!this.webglBundle) return;
    const node = NODES_BY_ID.get(nodeId);
    if (!node) return;

    const surpriseDef =
      typeof node.surpriseNumber === 'number'
        ? SURPRISE_BY_NUMBER.get(node.surpriseNumber)
        : undefined;

    let nearestPortName: string | undefined;
    if (surpriseDef?.divertTo === 'nearest_port') {
      const route = findNearestCommercialPort(SHIPPING_GRAPH, node.id);
      const nearestPortId = route?.path[route.path.length - 1];
      const nearestPort = nearestPortId ? NODES_BY_ID.get(nearestPortId) : undefined;
      if (nearestPort) {
        nearestPortName =
          this.useClassicNames && nearestPort.classicName
            ? nearestPort.classicName
            : nearestPort.name;
      }
    }

    this.webglBundle.diegeticUI.showNodeCallout(
      node,
      surpriseDef,
      node.id === this.shipNodeId && this.shipAnim === null,
      {
        useClassicNames: this.useClassicNames,
        nearestPortName,
      },
    );
  }

  private syncDieMeshOnly(): void {
    if (!this.webglBundle) return;
    const [px, py, pz] = this.die.position;
    const [qx, qy, qz, qw] = this.die.quaternion;
    this.webglBundle.dieWrapperGroup.position.set(px, py, pz);
    this.webglBundle.dieWrapperGroup.quaternion.set(qx, qy, qz, qw);

    const dieBottomClearance = py - (BOARD_SURFACE_Y + DIE_SIZE * 0.5);
    const ao = computeContactAoParams(dieBottomClearance, 1.8);
    this.webglBundle.dieContactAoMesh.position.set(px, BOARD_SURFACE_Y + 0.004, pz);
    this.webglBundle.dieContactAoMesh.scale.set(ao.scale, ao.scale, 1);
    this.webglBundle.dieContactAoMat.opacity = ao.opacity;
  }

  private syncShipContactAo(): void {
    if (!this.webglBundle) return;
    const pos = this.webglBundle.shipGroup.position;
    const clearance = pos.y - BOARD_SURFACE_Y;
    const ao = computeContactAoParams(clearance, 0.45);
    this.webglBundle.shipContactAoMesh.position.set(
      pos.x,
      BOARD_SURFACE_Y + 0.004,
      pos.z,
    );
    this.webglBundle.shipContactAoMesh.rotation.set(
      -Math.PI / 2,
      0,
      -this.webglBundle.shipGroup.rotation.y,
    );
    this.webglBundle.shipContactAoMesh.scale.set(ao.scale, ao.scale, 1);
    this.webglBundle.shipContactAoMat.opacity = ao.opacity * 0.86;
  }

  private syncDieAndShipVisuals(): void {
    if (!this.webglBundle) return;
    this.syncDieMeshOnly();
    const shipPose = computeShipNodePose(
      this.shipNodeId,
      NODES_BY_ID,
      this.shipYaw,
    );
    applyShipTransform(this.webglBundle.shipGroup, shipPose);
    this.syncShipContactAo();
  }

  private emitStateChange(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  private initWebGLIfAvailable(): void {
    if (!canCreateWebGLContext()) {
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const width = Math.max(1, this.container.clientWidth || window.innerWidth || 1280);
    const height = Math.max(
      1,
      this.container.clientHeight || window.innerHeight || 720,
    );

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.cursor = 'grab';
    this.container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x160e0a);
    scene.fog = new THREE.FogExp2(0x160e0a, 0.011);

    // 0. Prefiltered Captain's Study PMREM Image-Based Lighting (IBL) for true PBR specular reflections
    const pbrEnvironmentTarget = bakeTabletopPbrEnvironment(renderer);
    scene.environment = pbrEnvironmentTarget.texture;
    scene.environmentIntensity = 0.96;

    // Warm tabletop study-lamp analytic lights balanced alongside PMREM IBL
    const hemiLight = new THREE.HemisphereLight(0xf6ebd7, 0x3b2316, 0.48);
    hemiLight.position.set(0, 22, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.75);
    keyLight.position.set(8.5, 21.5, 10.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -21;
    keyLight.shadow.camera.right = 21;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -15;
    keyLight.shadow.bias = -0.00045;
    keyLight.shadow.normalBias = 0.018;
    scene.add(keyLight);

    // Cool subtle maritime rim fill from back-left window
    const rimLight = new THREE.DirectionalLight(0xbfd9f2, 0.36);
    rimLight.position.set(-14, 11, -12);
    scene.add(rimLight);

    // 1. Physical Walnut Table, 1990 Triangular Tube, Brass Compass, Era Stamp, and Card Stacks
    const {
      group: tableEnvGroup,
      compassGroup,
      namesStampGroup,
    } = createTabletopEnvironment();
    scene.add(tableEnvGroup);

    // 2. Unfolded Printed Paper World Map Board with full PBR normal/roughness/AO maps & paper fiber sheen
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const {
      colorCanvas,
      normalCanvas,
      roughnessCanvas,
      aoCanvas,
    } = generatePaperBoardTextures({
      useClassicNames: this.useClassicNames,
    });
    const boardColorTexture = new THREE.CanvasTexture(colorCanvas);
    boardColorTexture.colorSpace = THREE.SRGBColorSpace;
    boardColorTexture.anisotropy = maxAniso;

    const boardNormalTexture = new THREE.CanvasTexture(normalCanvas);
    boardNormalTexture.anisotropy = Math.min(8, maxAniso);

    const boardRoughnessTexture = new THREE.CanvasTexture(roughnessCanvas);
    boardRoughnessTexture.anisotropy = Math.min(8, maxAniso);

    const boardAoTexture = new THREE.CanvasTexture(aoCanvas);
    boardAoTexture.anisotropy = Math.min(4, maxAniso);

    const boardGeometry = createPaperBoardGeometry();
    boardGeometry.computeBoundingBox();
    const boardMaterial = new THREE.MeshPhysicalMaterial({
      map: boardColorTexture,
      normalMap: boardNormalTexture,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: boardRoughnessTexture,
      roughness: 1.0,
      metalness: 0.0,
      aoMap: boardAoTexture,
      aoMapIntensity: 0.82,
      sheen: 0.36,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color(0xf7efe0),
      envMapIntensity: 0.92,
    });

    const boardMesh = new THREE.Mesh(boardGeometry, boardMaterial);
    boardMesh.name = 'UnfoldedPaperMapBoard';
    if (boardGeometry.boundingBox) {
      const bb = boardGeometry.boundingBox;
      const zSpan = bb.max.z - bb.min.z;
      const ySpan = bb.max.y - bb.min.y;
      if (zSpan < 1 && ySpan > 8) {
        // Unrotated XY PlaneGeometry fallback
        boardMesh.rotation.x = -Math.PI / 2;
        boardMesh.position.y = BOARD_SURFACE_Y;
      } else {
        const midY = (bb.min.y + bb.max.y) * 0.5;
        boardMesh.position.y =
          Math.abs(midY - BOARD_SURFACE_Y) < 0.02 ? 0 : BOARD_SURFACE_Y;
      }
    } else {
      boardMesh.position.y = BOARD_SURFACE_Y;
    }
    boardMesh.castShadow = true;
    boardMesh.receiveShadow = true;
    scene.add(boardMesh);

    // 3. Sculpted 3D Ship Miniature
    const shipGroup = createShipMiniatureMesh();
    scene.add(shipGroup);

    // 4. Physical 3D Six-Sided Die + generous touch hit collider
    const dieWrapperGroup = new THREE.Group();
    dieWrapperGroup.name = 'PhysicalDieContainer';
    dieWrapperGroup.userData = { interactable: 'die' };

    const dieMesh = createPhysicalDieMesh();
    dieMesh.traverse((child) => {
      child.userData = { interactable: 'die' };
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    dieWrapperGroup.add(dieMesh);

    const dieTouchBox = new THREE.Mesh(
      new THREE.BoxGeometry(DIE_SIZE * 1.45, DIE_SIZE * 1.45, DIE_SIZE * 1.45),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    dieTouchBox.userData = { interactable: 'die' };
    dieWrapperGroup.add(dieTouchBox);
    scene.add(dieWrapperGroup);

    // Dynamic height-attenuated Contact Ambient Occlusion decals beneath the 3D Die & Ship Miniature
    const contactAoTexture = createContactAoTexture(128);
    const dieContactAoMat = new THREE.MeshBasicMaterial({
      map: contactAoTexture,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const dieContactAoMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(DIE_SIZE * 1.62, DIE_SIZE * 1.62),
      dieContactAoMat,
    );
    dieContactAoMesh.rotation.x = -Math.PI / 2;
    dieContactAoMesh.renderOrder = 1;
    scene.add(dieContactAoMesh);

    const shipContactAoMat = new THREE.MeshBasicMaterial({
      map: contactAoTexture,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const shipContactAoMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 0.98),
      shipContactAoMat,
    );
    shipContactAoMesh.rotation.x = -Math.PI / 2;
    shipContactAoMesh.renderOrder = 1;
    scene.add(shipContactAoMesh);

    // 5. *Splinter Cell: Conviction* Diegetic World-Space UI
    const diegeticUI = new DiegeticUI(maxAniso);
    scene.add(diegeticUI.group);

    // 6. Smoothly Damped Tactile Camera Controller
    const cameraController = new TabletopCameraController(
      renderer.domElement,
      width / height,
      {
        onTap: (ndcX, ndcY) => this.handlePointerTap(ndcX, ndcY),
        onHover: (ndcX, ndcY) => this.handlePointerHover(ndcX, ndcY),
        onRollShortcut: () => this.rollDie(),
      },
    );

    const interactiveRoots: THREE.Object3D[] = [
      dieWrapperGroup,
      diegeticUI.group,
      compassGroup,
      namesStampGroup,
      shipGroup,
    ];

    this.webglBundle = {
      renderer,
      scene,
      pbrEnvironmentTarget,
      cameraController,
      diegeticUI,
      boardMesh,
      boardMaterial,
      boardColorTexture,
      boardNormalTexture,
      boardRoughnessTexture,
      boardAoTexture,
      contactAoTexture,
      dieContactAoMesh,
      dieContactAoMat,
      shipContactAoMesh,
      shipContactAoMat,
      shipGroup,
      dieWrapperGroup,
      compassGroup,
      namesStampGroup,
      interactiveRoots,
    };

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('resize', this.handleWindowResize);

    this.startRenderLoop();
  }

  private readonly handleWindowResize = (): void => {
    this.handleResize();
  };

  private handleResize(): void {
    if (!this.webglBundle || this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth || 1);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
    this.webglBundle.renderer.setSize(width, height);
    this.webglBundle.cameraController.setViewportAspect(width / height);
  }

  private startRenderLoop(): void {
    const tick = (nowMs: number) => {
      if (this.disposed || !this.webglBundle) return;
      const dtSeconds =
        this.lastFrameTimeMs === null
          ? 1 / 60
          : Math.min(0.1, Math.max(0, (nowMs - this.lastFrameTimeMs) / 1000));
      this.lastFrameTimeMs = nowMs;
      this.advanceSimulation(dtSeconds);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private findInteractableTag(
    obj: THREE.Object3D | null,
  ): { kind: string; nodeId?: string } | null {
    let curr: THREE.Object3D | null = obj;
    while (curr) {
      const tag = curr.userData?.interactable;
      if (typeof tag === 'string') {
        return {
          kind: tag,
          nodeId:
            typeof curr.userData?.nodeId === 'string'
              ? curr.userData.nodeId
              : undefined,
        };
      }
      curr = curr.parent;
    }
    return null;
  }

  private findNearestNodeAtPaperPoint(
    worldX: number,
    worldZ: number,
    maxRadius: number,
  ): MaritimeNode | null {
    let bestNode: MaritimeNode | null = null;
    let bestDistSq = maxRadius * maxRadius;

    for (const node of SHIPPING_GRAPH.nodes) {
      const wp = mapPointToWorld(node.x, node.y, 0);
      const dx = wp.x - worldX;
      const dz = wp.z - worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        bestNode = node;
      }
    }

    return bestNode;
  }

  private handlePointerTap(ndcX: number, ndcY: number): void {
    if (!this.webglBundle || this.disposed) return;

    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(
      this.ndcVec,
      this.webglBundle.cameraController.camera,
    );

    const hits = this.raycaster.intersectObjects(
      this.webglBundle.interactiveRoots,
      true,
    );

    for (const hit of hits) {
      const tag = this.findInteractableTag(hit.object);
      if (!tag) continue;

      if (tag.kind === 'die') {
        this.rollDie();
        return;
      }
      if (tag.kind === 'reachable' && tag.nodeId) {
        this.selectReachableDestination(tag.nodeId);
        return;
      }
      if (tag.kind === 'compass') {
        this.resetCameraView();
        return;
      }
      if (tag.kind === 'era_toggle') {
        this.toggleClassicNames();
        return;
      }
      if (tag.kind === 'ship') {
        this.inspectNode(this.shipNodeId);
        return;
      }
    }

    // Fallback: intersect flat paper board surface to inspect any port/canal/surprise/waypoint
    const paperPoint = this.raycaster.ray.intersectPlane(
      this.paperPlane,
      this.planeHit,
    );
    if (paperPoint) {
      const nearest = this.findNearestNodeAtPaperPoint(
        paperPoint.x,
        paperPoint.z,
        NODE_TAP_RADIUS_WORLD,
      );
      if (nearest) {
        if (this.reachableNodes.some((item) => item.nodeId === nearest.id)) {
          this.selectReachableDestination(nearest.id);
        } else {
          this.inspectNode(nearest.id);
        }
      }
    }
  }

  private handlePointerHover(ndcX: number, ndcY: number): void {
    if (!this.webglBundle || this.disposed) return;

    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(
      this.ndcVec,
      this.webglBundle.cameraController.camera,
    );

    const hits = this.raycaster.intersectObjects(
      this.webglBundle.interactiveRoots,
      true,
    );

    let hoveredReachable: string | null = null;
    let interactiveCursor = false;

    for (const hit of hits) {
      const tag = this.findInteractableTag(hit.object);
      if (!tag) continue;
      interactiveCursor = true;
      if (tag.kind === 'reachable' && tag.nodeId) {
        hoveredReachable = tag.nodeId;
      }
      break;
    }

    if (!interactiveCursor) {
      const paperPoint = this.raycaster.ray.intersectPlane(
        this.paperPlane,
        this.planeHit,
      );
      if (paperPoint) {
        const nearest = this.findNearestNodeAtPaperPoint(
          paperPoint.x,
          paperPoint.z,
          NODE_TAP_RADIUS_WORLD * 0.92,
        );
        if (nearest) {
          interactiveCursor = true;
          if (this.reachableNodes.some((item) => item.nodeId === nearest.id)) {
            hoveredReachable = nearest.id;
          }
        }
      }
    }

    this.webglBundle.diegeticUI.setHoveredReachable(hoveredReachable, NODES_BY_ID);
    this.webglBundle.renderer.domElement.style.cursor = interactiveCursor
      ? 'pointer'
      : 'grab';
  }
}
