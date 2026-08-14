import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

/**
 * Organización sobre la que trabaja una pantalla de administración.
 *
 * Un `admin` opera siempre sobre la suya y no ve selector. El `superadmin` no
 * tiene organización propia, así que elige una: hasta que la haya elegido,
 * `ready` es false y las pantallas NO deben pedir datos. Antes lanzaban la
 * primera petición sin `orgId` y el panel abría con un error rojo en pantalla.
 */
export function useOrgScope() {
  const { user } = useAuth();
  const isSuper = user?.role === 'superadmin';

  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isSuper) return;
    api('GET', '/api/orgs')
      .then((r) => {
        setOrgs(r.organizations);
        if (r.organizations[0]) setOrgId(String(r.organizations[0].id));
      })
      .catch((e) => setError(e.message));
  }, [isSuper]);

  const ready = !isSuper || orgId !== '';
  /** Sufijo de query para las rutas que aceptan `orgId` (vacío si no es superadmin). */
  const qs = isSuper && orgId ? `?orgId=${orgId}` : '';

  return {
    isSuper,
    orgs,
    orgId,
    setOrgId,
    ready,
    qs,
    error,
    /** true cuando el superadmin no tiene ninguna organización dada de alta. */
    noOrgs: isSuper && orgs.length === 0,
  };
}
