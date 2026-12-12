import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { MAP_HEIGHT, MAP_WIDTH } from '../types/map';

export const MIN_SCALE = 0.45;
export const MAX_SCALE = 4.5;
const ZOOM_STEP = 1.28;
const PAN_KEY_STEP = 90;
const DRAG_THRESHOLD_PX = 5;

export interface ViewportState {
  scale: number;
  translateX: number;
  translateY: number;
}

export interface UseMapViewportResult {
  viewport: ViewportState;
  isDragging: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  handlers: {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void;
  };
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  centerOnPoint: (mapX: number, mapY: number, targetScale?: number) => void;
  consumeClickSuppression: () => boolean;
}

function getContainerSize(el: HTMLDivElement | null): { width: number; height: number } {
  if (!el) {
    return { width: 1100, height: 700 };
  }
  const rect = el.getBoundingClientRect();
  return {
    width: rect.width > 0 ? rect.width : 1100,
    height: rect.height > 0 ? rect.height : 700,
  };
}

function getEffectiveMinScale(containerWidth: number): number {
  // Ensure 3 horizontal tiles [-1, 0, +1] always exceed viewport width with ample margin
  return Math.max(MIN_SCALE, containerWidth / (MAP_WIDTH * 1.85));
}

export function clampScale(scale: number, containerWidth = 1100): number {
  const min = getEffectiveMinScale(containerWidth);
  return Math.min(MAX_SCALE, Math.max(min, scale));
}

/**
 * Normalize translateX modulo (MAP_WIDTH * scale) so the primary tile [0, MAP_WIDTH]
 * stays centered within [-W/2, +W/2) of the viewport center, enabling infinite
 * seamless East-West Pacific wraparound across tiles [-1, 0, +1].
 */
export function wrapTranslateX(translateX: number, scale: number, containerWidth: number): number {
  const tileWidth = MAP_WIDTH * scale;
  if (tileWidth <= 0) return translateX;
  const halfTile = tileWidth / 2;
  const centerOffset = translateX + halfTile - containerWidth / 2;
  const wrappedOffset = ((((centerOffset + halfTile) % tileWidth) + tileWidth) % tileWidth) - halfTile;
  return containerWidth / 2 + wrappedOffset - halfTile;
}

/**
 * Gently clamp translateY so the viewport vertical center stays within [0, MAP_HEIGHT],
 * allowing Arctic and Southern Ocean lanes to center cleanly while never losing the chart.
 */
export function clampTranslateY(translateY: number, scale: number, containerHeight: number): number {
  const minTranslateY = containerHeight / 2 - MAP_HEIGHT * scale;
  const maxTranslateY = containerHeight / 2;
  return Math.min(maxTranslateY, Math.max(minTranslateY, translateY));
}

function computeInitialViewport(width: number, height: number): ViewportState {
  // Fit nicely on both mobile portrait and desktop widescreen, initially centered on Atlantic/Europe
  const fitHeightScale = (height * 0.92) / MAP_HEIGHT;
  const fitWidthScale = (width * 0.98) / MAP_WIDTH;
  const isCompact = width < 768;
  const rawScale = isCompact
    ? Math.max(0.68, fitHeightScale * 0.95)
    : Math.max(fitWidthScale, fitHeightScale * 0.88);
  const scale = clampScale(rawScale, width);
  // Focus around Prime Meridian / Europe-Atlantic corridor (mapX ~ 1030, mapY ~ 390)
  const focusX = MAP_WIDTH * 0.52;
  const focusY = MAP_HEIGHT * 0.43;
  const translateX = wrapTranslateX(width / 2 - focusX * scale, scale, width);
  const translateY = clampTranslateY(height / 2 - focusY * scale, scale, height);
  return { scale, translateX, translateY };
}

