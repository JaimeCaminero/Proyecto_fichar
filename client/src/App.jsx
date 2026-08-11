import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { useIdleLogout } from './hooks/useIdleLogout.js';
import Login from './pages/Login.jsx';
import SetPassword from './pages/SetPassword.jsx';
import Dashboard from './pages/Dashboard.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Organizations from './pages/admin/Organizations.jsx';
import Employees from './pages/admin/Employees.jsx';
import Corrections from './pages/admin/Corrections.jsx';
import AuditLog from './pages/admin/AuditLog.jsx';
import Reports from './pages/admin/Reports.jsx';

function Protected({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="main-content"><p>Cargando…</p></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { user, logout } = useAuth();

  // Cierre de sesión automático a los 2 minutos de inactividad (ratón/teclado)
  useIdleLogout(() => {
    logout();
    window.location.href = '/login?motivo=inactividad';
  }, !!user);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/set-password" element={<SetPassword />} />
      <Route
        path="/"
        element={
          <Protected roles={['employee', 'admin']}>
            <Dashboard />
          </Protected>
        }
      />
      <Route
        path="/admin"
        element={
          <Protected roles={['admin', 'superadmin']}>
            <AdminLayout />
          </Protected>
        }
      >
        <Route index element={<Navigate to="/admin/employees" replace />} />
        <Route path="orgs" element={<Organizations />} />
        <Route path="employees" element={<Employees />} />
        <Route path="corrections" element={<Corrections />} />
        <Route path="audit" element={<AuditLog />} />
        <Route path="reports" element={<Reports />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
