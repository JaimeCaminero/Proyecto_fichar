import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import Brand from '../../components/Brand.jsx';
import {
  IconBuilding,
  IconCalendarPlus,
  IconClock,
  IconEdit,
  IconFile,
  IconGauge,
  IconLogout,
  IconSettings,
  IconShield,
  IconUsers,
} from '../../components/Icons.jsx';
import { BRAND } from '../../brand.js';

const ROLE_LABEL = { admin: 'Administrador', superadmin: 'Superadmin' };

/**
 * Marco del panel de administración: barra lateral fija.
 *
 * La versión anterior metía la navegación en la barra superior como pastillas
 * apiladas; con seis secciones se desbordaba y no había forma de saber dónde
 * estabas. Una barra lateral con estado activo resuelve las dos cosas y deja
 * sitio para crecer. En móvil se convierte en una tira horizontal desplazable.
 */
export default function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  const link = ({ isActive }) => `sidebar__link${isActive ? ' is-active' : ''}`;

  return (
    <div className="shell">
      <nav className="sidebar on-dark" aria-label="Administración">
        <div className="sidebar__brand">
          <Brand tone="light" size={30} as={Link} to="/admin" />
        </div>

        <div className="sidebar__group">
          <NavLink className={link} to="/admin" end>
            <IconGauge size={17} />
            Panel de control
          </NavLink>
        </div>

        {user?.role === 'superadmin' && (
          <div className="sidebar__group">
            <span className="sidebar__label">Plataforma</span>
            <NavLink className={link} to="/admin/orgs">
              <IconBuilding size={17} />
              Organizaciones
            </NavLink>
          </div>
        )}

        <div className="sidebar__group">
          <span className="sidebar__label">Gestión</span>
          <NavLink className={link} to="/admin/employees">
            <IconUsers size={17} />
            Empleados
          </NavLink>
          <NavLink className={link} to="/admin/journeys">
            <IconCalendarPlus size={17} />
            Registro manual
          </NavLink>
          <NavLink className={link} to="/admin/corrections">
            <IconEdit size={17} />
            Subsanaciones
          </NavLink>
          <NavLink className={link} to="/admin/reports">
            <IconFile size={17} />
            Informes
          </NavLink>
          <NavLink className={link} to="/admin/audit">
            <IconShield size={17} />
            Auditoría
          </NavLink>
        </div>

        {/* Solo el administrador de una organización: el superadmin no tiene una
            propia, las gestiona todas desde «Organizaciones». */}
        {user?.role === 'admin' && (
          <div className="sidebar__group">
            <span className="sidebar__label">Mi empresa</span>
            <NavLink className={link} to="/admin/organization">
              <IconSettings size={17} />
              Datos y ajustes
            </NavLink>
          </div>
        )}

        {/* El superadmin no tiene organización, así que no ficha: no le mostramos
            un enlace que solo le llevaría a una pantalla que no le aplica. */}
        {user?.role === 'admin' && (
          <div className="sidebar__group">
            <span className="sidebar__label">Personal</span>
            <NavLink className={link} to="/" end>
              <IconClock size={17} />
              Mi jornada
            </NavLink>
          </div>
        )}

        <div className="sidebar__spacer" />

        <div className="sidebar__user">
          <div>
            <div className="sidebar__user-name">{user?.fullName}</div>
            <div className="sidebar__user-role">{ROLE_LABEL[user?.role]}</div>
          </div>
          <button className="sidebar__logout" onClick={onLogout}>
            <IconLogout size={13} />
            Cerrar sesión
          </button>
        </div>
      </nav>

      <div className="shell__main">
        <main className="shell__content">
          <Outlet />
        </main>
        <footer className="app-footer">
          <div className="app-footer__inner">
            {BRAND.legal} <Link to="/privacidad">Protección de datos</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
