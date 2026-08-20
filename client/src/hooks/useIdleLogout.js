import { useEffect, useRef } from 'react';

/**
 * Minutos de inactividad antes de cerrar la sesión.
 *
 * Se exporta para que los textos de la interfaz y de la información legal salgan
 * de aquí: antes el número estaba escrito a mano en cinco sitios y cambiarlo
 * dejaba la mitad mintiendo.
 *
 * Diez minutos es el equilibrio: sigue protegiendo un equipo compartido —un
 * mostrador, una tablet de taller— pero no expulsa a quien está rellenando el
 * motivo de una subsanación o leyendo su registro del mes.
 */
export const IDLE_MINUTES = 10;

const IDLE_LIMIT_MS = IDLE_MINUTES * 60 * 1000;

/**
 * Se escuchan también los eventos táctiles y de puntero: en un móvil no hay
 * `mousemove`, y sin ellos la sesión se cerraría a los diez minutos aunque la
 * persona estuviera usando la aplicación.
 */
const ACTIVITY_EVENTS = [
  'mousemove',
  'mousedown',
  'keydown',
  'scroll',
  'wheel',
  'touchstart',
  'touchmove',
  'pointerdown',
];

/**
 * Cierra la sesión automáticamente tras `IDLE_MINUTES` sin actividad de ratón,
 * teclado o pantalla táctil (requisito de seguridad: equipo compartido).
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
