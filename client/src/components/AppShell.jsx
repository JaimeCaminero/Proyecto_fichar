import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import Brand from './Brand.jsx';
import QuickClock from './QuickClock.jsx';
import {
  IconBuilding,
  IconCalendarPlus,
  IconClock,
  IconEdit,
  IconFile,
  IconGauge,
  IconLogout,
  IconMenu,
  IconX,
  IconSettings,
  IconShield,
  IconUsers,
} from './Icons.jsx';
import { BRAND } from '../brand.js';
import { IDLE_MINUTES } from '../hooks/useIdleLogout.js';

const ROLE_LABEL = {
  employee: 'Empleado',
  admin: 'Administrador',
  superadmin: 'Administrador de la plataforma',
  worker_rep: 'Representación legal',
};

/** Iniciales para el avatar. Sin fotos: es un dato personal más que conservar. */
export function initialsOf(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/**
 * Menú de cada rol. Se declara como datos y no como JSX repetido para que sea
 * evidente de un vistazo quién ve qué: es la primera cosa que hay que poder
 * auditar en una aplicación con tres niveles de acceso.
 *
 * Ojo: esto solo decide lo que se DIBUJA. Cada ruta se protege además en el
 * enrutador y en el API; ocultar un enlace nunca es una medida de seguridad.
 */
const NAV = {
  employee: [
    {
      items: [
        { to: '/', label: 'Panel de control', icon: IconGauge, end: true },
        { to: '/registro', label: 'Registro de horas', icon: IconClock },
        { to: '/perfil', label: 'Mi perfil', icon: IconSettings },
      ],
    },
  ],
  admin: [
    {
      items: [
        { to: '/', label: 'Panel de control', icon: IconGauge, end: true },
        { to: '/registro', label: 'Mi registro', icon: IconClock },
      ],
    },
    {
      label: 'Organización',
      items: [
        { to: '/admin', label: 'Panel de equipo', icon: IconUsers, end: true },
        { to: '/admin/employees', label: 'Equipo', icon: IconUsers },
        { to: '/admin/journeys', label: 'Registro manual', icon: IconCalendarPlus },
        { to: '/admin/corrections', label: 'Subsanaciones', icon: IconEdit },
        { to: '/admin/calendar', label: 'Calendario y ausencias', icon: IconClock },
      ],
    },
    {
      label: 'Cumplimiento',
      items: [
        { to: '/admin/reports', label: 'Informes', icon: IconFile },
        { to: '/admin/documents', label: 'Documentación', icon: IconFile },
        { to: '/admin/audit', label: 'Auditoría', icon: IconShield },
      ],
    },
    {
      label: 'Mi empresa',
      items: [
        { to: '/admin/organization', label: 'Datos y ajustes', icon: IconBuilding },
        { to: '/perfil', label: 'Mi perfil', icon: IconSettings },
      ],
    },
  ],
  // Representación legal de los trabajadores (art. 34.9 ET): SOLO consulta.
  // No ficha por nadie, no subsana y no da de alta ni de baja. Además ficha lo
  // suyo como cualquier otra persona de la plantilla.
  worker_rep: [
    {
      items: [
        { to: '/', label: 'Panel de control', icon: IconGauge, end: true },
        { to: '/registro', label: 'Mi registro', icon: IconClock },
      ],
    },
    {
      label: 'Representación legal',
      items: [
        { to: '/admin', label: 'Registro de la plantilla', icon: IconUsers, end: true },
        { to: '/admin/reports', label: 'Informes', icon: IconFile },
      ],
    },
    {
      items: [{ to: '/perfil', label: 'Mi perfil', icon: IconSettings }],
    },
  ],
  superadmin: [
    {
      label: 'Plataforma',
      items: [
        { to: '/admin', label: 'Panel global', icon: IconGauge, end: true },
        { to: '/admin/orgs', label: 'Organizaciones', icon: IconBuilding },
      ],
    },
    {
      label: 'Gestión',
      items: [
        { to: '/admin/employees', label: 'Usuarios', icon: IconUsers },
        { to: '/admin/journeys', label: 'Registro manual', icon: IconCalendarPlus },
        { to: '/admin/corrections', label: 'Subsanaciones', icon: IconEdit },
      ],
    },
    {
      label: 'Cumplimiento',
      items: [
        { to: '/admin/reports', label: 'Informes', icon: IconFile },
        { to: '/admin/documents', label: 'Documentación', icon: IconFile },
        { to: '/admin/audit', label: 'Auditoría', icon: IconShield },
      ],
    },
    {
      items: [{ to: '/perfil', label: 'Mi perfil', icon: IconSettings }],
    },
  ],
};

/**
 * Marco único de la aplicación: barra lateral y barra superior, iguales para los
 * tres roles como en los diseños. Antes había dos marcos distintos (uno para el
 * empleado y otro para administración) y eso hacía que la aplicación pareciera
 * dos productos pegados.
 */
export default function AppShell({ children, search = null }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // En móvil la barra lateral es un cajón deslizante. Se cierra al navegar: si no,
  // taparía la pantalla a la que se acaba de llegar.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  // Con el cajón abierto se bloquea el desplazamiento del fondo, que en móvil es
  // lo que hace que un menú se sienta como un panel y no como una capa suelta.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  const groups = NAV[user?.role] ?? NAV.employee;

  return (
    <div className="shell">
      {/* Fondo del cajón. Solo existe en móvil: en escritorio queda oculto. */}
      <div
        className={`sidebar__overlay${menuOpen ? ' is-open' : ''}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />

      <nav
        className={`sidebar${menuOpen ? ' is-open' : ''}`}
        aria-label="Navegación principal"
      >
        <div className="sidebar__brand">
          <Brand size={32} as={Link} to="/" />
          <button
            className="btn btn--ghost btn--icon btn--sm sidebar__close"
            onClick={() => setMenuOpen(false)}
            aria-label="Cerrar el menú"
          >
            <IconX size={18} />
          </button>
        </div>

        {groups.map((group, i) => (
          <div className="sidebar__group" key={group.label ?? `g${i}`}>
            {group.label && <span className="sidebar__label label-sm">{group.label}</span>}
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) => `sidebar__link${isActive ? ' is-active' : ''}`}
              >
                <Icon size={18} />
                {label}
              </NavLink>
            ))}
          </div>
        ))}

        <div className="sidebar__spacer" />

        <div className="sidebar__foot">
          <div className="sidebar__user">
            <span className="avatar avatar--sm">{initialsOf(user?.fullName)}</span>
            <span style={{ minWidth: 0 }}>
              <span className="sidebar__user-name">{user?.fullName}</span>
              <span className="sidebar__user-role">{ROLE_LABEL[user?.role]}</span>
            </span>
          </div>
          <button className="btn btn--secondary btn--sm btn--block" onClick={onLogout}>
            <IconLogout size={15} />
            Cerrar sesión
          </button>
        </div>
      </nav>

      <div className="shell__main">
        <header className="topbar">
          <div className="topbar__inner">
            <button
              className="btn btn--ghost btn--icon topbar__menu"
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir el menú"
              aria-expanded={menuOpen}
            >
              <IconMenu size={20} />
            </button>

            {/* La marca solo aparece aquí en móvil, donde la barra lateral está
                oculta y si no no quedaría nada que identifique la aplicación. */}
            <Brand size={28} as={Link} to="/" className="topbar__brand" compact />

            {search ?? <span className="grow" />}

            <div className="topbar__user">
              {/* En escritorio este envoltorio no existe (display: contents), así
                  que los botones quedan igual que antes. En móvil se convierte en
                  la barra inferior fija, al alcance del pulgar. */}
              <div className="topbar__quick">
                <QuickClock />
              </div>
              <Link to="/perfil" className="avatar" title={user?.fullName} aria-label="Mi perfil">
                {initialsOf(user?.fullName)}
              </Link>
            </div>
          </div>
        </header>

        <main className="shell__content">{children}</main>

        <footer className="app-footer">
          <div className="app-footer__inner">
            {BRAND.legal}{' '}
            {user?.role !== 'superadmin' && (
              <>La sesión se cierra automáticamente tras {IDLE_MINUTES} minutos de inactividad. </>
            )}
            <Link to="/privacidad">Protección de datos</Link>
            {' · '}
            <Link to="/perfil">Preferencias</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
