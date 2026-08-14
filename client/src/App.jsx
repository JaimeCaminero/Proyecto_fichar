import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { useIdleLogout } from './hooks/useIdleLogout.js';
import Login from './pages/Login.jsx';
import SetPassword from './pages/SetPassword.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import Privacy from './pages/Privacy.jsx';
import Dashboard from './pages/Dashboard.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Organizations from './pages/admin/Organizations.jsx';
import Employees from './pages/admin/Employees.jsx';
import Corrections from './pages/admin/Corrections.jsx';
import AuditLog from './pages/admin/AuditLog.jsx';
import Reports from './pages/admin/Reports.jsx';

/** Destino natural de cada rol al entrar o al pedir una ruta que no le toca. */
function homeFor(role) {
  return role === 'superadmin' ? '/admin/orgs' : '/';
}

function Protected({ children, roles }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="shell__content" style={{ paddingTop: '3rem' }}>
        <div className="skeleton" style={{ maxWidth: 260, height: 16 }} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  // Si el rol no da acceso, se redirige a SU inicio. Antes se redirigía siempre a
  // "/", que para un superadmin es una ruta que tampoco le corresponde: React
  // Router volvía a evaluarla, se redirigía otra vez y la aplicación entraba en
  // un bucle infinito de renders. Se llegaba desde el enlace «Mi jornada» del
  // panel y desde cualquier URL desconocida.
  if (roles && !roles.includes(user.role)) {
    const home = homeFor(user.role);
    return <Navigate to={home} replace />;
  }
  return children;
}

/** Comodín: lleva a cada usuario a su inicio, sin pasar por una ruta ajena. */
function CatchAll() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />;
}

export default function App() {
  const { user, logout } = useAuth();

  // Cierre de sesión automático a los 2 minutos de inactividad (equipo compartido).
  useIdleLogout(() => {
    logout();
    window.location.href = '/login?motivo=inactividad';
  }, !!user);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/set-password" element={<SetPassword mode="invite" />} />
      <Route path="/restablecer" element={<SetPassword mode="reset" />} />
      <Route path="/recuperar" element={<ForgotPassword />} />
      <Route path="/privacidad" element={<Privacy />} />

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
        {/* La gestión de organizaciones es solo del superadmin: la API le devolvería
            403 a un admin que llegara por una URL guardada, así que se le desvía
            antes a su propia pantalla en lugar de mostrarle un error. */}
        <Route
          path="orgs"
          element={
            <Protected roles={['superadmin']}>
              <Organizations />
            </Protected>
          }
        />
        <Route path="employees" element={<Employees />} />
        <Route path="corrections" element={<Corrections />} />
        <Route path="audit" element={<AuditLog />} />
        <Route path="reports" element={<Reports />} />
      </Route>

      <Route path="*" element={<CatchAll />} />
    </Routes>
  );
}
