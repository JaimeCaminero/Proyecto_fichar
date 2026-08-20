import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../../components/Ui.jsx';
import { IconCheckCircle, IconDownload, IconFile, IconUsers } from '../../components/Icons.jsx';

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
  const [partTime, setPartTime] = useState(null);

  useEffect(() => {
    if (!scope.ready) return;
    api('GET', `/api/users${scope.qs}`)
      .then((r) => setEmployees(r.users.filter((u) => u.status !== 'disabled')))
      .catch((e) => setError(e.message));
  }, [scope.ready, scope.qs]);

  // Seguimiento del art. 12.4.c: a quién le falta su resumen de este mes.
  const loadPartTime = useCallback(async () => {
    if (!scope.ready) return;
    try {
      const sep = scope.qs ? '&' : '?';
      const r = await api('GET', `/api/reports/part-time-status${scope.qs}${sep}month=${month}`);
      setPartTime(r);
    } catch {
      // Si falla, la pantalla principal de informes sigue siendo utilizable.
      setPartTime(null);
    }
  }, [scope.ready, scope.qs, month]);

  useEffect(() => { loadPartTime(); }, [loadPartTime]);

  async function download(format, userId = selectedUser) {
    setError('');
    setBusy(true);
    try {
      if (!userId) throw new ApiError('Selecciona un empleado', 400);
      const params = new URLSearchParams({ userId, month, format });
      if (scope.isSuper && scope.orgId) params.set('orgId', scope.orgId);

      // Descarga directa: GET no requiere CSRF y la cookie de sesión viaja igual.
      const res = await fetch(`/api/reports/employee?${params}`, { credentials: 'same-origin' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new ApiError(data.error || `Error ${res.status}`, res.status);
      }
      const blob = await res.blob();
      const name = employees
        .find((u) => String(u.id) === String(userId))
        ?.fullName.replace(/\s+/g, '_') ?? 'empleado';

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `registro_jornada_${name}_${month}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      // La emisión queda anotada: hay que reflejarlo en el seguimiento.
      await loadPartTime();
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

      {partTime && partTime.staff.length > 0 && (
        <div className="card card--flush" style={{ marginTop: '1.5rem' }}>
          <div className="card__head">
            <div>
              <div className="card__title">
                Resumen mensual de tiempo parcial (art. 12.4.c ET)
              </div>
              <p className="card__desc">
                En un contrato a tiempo parcial no basta con registrar la jornada: hay que{' '}
                <strong>entregar</strong> cada mes a la persona el resumen de todas sus horas,
                ordinarias y complementarias, junto con el recibo de salarios. Aquí se ve a quién se
                le ha emitido ya el de {month}.
              </p>
            </div>
            {partTime.pending > 0 ? (
              <span className="pill pill--danger">{partTime.pending} sin emitir</span>
            ) : (
              <span className="pill pill--active">
                <span className="pill__dot" />
                Todos emitidos
              </span>
            )}
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Persona</th>
                    <th className="num">Ordinarias</th>
                    <th className="num">Complementarias</th>
                    <th>Pacto</th>
                    <th>Resumen del mes</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {partTime.staff.length === 0 && (
                    <EmptyRow colSpan={6} icon={IconUsers} title="Nadie a tiempo parcial">
                      Marca el contrato como parcial en la ficha de la persona.
                    </EmptyRow>
                  )}
                  {partTime.staff.map((p) => (
                    <tr key={p.id} className={p.delivered ? undefined : 'is-flagged'}>
                      <td className="strong">{p.fullName}</td>
                      <td className="num time">{p.ordinary}</td>
                      <td className="num time">
                        {p.complementaryDecimal > 0 ? p.complementary : '—'}
                      </td>
                      <td>
                        {p.complementaryPct ? (
                          <span className="pill pill--neutral">hasta {p.complementaryPct}%</span>
                        ) : p.complementaryDecimal > 0 ? (
                          <span
                            className="pill pill--danger"
                            title="Horas complementarias sin pacto escrito (art. 12.5 ET)"
                          >
                            sin pacto
                          </span>
                        ) : (
                          <span className="muted small">sin pacto</span>
                        )}
                      </td>
                      <td className="small">
                        {p.delivered ? (
                          <span className="pill pill--active">
                            <IconCheckCircle size={12} />
                            emitido{' '}
                            {new Date(p.deliveredAt).toLocaleDateString('es-ES', {
                              day: '2-digit', month: 'short',
                            })}
                          </span>
                        ) : (
                          <span className="pill pill--invited">pendiente</span>
                        )}
                      </td>
                      <td>
                        <div className="cell-actions">
                          <button
                            className="btn btn--secondary btn--sm"
                            disabled={busy}
                            onClick={() => download('pdf', p.id)}
                          >
                            <IconDownload size={14} />
                            Emitir PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card__foot muted small">
            Cada emisión queda registrada en la auditoría con la fecha y quién la hizo: es la prueba
            de la entrega.
          </div>
        </div>
      )}
    </>
  );
}
