import { useEffect, useRef } from 'react';

const IDLE_LIMIT_MS = 2 * 60 * 1000; // 2 minutos de inactividad
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel'];

/**
 * Cierra la sesión automáticamente tras 2 minutos sin actividad
 * de ratón o teclado (requisito de seguridad: equipo compartido).
 */
export function useIdleLogout(onIdle, enabled = true) {
  const timer = useRef(null);
  const callback = useRef(onIdle);
  callback.current = onIdle;

  useEffect(() => {
    if (!enabled) return undefined;

    const reset = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => callback.current(), IDLE_LIMIT_MS);
    };

    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();

    return () => {
      clearTimeout(timer.current);
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [enabled]);
}
