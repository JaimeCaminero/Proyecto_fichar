import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from './AuthContext.jsx';

const ClockContext = createContext(null);

/**
 * Estado de fichaje compartido por toda la aplicación.
 *
 * Vive aquí y no en la pantalla del panel porque en el diseño los botones de
 * fichar están en la barra superior, disponibles desde cualquier pantalla. Con un
 * único proveedor hay una sola consulta de estado y un solo sitio donde se decide
 * qué transición está permitida, en vez de que cada pantalla lo resuelva por su
 * cuenta y acaben discrepando.
 *
 * El superadministrador de la plataforma no tiene organización, así que no ficha:
 * para él el proveedor queda inactivo y no lanza ninguna consulta.
 */
export function ClockProvider({ children }) {
  const { user } = useAuth();
  const canClock = Boolean(user && user.role !== 'superadmin' && user.orgId);

  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tick, setTick] = useState(() => new Date());
  // Desfase entre el reloj del equipo y la hora oficial del servidor. Lo que se
  // muestra en pantalla no depende del reloj local, que puede estar mal.
  const [offsetMs, setOffsetMs] = useState(0);

  const refresh = useCallback(async () => {
    if (!canClock) return null;
    try {
      const st = await api('GET', '/api/clock/status');
      setStatus(st);
      setOffsetMs(new Date(st.serverTime).getTime() - Date.now());
      setError('');
      return st;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }, [canClock]);

  useEffect(() => { refresh(); }, [refresh]);

  // Un tic por segundo para los contadores en vivo.
  useEffect(() => {
    const iv = setInterval(() => setTick(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  const punch = useCallback(
    async (type) => {
      setBusy(true);
      setError('');
      setNotice('');
      try {
        const r = await api('POST', '/api/clock/punch', { type });
        await refresh();
        return r;
      } catch (err) {
        setError(err.message);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [refresh]
  );

  const value = useMemo(
    () => ({
      canClock,
      status,
      state: status?.state ?? 'out',
      allowed: status?.allowedActions ?? {},
      lastEvent: status?.lastEvent ?? null,
      serverNow: new Date(tick.getTime() + offsetMs),
      busy,
      error,
      notice,
      setNotice,
      setError,
      punch,
      refresh,
    }),
    [canClock, status, tick, offsetMs, busy, error, notice, punch, refresh]
  );

  return <ClockContext.Provider value={value}>{children}</ClockContext.Provider>;
}

export function useClock() {
  return useContext(ClockContext);
}
