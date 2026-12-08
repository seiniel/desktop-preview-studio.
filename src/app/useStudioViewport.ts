import { useCallback, useEffect, useState, type RefObject } from 'react';
import type {
  DetectedOrientation,
  OrientationPreference,
} from '../types/studio';

type LockableScreenOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'portrait') => Promise<void>;
};

export interface UseStudioViewportResult {
  isDesktopLayout: boolean;
  detectedOrientation: DetectedOrientation;
  orientationPreference: OrientationPreference;
  effectiveOrientation: DetectedOrientation;
  isLandscapePriority: boolean;
  isFullscreen: boolean;
  isCleanMode: boolean;
  viewportNotice: string | null;
  setOrientationPreference: (next: OrientationPreference) => Promise<void>;
  toggleCleanMode: () => void;
  toggleFullscreen: (targetRef: RefObject<HTMLElement | null>) => Promise<void>;
  exitExtendedView: () => Promise<void>;
  clearViewportNotice: () => void;
}

function getDetectedOrientation(): DetectedOrientation {
  if (typeof window === 'undefined') {
    return 'portrait';
  }
  return window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait';
}

export function useStudioViewport(): UseStudioViewportResult {
  const [isDesktopLayout, setIsDesktopLayout] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  const [detectedOrientation, setDetectedOrientation] =
    useState<DetectedOrientation>(getDetectedOrientation);
  const [orientationPreference, setOrientationPreferenceState] =
    useState<OrientationPreference>('auto');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isCleanMode, setIsCleanMode] = useState<boolean>(false);
  const [viewportNotice, setViewportNotice] = useState<string | null>(null);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setIsDesktopLayout(event.matches);
    };

    setIsDesktopLayout(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleMediaChange);
    return () => mediaQuery.removeEventListener('change', handleMediaChange);
  }, []);

  useEffect(() => {
    const updateOrientation = () => {
      setDetectedOrientation(getDetectedOrientation());
    };

    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setIsCleanMode(false);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const setOrientationPreference = useCallback(
    async (next: OrientationPreference) => {
      setOrientationPreferenceState(next);
      setViewportNotice(null);

      const orientationApi = window.screen?.orientation as
        | LockableScreenOrientation
        | undefined;

      if (next === 'auto') {
        try {
          orientationApi?.unlock?.();
        } catch {
          // Algunos navegadores embebidos no permiten desbloquear orientación.
        }
        setViewportNotice('Orientación en modo automático del dispositivo.');
        return;
      }

      if (orientationApi && typeof orientationApi.lock === 'function') {
        try {
          await orientationApi.lock(next);
          setViewportNotice(
            next === 'landscape'
              ? 'Orientación horizontal solicitada al navegador.'
              : 'Orientación vertical solicitada al navegador.',
          );
          return;
        } catch {
          setViewportNotice(
            `El navegador o iframe restringe el bloqueo físico de orientación; se aplica la prioridad manual (${
              next === 'landscape' ? 'horizontal' : 'vertical'
            }).`,
          );
          return;
        }
      }

      setViewportNotice(
        `Screen Orientation API no disponible aquí; se aplica la prioridad manual (${
          next === 'landscape' ? 'horizontal' : 'vertical'
        }).`,
      );
    },
    [],
  );

  const toggleCleanMode = useCallback(() => {
    setIsCleanMode((prev) => {
      const next = !prev;
      setViewportNotice(
        next
          ? 'Modo limpio activado: controles secundarios ocultos.'
          : 'Modo limpio desactivado.',
      );
      return next;
    });
  }, []);

  const toggleFullscreen = useCallback(
    async (targetRef: RefObject<HTMLElement | null>) => {
      setViewportNotice(null);

      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
          setIsFullscreen(false);
          setIsCleanMode(false);
          setViewportNotice('Saliste de pantalla completa.');
        } catch {
          setIsFullscreen(false);
          setIsCleanMode(false);
        }
        return;
      }

      const targetEl = targetRef.current ?? document.documentElement;
      if (typeof targetEl.requestFullscreen !== 'function') {
        setIsCleanMode(true);
        setViewportNotice(
          'Fullscreen API no está disponible en este entorno; se activó el modo limpio como alternativa accesible.',
        );
        return;
      }

      try {
        await targetEl.requestFullscreen();
        setIsFullscreen(true);
        setIsCleanMode(true);
        setViewportNotice('Pantalla completa activada.');
      } catch {
        setIsCleanMode(true);
        setViewportNotice(
          'El navegador o iframe bloqueó Fullscreen API; se activó el modo limpio como alternativa.',
        );
      }
    },
    [],
  );

  const exitExtendedView = useCallback(async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Fallback abajo si exitFullscreen falla
      }
    }
    setIsFullscreen(false);
    setIsCleanMode(false);
    setViewportNotice('Vista estándar restaurada.');
  }, []);

  const clearViewportNotice = useCallback(() => {
    setViewportNotice(null);
  }, []);

  const effectiveOrientation: DetectedOrientation =
    orientationPreference === 'auto'
      ? detectedOrientation
      : orientationPreference;

  const isLandscapePriority =
    !isDesktopLayout && effectiveOrientation === 'landscape';

  return {
    isDesktopLayout,
    detectedOrientation,
    orientationPreference,
    effectiveOrientation,
    isLandscapePriority,
    isFullscreen,
    isCleanMode,
    viewportNotice,
    setOrientationPreference,
    toggleCleanMode,
    toggleFullscreen,
    exitExtendedView,
    clearViewportNotice,
  };
}
