import { useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../api/client.js';
import AuthShell from '../components/AuthShell.jsx';
import { Alert, Field } from '../components/Ui.jsx';

/**
 * Pantalla de dos usos: aceptar una invitación (`/set-password`) y restablecer
 * la contraseña olvidada (`/restablecer`). El flujo visible es idéntico; solo
 * cambian los textos y el endpoint, así que comparten componente.
 */
export default function SetPassword({ mode = 'invite' }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const isReset = mode === 'reset';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Las dos contraseñas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      await api('POST', isReset ? '/api/auth/reset-password' : '/api/auth/set-password', {
        token,
        password,
      });
      setDone(true);
      setTimeout(() => navigate('/login'), 2200);
    } catch (err) {
      setError(err.message || 'No se pudo guardar la contraseña');
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthShell
        title="Enlace no válido"
        subtitle="El enlace está incompleto o se ha copiado a medias."
      >
        <Alert kind="error">
          Vuelve a abrirlo desde el correo original. Si ha caducado, pide uno nuevo a la
          administración de tu empresa.
        </Alert>
        <p style={{ marginTop: '1.25rem' }}>
          <Link to="/login">Volver al inicio de sesión</Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={isReset ? 'Nueva contraseña' : 'Crea tu contraseña'}
      subtitle={
        isReset
          ? 'Elige una contraseña nueva para volver a entrar.'
          : 'Es el último paso para activar tu cuenta de control horario.'
      }
    >
      {done ? (
        <Alert kind="success" title="Contraseña guardada">
          Ya puedes iniciar sesión. Te llevamos al acceso…
        </Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <div className="auth__fields">
            {error && <Alert kind="error">{error}</Alert>}

            <Field
              label="Contraseña"
              required
              htmlFor="pw"
              hint="Mínimo 10 caracteres, con al menos una letra y un número."
            >
              <input
                id="pw"
                type="password"
                autoComplete="new-password"
                autoFocus
                required
                minLength={10}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>

            <Field label="Repite la contraseña" required htmlFor="pw2">
              <input
                id="pw2"
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>

            <button className="btn btn--lg btn--block" type="submit" disabled={busy}>
              {busy && <span className="spinner" />}
              {busy ? 'Guardando…' : 'Guardar y continuar'}
            </button>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
