import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, Field, PageHead } from '../../components/Ui.jsx';
import { IconDownload, IconFile } from '../../components/Icons.jsx';

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function Reports() {
  const scope = useOrgScope();

  const [employees, setEmployees] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [month, setMonth] = useState(currentMonth);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!scope.ready) return;
    api('GET', `/api/users${scope.qs}`)
      .then((r) => setEmployees(r.users.filter((u) => u.status !== 'disabled')))
      .catch((e) => setError(e.message));
  }, [scope.ready, scope.qs]);

  async function download(format) {
    setError('');
    setBusy(true);
    try {
      if (!selectedUser) throw new ApiError('Selecciona un empleado', 400);
      const params = new URLSearchParams({ userId: selectedUser, month, format });
      if (scope.isSuper && scope.orgId) params.set('orgId', scope.orgId);

      // Descarga directa: GET no requiere CSRF y la cookie de sesión viaja igual.
      const res = await fetch(`/api/reports/employee?${params}`, { credentials: 'same-origin' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new ApiError(data.error || `Error ${res.status}`, res.status);
      }
      const blob = await res.blob();
      const name = employees
        .find((u) => String(u.id) === String(selectedUser))
        ?.fullName.replace(/\s+/g, '_') ?? 'empleado';

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `registro_jornada_${name}_${month}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        title="Informes"
        description="El documento que se entrega a la Inspección de Trabajo: datos de la empresa, del trabajador y detalle diario con entradas, salidas, descansos y total de horas efectivas."
      />

      <OrgPicker scope={scope} />

      <div className="grid-2 grid-2--wide">
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Generar informe de jornada</div>
              <p className="card__desc">Un empleado y un mes. Cada descarga queda registrada en la auditoría.</p>
            </div>
          </div>
          <div className="card__body">
            {error && <div style={{ marginBottom: '1rem' }}><Alert kind="error">{error}</Alert></div>}

            <div className="form-grid">
              <Field label="Empleado" required htmlFor="r-user">
                <select
                  id="r-user"
                  required
                  value={selectedUser}
                  onChange={(e) => setSelectedUser(e.target.value)}
                >
                  <option value="">— Selecciona —</option>
                  {employees.map((u) => (
                    <option key={u.id} value={u.id}>{u.fullName}</option>
                  ))}
                </select>
              </Field>
              <Field label="Mes" required htmlFor="r-month">
                <input
                  id="r-month"
                  type="month"
                  value={month}
                  max={currentMonth()}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </Field>
            </div>

            <div className="row" style={{ marginTop: '1.25rem' }}>
              <button className="btn" disabled={busy || !selectedUser} onClick={() => download('pdf')}>
                {busy && <span className="spinner" />}
                <IconDownload size={16} />
                Descargar PDF
              </button>
              <button
                className="btn btn--secondary"
                disabled={busy || !selectedUser}
                onClick={() => download('csv')}
              >
                <IconDownload size={16} />
                Descargar CSV
              </button>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Qué contiene</div>
            </div>
          </div>
          <div className="card__body">
            <ul style={{ margin: 0, paddingLeft: '1.15rem', color: 'var(--ink-600)', lineHeight: 1.65 }}>
              <li>Razón social, CIF y Código de Cuenta de Cotización de la empresa.</li>
              <li>Nombre, NIF/NIE, tipo de contrato y jornada teórica del trabajador.</li>
              <li>Detalle por jornada: entrada, salida, descansos y horas efectivas.</li>
              <li>
                Los turnos de noche aparecen como una sola jornada, con la salida marcada{' '}
                <strong>(+1)</strong> cuando se produce al día siguiente.
              </li>
              <li>Las jornadas sin cerrar y los marcajes anómalos van señalados con una nota al pie.</li>
              <li>Total de horas ordinarias efectivas del mes y días trabajados.</li>
            </ul>
            <div style={{ marginTop: '1.1rem' }}>
              <Alert kind="info" title="El trabajador también puede descargarlo">
                Cada persona obtiene su propio registro desde «Mi jornada», sin pasar por
                administración: es su derecho de acceso.
              </Alert>
            </div>
          </div>
          <div className="card__foot muted small row">
            <IconFile size={15} />
            El PDF está pensado para imprimirse o entregarse tal cual.
          </div>
        </div>
      </div>
    </>
  );
}