export function useMapViewport(): UseMapViewportResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<ViewportState>(() => computeInitialViewport(1100, 700));
  const [isDragging, setIsDragging] = useState(false);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragDistanceRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const initializedSizeRef = useRef(false);

  const normalizeViewport = useCallback(
    (next: ViewportState, width?: number, height?: number): ViewportState => {
      const size =
        width !== undefined && height !== undefined
          ? { width, height }
          : getContainerSize(containerRef.current);
      const scale = clampScale(next.scale, size.width);
      return {
        scale,
        translateX: wrapTranslateX(next.translateX, scale, size.width),
        translateY: clampTranslateY(next.translateY, scale, size.height),
      };
    },
    [],
  );

  // Calibrate initial viewport to actual DOM container dimensions on mount & resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const syncSize = () => {
      const { width, height } = getContainerSize(el);
      if (!initializedSizeRef.current && rectHasRealSize(el)) {
        initializedSizeRef.current = true;
        setViewport(computeInitialViewport(width, height));
      } else {
        setViewport((prev) => normalizeViewport(prev, width, height));
      }
    };

    syncSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => syncSize());
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', syncSize);
    return () => window.removeEventListener('resize', syncSize);
  }, [normalizeViewport]);

  // Non-passive wheel zoom anchored at cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const width = rect.width > 0 ? rect.width : 1100;
      const height = rect.height > 0 ? rect.height : 700;
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      // Smooth exponential wheel factor handling trackpads and mouse wheels alike
      const delta = -e.deltaY;
      const zoomFactor = Math.exp(Math.max(-0.45, Math.min(0.45, delta * 0.0018)));

      setViewport((prev) => {
        const nextScale = clampScale(prev.scale * zoomFactor, width);
        if (nextScale === prev.scale) return prev;
        const mapX = (cursorX - prev.translateX) / prev.scale;
        const mapY = (cursorY - prev.translateY) / prev.scale;
        return {
          scale: nextScale,
          translateX: wrapTranslateX(cursorX - mapX * nextScale, nextScale, width),
          translateY: clampTranslateY(cursorY - mapY * nextScale, nextScale, height),
        };
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const zoomAroundPoint = useCallback(
    (factor: number, anchorX?: number, anchorY?: number) => {
      const { width, height } = getContainerSize(containerRef.current);
      const cx = anchorX ?? width / 2;
      const cy = anchorY ?? height / 2;

      setViewport((prev) => {
        const nextScale = clampScale(prev.scale * factor, width);
        const mapX = (cx - prev.translateX) / prev.scale;
        const mapY = (cy - prev.translateY) / prev.scale;
        return normalizeViewport(
          {
            scale: nextScale,
            translateX: cx - mapX * nextScale,
            translateY: cy - mapY * nextScale,
          },
          width,
          height,
        );
      });
    },
    [normalizeViewport],
  );

  const zoomIn = useCallback(() => {
    zoomAroundPoint(ZOOM_STEP);
  }, [zoomAroundPoint]);

  const zoomOut = useCallback(() => {
    zoomAroundPoint(1 / ZOOM_STEP);
  }, [zoomAroundPoint]);

  const resetView = useCallback(() => {
    const { width, height } = getContainerSize(containerRef.current);
    setViewport(computeInitialViewport(width, height));
  }, []);

  const centerOnPoint = useCallback(
    (mapX: number, mapY: number, targetScale?: number) => {
      const { width, height } = getContainerSize(containerRef.current);
      setViewport((prev) => {
        const nextScale = clampScale(targetScale ?? prev.scale, width);
        return {
          scale: nextScale,
          translateX: wrapTranslateX(width / 2 - mapX * nextScale, nextScale, width),
          translateY: clampTranslateY(height / 2 - mapY * nextScale, nextScale, height),
        };
      });
    },
    [],
  );

  // Keyboard navigation shortcuts (+/=, -, 0, Arrow keys) when not typing into inputs
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      switch (e.key) {
        case '+':
        case '=':
          e.preventDefault();
          zoomIn();
          break;
        case '-':
        case '_':
          e.preventDefault();
          zoomOut();
          break;
        case '0':
          e.preventDefault();
          resetView();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          setViewport((prev) =>
            normalizeViewport({ ...prev, translateX: prev.translateX + PAN_KEY_STEP }),
          );
          break;
        case 'ArrowRight':
          e.preventDefault();
          setViewport((prev) =>
            normalizeViewport({ ...prev, translateX: prev.translateX - PAN_KEY_STEP }),
          );
          break;
        case 'ArrowUp':
          e.preventDefault();
          setViewport((prev) =>
            normalizeViewport({ ...prev, translateY: prev.translateY + PAN_KEY_STEP }),
          );
          break;
        case 'ArrowDown':
          e.preventDefault();
          setViewport((prev) =>
            normalizeViewport({ ...prev, translateY: prev.translateY - PAN_KEY_STEP }),
          );
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [normalizeViewport, resetView, zoomIn, zoomOut]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const pointers = activePointersRef.current;
    if (pointers.size === 0) {
      dragDistanceRef.current = 0;
      suppressNextClickRef.current = false;
    }

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events in tests without pointer capture support
    }
  }, []);

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const pointers = activePointersRef.current;
      const prevPoint = pointers.get(e.pointerId);
      if (!prevPoint) return;

      if (pointers.size === 1) {
        const dx = e.clientX - prevPoint.x;
        const dy = e.clientY - prevPoint.y;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        dragDistanceRef.current += Math.hypot(dx, dy);
        if (dragDistanceRef.current > DRAG_THRESHOLD_PX) {
          suppressNextClickRef.current = true;
          setIsDragging(true);
        }

        if (dx !== 0 || dy !== 0) {
          setViewport((prev) =>
            normalizeViewport({
              scale: prev.scale,
              translateX: prev.translateX + dx,
              translateY: prev.translateY + dy,
            }),
          );
        }
      } else if (pointers.size >= 2) {
        // Multi-touch 2-finger pinch-to-zoom & pan
        const entries = Array.from(pointers.entries());
        const [idA, ptA] = entries[0];
        const [idB, ptB] = entries[1];

        const nextA = idA === e.pointerId ? { x: e.clientX, y: e.clientY } : ptA;
        const nextB = idB === e.pointerId ? { x: e.clientX, y: e.clientY } : ptB;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        suppressNextClickRef.current = true;
        setIsDragging(true);

        const prevMidX = (ptA.x + ptB.x) / 2;
        const prevMidY = (ptA.y + ptB.y) / 2;
        const nextMidX = (nextA.x + nextB.x) / 2;
        const nextMidY = (nextA.y + nextB.y) / 2;

        const prevDist = Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y);
        const nextDist = Math.hypot(nextB.x - nextA.x, nextB.y - nextA.y);

        const el = containerRef.current;
        const rect = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: 1100, height: 700 };
        const width = rect.width > 0 ? rect.width : 1100;
        const height = rect.height > 0 ? rect.height : 700;

        const localPrevX = prevMidX - rect.left;
        const localPrevY = prevMidY - rect.top;
        const localNextX = nextMidX - rect.left;
        const localNextY = nextMidY - rect.top;

        const pinchRatio = prevDist > 8 && nextDist > 8 ? nextDist / prevDist : 1;

        setViewport((prev) => {
          const nextScale = clampScale(prev.scale * pinchRatio, width);
          const mapX = (localPrevX - prev.translateX) / prev.scale;
          const mapY = (localPrevY - prev.translateY) / prev.scale;
          return {
            scale: nextScale,
            translateX: wrapTranslateX(localNextX - mapX * nextScale, nextScale, width),
            translateY: clampTranslateY(localNextY - mapY * nextScale, nextScale, height),
          };
        });
      }
    },
    [normalizeViewport],
  );

  const finishPointer = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = activePointersRef.current;
    pointers.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic events in tests
    }
    if (pointers.size === 0) {
      setIsDragging(false);
    }
  }, []);

  const consumeClickSuppression = useCallback(() => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    viewport,
    isDragging,
    containerRef,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishPointer,
      onPointerCancel: finishPointer,
    },
    zoomIn,
    zoomOut,
    resetView,
    centerOnPoint,
    consumeClickSuppression,
  };
}

function rectHasRealSize(el: HTMLDivElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
