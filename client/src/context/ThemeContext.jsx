import { createContext, useCallback, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'jornada.theme';
const ThemeContext = createContext(null);

/**
 * Tema de la aplicación: claro, oscuro o el del sistema.
 *
 * Los diseños traen un control de dos posiciones (claro/oscuro), pero se añade
 * «sistema» como tercera y valor por defecto: sin ella no hay forma de indicar
 * «lo que prefiera el equipo», y el control aparecería con las dos opciones
 * apagadas mientras nadie hubiera elegido.
 *
 * La elección se guarda en el navegador, no en el servidor: es una preferencia de
 * visualización del dispositivo (un mismo turno se ficha desde el mostrador de día
 * y desde el móvil de noche) y no un dato que haya que conservar de la persona.
 */
export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch {
      return 'system';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    // Con «sistema» se quita el atributo y decide la media query de la hoja de
    // estilos; así no hay que replicar aquí la lógica de preferencia del SO.
    if (preference === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', preference);

    try {
      if (preference === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      // Navegación privada o almacenamiento bloqueado: el tema sigue aplicándose
      // en esta sesión, simplemente no se recuerda.
    }
  }, [preference]);

  const setTheme = useCallback((value) => {
    setPreference(value === 'light' || value === 'dark' ? value : 'system');
  }, []);

  return (
    <ThemeContext.Provider value={{ preference, setTheme }}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
