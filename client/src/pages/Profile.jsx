import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import AppShell, { initialsOf } from '../components/AppShell.jsx';
import { Alert, Field, PageHead } from '../components/Ui.jsx';
import { IconCheck, IconDownload, IconFile, IconKey, IconShield } from '../components/Icons.jsx';

const ROLE_LABEL = {
  employee: 'Empleado',
  admin: 'Administrador de la organización',
  superadmin: 'Administrador de la plataforma',
  worker_rep: 'Representación legal de los trabajadores',
};

const THEMES = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Sistema' },
];

export default function Profile() {
  const { user } = useAuth();
  const { preference, setTheme } = useTheme();

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setPw((p) => ({ ...p, [k]: e.target.value }));

  // El documento que establece cómo se registra su jornada le afecta directamente:
  // tenerlo a mano es parte de su derecho de información, no una cortesía.
  useEffect(() => {
    api('GET', '/api/documents')
      .then((r) => setDocs(r.documents.filter((d) => !d.archivedAt)))
      .catch(() => setDocs([]));
  }, []);

  async function changePassword(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (pw.next !== pw.confirm) {
      setError('Las dos contraseñas nuevas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      await api('POST', '/api/auth/change-password', {
        currentPassword: pw.current,
        newPassword: pw.next,
      });
      setPw({ current: '', next: '', confirm: '' });
      setNotice('Contraseña actualizada.');
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <PageHead
        title="Mi perfil"
        description="Tus datos, cómo se muestran y la seguridad de tu cuenta."
      />

      <div className="grid-2 grid-2--wide">
        <div className="stack">
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}

          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">Datos personales</div>
                <p className="card__desc">
                  Los gestiona la administración de tu empresa: figuran en el registro de jornada que
                  se entrega a la Inspección, así que no se editan desde aquí. Si algo no es correcto,
                  pídeselo a quien administra tu organización.
                </p>
              </div>
            </div>
            <div className="card__body">
              <div className="form-grid">
                <Field label="Nombre y apellidos" htmlFor="p-name">
                  <input id="p-name" value={user?.fullName ?? ''} disabled />
                </Field>
                <Field label="Correo electrónico" htmlFor="p-email">
                  <input id="p-email" value={user?.email ?? ''} disabled />
                </Field>
                <Field label="Tipo de contrato" htmlFor="p-contract">
                  <input
                    id="p-contract"
                    value={
                      user?.partTime
                        ? `${user?.contractType ?? '—'} · a tiempo parcial`
                        : user?.contractType ?? '—'
                    }
                    disabled
                  />
                </Field>
                <Field
                  label="Jornada semanal"
                  htmlFor="p-hours"
                  hint={user?.partTime
                    ? 'Las horas que excedan tu jornada son complementarias, no extraordinarias (art. 12.4.c ET).'
                    : undefined}
                >
                  <input
                    id="p-hours"
                    value={user?.weeklyHours ? `${user.weeklyHours} h` : '—'}
                    disabled
                  />
                </Field>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">Contraseña</div>
                <p className="card__desc">
                  Mínimo 10 caracteres, con al menos una letra y un número. Al cambiarla no se cierran
                  tus otras sesiones; si crees que alguien conoce tu contraseña, avisa a tu
                  administración para que la restablezca.
                </p>
              </div>
              <IconKey size={20} className="muted" />
            </div>
            <form onSubmit={changePassword} noValidate>
              <div className="card__body">
                <div className="form-grid">
                  <Field label="Contraseña actual" required htmlFor="p-cur" full>
                    <input
                      id="p-cur"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={pw.current}
                      onChange={set('current')}
                    />
                  </Field>
                  <Field label="Contraseña nueva" required htmlFor="p-new">
                    <input
                      id="p-new"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={10}
                      value={pw.next}
                      onChange={set('next')}
                    />
                  </Field>
                  <Field label="Repite la nueva" required htmlFor="p-rep">
                    <input
                      id="p-rep"
                      type="password"
                      autoComplete="new-password"
                      required
                      value={pw.confirm}
                      onChange={set('confirm')}
                    />
                  </Field>
                </div>
              </div>
              <div className="card__foot row row--end">
                <button className="btn" disabled={busy || !pw.current || !pw.next}>
                  {busy && <span className="spinner" />}
                  <IconCheck size={16} />
                  Cambiar contraseña
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__body" style={{ textAlign: 'center' }}>
              <span className="avatar avatar--lg" style={{ margin: '0 auto 1rem' }}>
                {initialsOf(user?.fullName)}
              </span>
              <h2 style={{ fontSize: 'var(--text-xl)' }}>{user?.fullName}</h2>
              <p className="muted small" style={{ marginTop: '0.25rem' }}>
                {ROLE_LABEL[user?.role]}
              </p>
              <div className="row" style={{ justifyContent: 'center', marginTop: '1rem' }}>
                <span className="pill pill--active">
                  <span className="pill__dot" />
                  Cuenta activa
                </span>
                {user?.org?.name && <span className="pill pill--neutral">{user.org.name}</span>}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">Apariencia</div>
                <p className="card__desc">
                  Se recuerda en este dispositivo. «Sistema» sigue la preferencia de tu equipo.
                </p>
              </div>
            </div>
            <div className="card__body">
              <div className="segmented" role="group" aria-label="Tema de la aplicación">
                {THEMES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className={preference === t.value ? 'is-active' : undefined}
                    aria-pressed={preference === t.value}
                    onClick={() => setTheme(t.value)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {docs.length > 0 && (
            <div className="card">
              <div className="card__head">
                <div>
                  <div className="card__title">Documentación que te afecta</div>
                  <p className="card__desc">
                    Cómo se organiza el registro de jornada en tu empresa (art. 34.9 ET) y los
                    pactos que te conciernen.
                  </p>
                </div>
                <IconFile size={20} className="muted" />
              </div>
              <div className="card__body">
                <ul className="doc-list">
                  {docs.map((d) => (
                    <li key={d.id}>
                      <a href={`/api/documents/${d.id}/content`}>
                        <IconDownload size={15} />
                        <span>
                          <strong>{d.title}</strong>
                          <span className="muted small"> · {d.kindLabel}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">Tus derechos sobre estos datos</div>
              </div>
              <IconShield size={20} className="muted" />
            </div>
            <div className="card__body">
              <ul className="bullets small">
                <li>
                  Puedes consultar y descargar tu registro completo desde{' '}
                  <strong>Registro de horas</strong>.
                </li>
                <li>
                  Los marcajes no se pueden modificar ni borrar. Los errores se corrigen añadiendo un
                  asiento nuevo, que queda auditado con su motivo.
                </li>
                <li>Se conservan 4 años, plazo que exige la normativa laboral.</li>
                {user?.partTime && (
                  <li>
                    Tu contrato es a tiempo parcial: tu empresa debe entregarte cada mes, junto con
                    el recibo de salarios, el resumen de todas las horas realizadas —ordinarias y
                    complementarias— (art. 12.4.c ET). Puedes descargarlo tú mismo desde{' '}
                    <strong>Registro de horas</strong>.
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
