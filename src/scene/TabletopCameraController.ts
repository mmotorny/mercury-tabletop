import * as THREE from 'three';
import {
  BOARD_SURFACE_Y,
  PAPER_WORLD_DEPTH,
  PAPER_WORLD_WIDTH,
} from '../types/tabletop3d';

export interface CameraControllerCallbacks {
  onTap?: (ndcX: number, ndcY: number) => void;
  onHover?: (ndcX: number, ndcY: number) => void;
  onRollShortcut?: () => void;
}

const MIN_DISTANCE = 5.5;
const MAX_DISTANCE = 29.0;
const MIN_TARGET_X = -15.5;
const MAX_TARGET_X = 15.5;
const MIN_TARGET_Z = -10.0;
const MAX_TARGET_Z = 10.0;
const MAX_YAW_ABS = 0.55;
const MIN_PITCH = 0.52;
const MAX_PITCH = 1.18;
const ZOOM_IN_PITCH = 0.66; // ~38 deg above horizontal when inspecting miniatures & dice close-up
const ZOOM_OUT_PITCH = 1.02; // ~58 deg above horizontal when framing full tabletop
const TAP_MAX_TRAVEL_PX = 9;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

interface ActivePointer {
  id: number;
  clientX: number;
  clientY: number;
  button: number;
}

/**
 * Smoothly damped tactile 3D tabletop camera controller supporting 1-finger ground-locked pan,
 * 2-finger pinch-zoom & twist, cursor-anchored wheel zoom, right-drag / Shift-drag tilt & yaw,
 * keyboard controls, and clean tap vs. drag delegation.
 */
export class TabletopCameraController {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly domElement: HTMLElement;
  private readonly callbacks: CameraControllerCallbacks;

  private targetX = 0;
  private targetZ = 0.25;
  private distance = 24.5;
  private yaw = 0;
  private pitchOffset = 0;

  private desiredTargetX = 0;
  private desiredTargetZ = 0.25;
  private desiredDistance = 24.5;
  private desiredYaw = 0;
  private desiredPitchOffset = 0;

  private readonly activePointers = new Map<number, ActivePointer>();
  private readonly pressedKeys = new Set<string>();

  private downClientX = 0;
  private downClientY = 0;
  private maxTravelPx = 0;
  private hadMultiTouch = false;
  private dragMode: 'none' | 'pan' | 'orbit' | 'pinch' = 'none';

  private panAnchorWorldX = 0;
  private panAnchorWorldZ = 0;
  private orbitLastX = 0;
  private orbitLastY = 0;
  private pinchPrevSpan = 0;
  private pinchPrevAngle = 0;

  private readonly scratchCamera = new THREE.PerspectiveCamera(38, 1, 0.2, 140);
  private readonly raycaster = new THREE.Raycaster();
  private readonly boardPlane = new THREE.Plane(
    new THREE.Vector3(0, 1, 0),
    -BOARD_SURFACE_Y,
  );
  private readonly hitVec = new THREE.Vector3();
  private readonly ndcVec = new THREE.Vector2();

  public constructor(
    domElement: HTMLElement,
    aspect: number,
    callbacks: CameraControllerCallbacks = {},
  ) {
    this.domElement = domElement;
    this.callbacks = callbacks;

    const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(38, safeAspect, 0.2, 140);

    const initialDist = this.computeDefaultFramingDistance(safeAspect);
    this.distance = initialDist;
    this.desiredDistance = initialDist;
    this.syncCameraTransform();

    this.domElement.style.touchAction = 'none';
    this.attachEvents();
  }

  /**
   * Computes an inviting default framing distance tailored to narrow mobile portrait
   * screens vs. wide desktop monitors.
   */
  public computeDefaultFramingDistance(aspect: number): number {
    const tanHalfV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const fitHeight = (PAPER_WORLD_DEPTH * 0.66) / tanHalfV;
    const effectiveAspect = clamp(aspect, 0.62, 1.9);
    const fitWidth = (PAPER_WORLD_WIDTH * 0.57) / (tanHalfV * effectiveAspect);
    return clamp(Math.max(fitHeight, fitWidth), 21.6, 27.8);
  }

