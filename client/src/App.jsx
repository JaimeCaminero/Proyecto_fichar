import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { ClockProvider } from './context/ClockContext.jsx';
import { useIdleLogout } from './hooks/useIdleLogout.js';
import Login from './pages/Login.jsx';
import SetPassword from './pages/SetPassword.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import Privacy from './pages/Privacy.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Timesheet from './pages/Timesheet.jsx';
import Profile from './pages/Profile.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Overview from './pages/admin/Overview.jsx';
import Organizations from './pages/admin/Organizations.jsx';
import MyOrganization from './pages/admin/MyOrganization.jsx';
import Employees from './pages/admin/Employees.jsx';
import Journeys from './pages/admin/Journeys.jsx';
import Corrections from './pages/admin/Corrections.jsx';
import AuditLog from './pages/admin/AuditLog.jsx';
import Reports from './pages/admin/Reports.jsx';
import Calendar from './pages/admin/Calendar.jsx';
import Documents from './pages/admin/Documents.jsx';

/** Destino natural de cada rol al entrar o al pedir una ruta que no le toca. */
function homeFor(role) {
  return role === 'superadmin' ? '/admin' : '/';
}

/** Quien puede consultar el registro de la plantilla, sin poder gestionarla. */
const PUEDE_CONSULTAR = ['admin', 'superadmin', 'worker_rep'];

function Protected({ children, roles }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="shell__content" style={{ paddingTop: '3rem' }}>
        <div className="skeleton" style={{ maxWidth: 260 }} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  // Si el rol no da acceso se redirige a SU inicio. Redirigir siempre a "/" metía
  // al superadministrador en un bucle infinito de renders, porque "/" tampoco le
  // corresponde y volvía a evaluarse.
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={homeFor(user.role)} replace />;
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

  // Cierre de sesión automático por inactividad (equipo compartido). El plazo
  // vive en el propio hook, para que los textos de la interfaz lo lean de ahí.
  useIdleLogout(() => {
    logout();
    window.location.href = '/login?motivo=inactividad';
  }, !!user);

  return (
    // El estado de fichaje se comparte con la barra superior, así que el proveedor
    // envuelve todas las rutas con sesión.
    <ClockProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/set-password" element={<SetPassword mode="invite" />} />
        <Route path="/restablecer" element={<SetPassword mode="reset" />} />
        <Route path="/recuperar" element={<ForgotPassword />} />
        <Route path="/privacidad" element={<Privacy />} />

        {/* ---- Persona trabajadora (y administrador, que también ficha) ---- */}
        <Route
          path="/"
          element={
            <Protected roles={['employee', 'admin', 'worker_rep']}>
              <Dashboard />
            </Protected>
          }
        />
        <Route
          path="/registro"
          element={
            <Protected roles={['employee', 'admin', 'worker_rep']}>
              <Timesheet />
            </Protected>
          }
        />
        <Route
          path="/perfil"
          element={
            <Protected>
              <Profile />
            </Protected>
          }
        />

        {/* ---- Administración ---- */}
        <Route
          path="/admin"
          element={
            <Protected roles={PUEDE_CONSULTAR}>
              <AdminLayout />
            </Protected>
          }
        >
          <Route index element={<Overview />} />
          {/* La gestión de organizaciones de la plataforma es solo del superadmin:
              la API le devolvería 403 a un admin que llegara por una URL guardada,
              así que se le desvía antes en lugar de darle un error. */}
          <Route
            path="orgs"
            element={
              <Protected roles={['superadmin']}>
                <Organizations />
              </Protected>
            }
          />
          {/* Y al revés: «mi organización» es del administrador de una. El
              superadministrador no tiene una propia, gestiona todas. */}
          <Route
            path="organization"
            element={
              <Protected roles={['admin']}>
                <MyOrganization />
              </Protected>
            }
          />
          {/* La representación legal solo consulta: estas pantallas gestionan, así
              que quedan fuera de su alcance. El API lo comprueba igualmente. */}
          <Route
            path="employees"
            element={
              <Protected roles={['admin', 'superadmin']}>
                <Employees />
              </Protected>
            }
          />
          <Route
            path="journeys"
            element={
              <Protected roles={['admin', 'superadmin']}>
                <Journeys />
              </Protected>
            }
          />
          <Route
            path="corrections"
            element={
              <Protected roles={['admin', 'superadmin']}>
                <Corrections />
              </Protected>
            }
          />
          <Route
            path="audit"
            element={
              <Protected roles={['admin', 'superadmin']}>
                <AuditLog />
              </Protected>
            }
          />
          <Route
            path="calendar"
            element={
              <Protected roles={['admin', 'superadmin']}>
                <Calendar />
              </Protected>
            }
          />
          <Route
            path="documents"
            element={
              <Protected roles={['admin', 'superadmin']}>
                <Documents />
              </Protected>
            }
          />
          <Route path="reports" element={<Reports />} />
        </Route>

        <Route path="*" element={<CatchAll />} />
      </Routes>
    </ClockProvider>
  );
}
