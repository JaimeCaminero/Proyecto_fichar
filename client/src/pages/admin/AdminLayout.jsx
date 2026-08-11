import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import Layout from '../../components/Layout.jsx';

export default function AdminLayout() {
  const { user } = useAuth();

  const nav = (
    <nav>
      {user?.role === 'superadmin' && (
        <NavLink to="/admin/orgs">Organizaciones</NavLink>
      )}
      <NavLink to="/admin/employees">Empleados</NavLink>
      <NavLink to="/admin/corrections">Subsanaciones</NavLink>
      <NavLink to="/admin/audit">Auditoría</NavLink>
      <NavLink to="/admin/reports">Informes</NavLink>
      <NavLink to="/">Mi jornada</NavLink>
    </nav>
  );

  return (
    <Layout title="Panel de administración" nav={nav}>
      <Outlet />
    </Layout>
  );
}
