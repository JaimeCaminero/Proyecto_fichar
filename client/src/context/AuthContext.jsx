import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api, resetCsrf } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api('GET', '/api/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    await api('POST', '/api/auth/login', { email, password });
    const me = await api('GET', '/api/auth/me');
    setUser(me);
    return me;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('POST', '/api/auth/logout');
    } catch {
      // aunque falle, limpiamos el estado local
    }
    resetCsrf();
    setUser(null);
  }, []);

  /**
   * Recarga el usuario y los ajustes de su organización. Necesario cuando la
   * administración cambia algo que viaja en /auth/me (el horario de comida por
   * defecto o si se permite el alta manual de jornadas): sin esto el formulario
   * seguiría usando los valores anteriores hasta el siguiente inicio de sesión.
   */
  const refreshUser = useCallback(async () => {
    const me = await api('GET', '/api/auth/me');
    setUser(me);
    return me;
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
