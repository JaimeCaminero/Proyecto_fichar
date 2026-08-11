import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Layout({ title, nav, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <h1>{title}</h1>
        {nav}
        <div className="user-info">
          {user?.fullName} ({user?.role === 'employee' ? 'Empleado' : user?.role === 'admin' ? 'Administrador' : 'Superadmin'})
          {' · '}
          <button className="linklike" onClick={onLogout}>Cerrar sesión</button>
        </div>
      </header>
      <main className="main-content">{children}</main>
      <footer className="main-content muted" style={{ paddingTop: 0 }}>
        <small>
          Registro conforme al art. 34.9 ET y RD-ley 8/2019. La sesión se cierra automáticamente
          tras 2 minutos de inactividad.
          {user?.role === 'admin' && <> · <Link to="/admin/employees">Panel de administración</Link></>}
        </small>
      </footer>
    </div>
  );
}