  public setViewportAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0.05) return;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.scratchCamera.aspect = aspect;
    this.scratchCamera.updateProjectionMatrix();
  }

  public resetView(): void {
    this.desiredTargetX = 0;
    this.desiredTargetZ = 0.2;
    this.desiredDistance = this.computeDefaultFramingDistance(this.camera.aspect);
    this.desiredYaw = 0;
    this.desiredPitchOffset = 0;
  }

  public focusOnPoint(worldX: number, worldZ: number, distance?: number): void {
    this.desiredTargetX = clamp(worldX, MIN_TARGET_X, MAX_TARGET_X);
    this.desiredTargetZ = clamp(worldZ, MIN_TARGET_Z, MAX_TARGET_Z);
    if (typeof distance === 'number') {
      this.desiredDistance = clamp(distance, MIN_DISTANCE, MAX_DISTANCE);
    }
  }

  public update(dtSeconds: number): void {
    const dt = clamp(dtSeconds, 0, 0.1);
    this.applyHeldKeyboardInput(dt);

    const panSpeed = this.dragMode === 'pan' || this.dragMode === 'pinch' ? 28 : 13;
    const zoomSpeed = 14;
    const angleSpeed = 14;

    const panAlpha = 1 - Math.exp(-panSpeed * dt);
    const zoomAlpha = 1 - Math.exp(-zoomSpeed * dt);
    const angleAlpha = 1 - Math.exp(-angleSpeed * dt);

    this.targetX += (this.desiredTargetX - this.targetX) * panAlpha;
    this.targetZ += (this.desiredTargetZ - this.targetZ) * panAlpha;
    this.distance += (this.desiredDistance - this.distance) * zoomAlpha;
    this.yaw += (this.desiredYaw - this.yaw) * angleAlpha;
    this.pitchOffset += (this.desiredPitchOffset - this.pitchOffset) * angleAlpha;

    this.syncCameraTransform();
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('pointercancel', this.onPointerCancel);
    this.domElement.removeEventListener('wheel', this.onWheel);
    this.domElement.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
  }

  private computeCoupledPitch(dist: number, manualOffset: number): number {
    const norm = (dist - MIN_DISTANCE) / (MAX_DISTANCE - MIN_DISTANCE);
    const autoPitch =
      ZOOM_IN_PITCH + (ZOOM_OUT_PITCH - ZOOM_IN_PITCH) * smoothstep01(norm);
    return clamp(autoPitch + manualOffset, MIN_PITCH, MAX_PITCH);
  }

  private syncCameraTransform(): void {
    const pitch = this.computeCoupledPitch(this.distance, this.pitchOffset);
    const horiz = this.distance * Math.cos(pitch);
    const camY = BOARD_SURFACE_Y + this.distance * Math.sin(pitch);
    const camX = this.targetX + horiz * Math.sin(this.yaw);
    const camZ = this.targetZ + horiz * Math.cos(this.yaw);

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.targetX, BOARD_SURFACE_Y, this.targetZ);
    this.camera.updateMatrixWorld();
  }

  /**
   * Projects normalized device coordinates (ndcX, ndcY) onto the y = BOARD_SURFACE_Y plane
   * relative to a virtual camera centered at (0, BOARD_SURFACE_Y, 0) with given (dist, yaw, pitchOffset).
   * Because camera orientation depends only on (dist, yaw, pitch), worldHit = target + rayOffset!
   */
  private computeBoardRayOffset(
    ndcX: number,
    ndcY: number,
    dist: number,
    yaw: number,
    pitchOffset: number,
  ): { dx: number; dz: number } | null {
    const pitch = this.computeCoupledPitch(dist, pitchOffset);
    const horiz = dist * Math.cos(pitch);
    const camY = BOARD_SURFACE_Y + dist * Math.sin(pitch);

    this.scratchCamera.fov = this.camera.fov;
    this.scratchCamera.aspect = this.camera.aspect;
    this.scratchCamera.position.set(horiz * Math.sin(yaw), camY, horiz * Math.cos(yaw));
    this.scratchCamera.lookAt(0, BOARD_SURFACE_Y, 0);
    this.scratchCamera.updateProjectionMatrix();
    this.scratchCamera.updateMatrixWorld();

    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, this.scratchCamera);
    const hit = this.raycaster.ray.intersectPlane(this.boardPlane, this.hitVec);
    if (!hit) return null;
    return { dx: hit.x, dz: hit.z };
  }

  private clientToNdc(clientX: number, clientY: number): { ndcX: number; ndcY: number } {
    const rect = this.domElement.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    return {
      ndcX: ((clientX - rect.left) / w) * 2 - 1,
      ndcY: -(((clientY - rect.top) / h) * 2 - 1),
    };
  }

  private zoomTowardNdc(ndcX: number, ndcY: number, scaleFactor: number): void {
    const beforeOffset = this.computeBoardRayOffset(
      ndcX,
      ndcY,
      this.desiredDistance,
      this.desiredYaw,
      this.desiredPitchOffset,
    );
    const nextDist = clamp(this.desiredDistance * scaleFactor, MIN_DISTANCE, MAX_DISTANCE);
    this.desiredDistance = nextDist;

    if (beforeOffset) {
      const worldX = this.desiredTargetX + beforeOffset.dx;
      const worldZ = this.desiredTargetZ + beforeOffset.dz;
      const afterOffset = this.computeBoardRayOffset(
        ndcX,
        ndcY,
        nextDist,
        this.desiredYaw,
        this.desiredPitchOffset,
      );
      if (afterOffset) {
        this.desiredTargetX = clamp(worldX - afterOffset.dx, MIN_TARGET_X, MAX_TARGET_X);
        this.desiredTargetZ = clamp(worldZ - afterOffset.dz, MIN_TARGET_Z, MAX_TARGET_Z);
      }
    }
  }

  private beginSinglePointerGesture(ptr: ActivePointer, shiftKey: boolean): void {
    if (ptr.button === 2 || ptr.button === 1 || shiftKey) {
      this.dragMode = 'orbit';
      this.orbitLastX = ptr.clientX;
      this.orbitLastY = ptr.clientY;
      return;
    }

    this.dragMode = 'pan';
    const { ndcX, ndcY } = this.clientToNdc(ptr.clientX, ptr.clientY);
    const offset = this.computeBoardRayOffset(
      ndcX,
      ndcY,
      this.distance,
      this.yaw,
      this.pitchOffset,
    );
    if (offset) {
      this.panAnchorWorldX = this.targetX + offset.dx;
      this.panAnchorWorldZ = this.targetZ + offset.dz;
    } else {
      this.panAnchorWorldX = this.targetX;
      this.panAnchorWorldZ = this.targetZ;
    }
  }

  private beginTwoFingerPinch(): void {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return;
    this.dragMode = 'pinch';
    this.hadMultiTouch = true;

    const dx = pts[1].clientX - pts[0].clientX;
    const dy = pts[1].clientY - pts[0].clientY;
    this.pinchPrevSpan = Math.max(12, Math.hypot(dx, dy));
    this.pinchPrevAngle = Math.atan2(dy, dx);

    const midX = (pts[0].clientX + pts[1].clientX) * 0.5;
    const midY = (pts[0].clientY + pts[1].clientY) * 0.5;
    const { ndcX, ndcY } = this.clientToNdc(midX, midY);
    const offset = this.computeBoardRayOffset(
      ndcX,
      ndcY,
      this.desiredDistance,
      this.desiredYaw,
      this.desiredPitchOffset,
    );
    this.panAnchorWorldX = this.desiredTargetX + (offset?.dx ?? 0);
    this.panAnchorWorldZ = this.desiredTargetZ + (offset?.dz ?? 0);
  }

  private attachEvents(): void {
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('pointermove', this.onPointerMove);
    this.domElement.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('pointercancel', this.onPointerCancel);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: false });
    this.domElement.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    try {
      this.domElement.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in headless environments may omit capture support
    }

    const record: ActivePointer = {
      id: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      button: event.button,
    };
    this.activePointers.set(event.pointerId, record);

    if (this.activePointers.size === 1) {
      this.downClientX = event.clientX;
      this.downClientY = event.clientY;
      this.maxTravelPx = 0;
      this.hadMultiTouch = false;
      this.beginSinglePointerGesture(record, event.shiftKey);
    } else if (this.activePointers.size === 2) {
      this.beginTwoFingerPinch();
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const active = this.activePointers.get(event.pointerId);
    if (!active) {
      if (event.pointerType === 'mouse' && this.callbacks.onHover) {
        const { ndcX, ndcY } = this.clientToNdc(event.clientX, event.clientY);
        this.callbacks.onHover(ndcX, ndcY);
      }
      return;
    }

    active.clientX = event.clientX;
    active.clientY = event.clientY;

    if (this.activePointers.size === 1) {
      const travel = Math.hypot(
        event.clientX - this.downClientX,
        event.clientY - this.downClientY,
      );
      if (travel > this.maxTravelPx) {
        this.maxTravelPx = travel;
      }

      if (this.dragMode === 'orbit') {
        const dx = event.clientX - this.orbitLastX;
        const dy = event.clientY - this.orbitLastY;
        this.orbitLastX = event.clientX;
        this.orbitLastY = event.clientY;

        this.desiredYaw = clamp(this.desiredYaw - dx * 0.0045, -MAX_YAW_ABS, MAX_YAW_ABS);
        this.desiredPitchOffset = clamp(this.desiredPitchOffset + dy * 0.0035, -0.18, 0.22);
      } else if (this.dragMode === 'pan' && this.maxTravelPx >= 2) {
        const { ndcX, ndcY } = this.clientToNdc(event.clientX, event.clientY);
        const offset = this.computeBoardRayOffset(
          ndcX,
          ndcY,
          this.distance,
          this.yaw,
          this.pitchOffset,
        );
        if (offset) {
          this.desiredTargetX = clamp(
            this.panAnchorWorldX - offset.dx,
            MIN_TARGET_X,
            MAX_TARGET_X,
          );
          this.desiredTargetZ = clamp(
            this.panAnchorWorldZ - offset.dz,
            MIN_TARGET_Z,
            MAX_TARGET_Z,
          );
        }
      }
    } else if (this.activePointers.size >= 2) {
      const pts = Array.from(this.activePointers.values());
      const dx = pts[1].clientX - pts[0].clientX;
      const dy = pts[1].clientY - pts[0].clientY;
      const span = Math.max(12, Math.hypot(dx, dy));
      const angle = Math.atan2(dy, dx);

      const scaleFactor = this.pinchPrevSpan / span;
      this.desiredDistance = clamp(
        this.desiredDistance * scaleFactor,
        MIN_DISTANCE,
        MAX_DISTANCE,
      );

      let angleDelta = angle - this.pinchPrevAngle;
      if (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
      if (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
      this.desiredYaw = clamp(
        this.desiredYaw - angleDelta * 0.65,
        -MAX_YAW_ABS,
        MAX_YAW_ABS,
      );

      this.pinchPrevSpan = span;
      this.pinchPrevAngle = angle;

      const midX = (pts[0].clientX + pts[1].clientX) * 0.5;
      const midY = (pts[0].clientY + pts[1].clientY) * 0.5;
      const { ndcX, ndcY } = this.clientToNdc(midX, midY);
      const offset = this.computeBoardRayOffset(
        ndcX,
        ndcY,
        this.desiredDistance,
        this.desiredYaw,
        this.desiredPitchOffset,
      );
      if (offset) {
        this.desiredTargetX = clamp(
          this.panAnchorWorldX - offset.dx,
          MIN_TARGET_X,
          MAX_TARGET_X,
        );
        this.desiredTargetZ = clamp(
          this.panAnchorWorldZ - offset.dz,
          MIN_TARGET_Z,
          MAX_TARGET_Z,
        );
      }
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const ended = this.activePointers.get(event.pointerId);
    this.activePointers.delete(event.pointerId);

    if (
      ended &&
      ended.button === 0 &&
      this.activePointers.size === 0 &&
      !this.hadMultiTouch &&
      this.maxTravelPx < TAP_MAX_TRAVEL_PX
    ) {
      const { ndcX, ndcY } = this.clientToNdc(event.clientX, event.clientY);
      this.callbacks.onTap?.(ndcX, ndcY);
    }

    if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0];
      this.beginSinglePointerGesture(remaining, event.shiftKey);
    } else if (this.activePointers.size === 0) {
      this.dragMode = 'none';
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size === 0) {
      this.dragMode = 'none';
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const { ndcX, ndcY } = this.clientToNdc(event.clientX, event.clientY);
    const normalizedDelta = clamp(event.deltaY, -160, 160);
    const zoomFactor = Math.exp(normalizedDelta * 0.0014);
    this.zoomTowardNdc(ndcX, ndcY, zoomFactor);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    const key = event.key;
    if (key === ' ' || key === 'r' || key === 'R') {
      if (key === ' ') event.preventDefault();
      if (!event.repeat) {
        this.callbacks.onRollShortcut?.();
      }
      return;
    }

    if (key === '0') {
      this.resetView();
      return;
    }

    if (key === '+' || key === '=') {
      this.zoomTowardNdc(0, 0, 0.86);
      return;
    }

    if (key === '-' || key === '_') {
      this.zoomTowardNdc(0, 0, 1.16);
      return;
    }

    const lower = key.toLowerCase();
    if (
      key === 'ArrowUp' ||
      key === 'ArrowDown' ||
      key === 'ArrowLeft' ||
      key === 'ArrowRight' ||
      lower === 'w' ||
      lower === 'a' ||
      lower === 's' ||
      lower === 'd'
    ) {
      if (key.startsWith('Arrow')) {
        event.preventDefault();
      }
      this.pressedKeys.add(lower);
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.key.toLowerCase());
  };

  private readonly onWindowBlur = (): void => {
    this.pressedKeys.clear();
  };

  private applyHeldKeyboardInput(dt: number): void {
    if (this.pressedKeys.size === 0 || dt <= 0) return;

    let forward = 0;
    let right = 0;
    if (this.pressedKeys.has('arrowup') || this.pressedKeys.has('w')) forward += 1;
    if (this.pressedKeys.has('arrowdown') || this.pressedKeys.has('s')) forward -= 1;
    if (this.pressedKeys.has('arrowright') || this.pressedKeys.has('d')) right += 1;
    if (this.pressedKeys.has('arrowleft') || this.pressedKeys.has('a')) right -= 1;

    if (forward === 0 && right === 0) return;

    const speed = (0.55 * this.distance + 4.5) * dt;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);

    // Camera looks toward (-sin(yaw), -cos(yaw)) on the X-Z plane
    const worldDx = right * cosY - forward * sinY;
    const worldDz = -right * sinY - forward * cosY;

    this.desiredTargetX = clamp(
      this.desiredTargetX + worldDx * speed,
      MIN_TARGET_X,
      MAX_TARGET_X,
    );
    this.desiredTargetZ = clamp(
      this.desiredTargetZ + worldDz * speed,
      MIN_TARGET_Z,
      MAX_TARGET_Z,
    );
  }
}
