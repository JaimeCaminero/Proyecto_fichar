import { useState } from 'react';
import { useNavigate, useSearchParams, Navigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import AuthShell from '../components/AuthShell.jsx';
import { Alert, Field } from '../components/Ui.jsx';
import { IDLE_MINUTES } from '../hooks/useIdleLogout.js';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) {
    return <Navigate to={user.role === 'superadmin' ? '/admin/orgs' : '/'} replace />;
  }

  const inactivity = params.get('motivo') === 'inactividad';

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const me = await login(email.trim(), password);
      navigate(me.role === 'superadmin' ? '/admin/orgs' : '/');
    } catch (err) {
      setError(err.message || 'No se pudo iniciar sesión');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Inicia sesión" subtitle="Accede con la cuenta que te ha facilitado tu empresa.">
      <form onSubmit={onSubmit} noValidate>
        <div className="auth__fields">
          {inactivity && (
            <Alert kind="info" title="Sesión cerrada por inactividad">
              Han pasado más de {IDLE_MINUTES} minutos sin actividad. Vuelve a entrar para seguir.
            </Alert>
          )}
          {error && <Alert kind="error">{error}</Alert>}

          <Field label="Correo electrónico" required htmlFor="email">
            <input
              id="email"
              type="email"
              autoComplete="username"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>

          <Field label="Contraseña" required htmlFor="password">
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <p className="auth__row">
            <Link to="/recuperar">¿Has olvidado tu contraseña?</Link>
          </p>

          <button className="btn btn--lg btn--block" type="submit" disabled={busy}>
            {busy && <span className="spinner" />}
            {busy ? 'Comprobando…' : 'Entrar'}
          </button>
        </div>
      </form>
    </AuthShell>
  );
}
