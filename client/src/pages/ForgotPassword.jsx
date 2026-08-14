import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import AuthShell from '../components/AuthShell.jsx';
import { Alert, Field } from '../components/Ui.jsx';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('POST', '/api/auth/forgot-password', { email: email.trim() });
      setSent(true);
    } catch (err) {
      // El servidor responde 200 exista o no la cuenta; aquí solo llegan errores
      // reales (rate limit, red, validación del formato del email).
      setError(err.message || 'No se pudo procesar la solicitud');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Recuperar el acceso"
      subtitle="Te enviamos un enlace para crear una contraseña nueva."
    >
      {sent ? (
        <>
          <Alert kind="success" title="Revisa tu correo">
            Si esa dirección corresponde a una cuenta activa, en unos minutos recibirás un
            enlace válido durante 2 horas. Comprueba también la carpeta de spam.
          </Alert>
          <p style={{ marginTop: '1.25rem' }}>
            <Link to="/login">Volver al inicio de sesión</Link>
          </p>
        </>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <div className="auth__fields">
            {error && <Alert kind="error">{error}</Alert>}

            <Field
              label="Correo electrónico"
              required
              htmlFor="email"
              hint="El mismo con el que te dieron de alta en la empresa."
            >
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

            <button className="btn btn--lg btn--block" type="submit" disabled={busy}>
              {busy && <span className="spinner" />}
              {busy ? 'Enviando…' : 'Enviar enlace'}
            </button>

            <p className="auth__row">
              <Link to="/login">Volver al inicio de sesión</Link>
            </p>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
