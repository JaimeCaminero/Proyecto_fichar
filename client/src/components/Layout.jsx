import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import Brand from './Brand.jsx';
import { IconLogout, IconShield } from './Icons.jsx';
import { BRAND } from '../brand.js';

const ROLE_LABEL = { employee: 'Empleado', admin: 'Administrador', superadmin: 'Superadmin' };

/**
 * Marco de la vista de empleado: barra superior mínima y contenido centrado.
 * El panel de administración usa su propio marco con barra lateral (AdminLayout).
 *
 * La barra y el pie ocupan el ancho completo para que sus filetes lleguen a los
 * bordes, pero su contenido se alinea con el de la página mediante `__inner`.
 */
export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="shell">
      <div className="shell__main">
        <header className="topbar">
          <div className="topbar__inner">
            <Brand size={30} as={Link} to="/" />

            <div className="topbar__user">
              {isAdmin && (
                <Link className="btn btn--secondary btn--sm" to="/admin/employees">
                  <IconShield size={15} />
                  Administración
                </Link>
              )}
              <span className="topbar__user-name">{user?.fullName}</span>
              <span className="muted small">{ROLE_LABEL[user?.role]}</span>
              <button className="btn btn--ghost btn--sm" onClick={onLogout}>
                <IconLogout size={15} />
                Salir
              </button>
            </div>
          </div>
        </header>

        <main className="shell__content">{children}</main>

        <footer className="app-footer">
          <div className="app-footer__inner">
            {BRAND.legal} La sesión se cierra automáticamente tras 2 minutos de inactividad.{' '}
            <Link to="/privacidad">Protección de datos</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
