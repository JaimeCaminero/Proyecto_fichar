import { useMemo, useState } from 'react';
import { Alert, Field, Modal } from './Ui.jsx';
import { IconCheck } from './Icons.jsx';
import { formatHM } from '../utils/time.js';

/** Fecha de hoy en formato de <input type="date">, en hora local. */
function todayInput() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Alta manual de una jornada completa: día, entrada, salida y pausa de comida.
 *
 * Calcula en vivo la duración efectiva, igual que hace Kimai, para que se vea el
 * resultado antes de guardar y no haya que hacer la resta mentalmente.
 *
 * Detecta el turno de noche solo: si la salida no es posterior a la entrada, se
 * entiende que es del día siguiente y se avisa en pantalla.
 */
export default function JourneyForm({
  title = 'Registrar jornada',
  employees = null, // si viene, se pide a quién pertenece (vista de administración)
  defaultUserId = '',
  lunch = { start: '14:00', end: '15:00' },
  busy,
  error,
  onSubmit,
  onClose,
}) {
  const [userId, setUserId] = useState(defaultUserId);
  const [date, setDate] = useState(todayInput);
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('17:00');
  const [withBreak, setWithBreak] = useState(true);
  const [breakStart, setBreakStart] = useState(lunch.start);
  const [breakEnd, setBreakEnd] = useState(lunch.end);
  const [reason, setReason] = useState('');

  // Réplica exacta de lo que hará el servidor (services/journey.js), para que la
  // vista previa no prometa un resultado distinto del que se va a guardar.
  const preview = useMemo(() => {
    const DAY = 24 * 60;
    const s = toMin(start);
    let e = toMin(end);
    const overnight = e <= s;
    if (overnight) e += DAY;

    let breakMin = 0;
    let breakError = null;
    if (withBreak) {
      let bs = toMin(breakStart);
      if (bs < s) bs += DAY;
      let be = toMin(breakEnd);
      if (be <= bs) be += DAY;

      if (bs <= s || be >= e) {
        breakError = 'La pausa tiene que quedar dentro de la jornada.';
      } else {
        breakMin = be - bs;
      }
    }

    const totalMin = e - s;
    return {
      overnight,
      breakError,
      totalMin,
      breakMin,
      workedMin: totalMin - breakMin,
      tooLong: totalMin > 20 * 60,
    };
  }, [start, end, withBreak, breakStart, breakEnd]);

  const invalid =
    (employees && !userId) ||
    preview.totalMin <= 0 ||
    preview.tooLong ||
    Boolean(preview.breakError) ||
    reason.trim().length < 10;

  function submit(e) {
    e.preventDefault();
    if (invalid) return;
    onSubmit({
      ...(employees ? { userId: Number(userId) } : {}),
      date,
      start,
      end,
      breakStart: withBreak ? breakStart : null,
      breakEnd: withBreak ? breakEnd : null,
      reason: reason.trim(),
    });
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="card__body">
          {error && <div style={{ marginBottom: '1rem' }}><Alert kind="error">{error}</Alert></div>}

          <div className="form-grid">
            {employees && (
              <Field label="Empleado" required htmlFor="j-user" full>
                <select id="j-user" required value={userId} onChange={(e) => setUserId(e.target.value)}>
                  <option value="">— Selecciona —</option>
                  {employees.map((u) => (
                    <option key={u.id} value={u.id}>{u.fullName}</option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="Día" required htmlFor="j-date">
              <input
                id="j-date"
                type="date"
                required
                value={date}
                max={todayInput()}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Entrada" required htmlFor="j-start">
              <input id="j-start" type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Salida" required htmlFor="j-end">
              <input id="j-end" type="time" required value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>

          <div className="switch-row">
            <label className="switch">
              <input
                type="checkbox"
                checked={withBreak}
                onChange={(e) => setWithBreak(e.target.checked)}
              />
              <span className="switch__track" aria-hidden="true"><span className="switch__knob" /></span>
              <span className="switch__label">
                Pausa para comer
                <span className="switch__hint">
                  Se descuenta del tiempo efectivo y queda reflejada en el informe.
                </span>
              </span>
            </label>
          </div>

          {withBreak && (
            <div className="form-grid" style={{ marginTop: '0.85rem' }}>
              <Field label="Inicio de la pausa" required htmlFor="j-bstart">
                <input
                  id="j-bstart"
                  type="time"
                  required
                  value={breakStart}
                  onChange={(e) => setBreakStart(e.target.value)}
                />
              </Field>
              <Field label="Fin de la pausa" required htmlFor="j-bend">
                <input
                  id="j-bend"
                  type="time"
                  required
                  value={breakEnd}
                  onChange={(e) => setBreakEnd(e.target.value)}
                />
              </Field>
            </div>
          )}

          {/* Vista previa: el resultado del cálculo antes de guardar. */}
          <div className="preview">
            <div className="preview__row">
              <span className="preview__label">Tiempo efectivo</span>
              <span className="preview__value">
                {preview.workedMin > 0 ? formatHM(preview.workedMin * 60000) : '—'}
              </span>
            </div>
            <div className="preview__row">
              <span className="preview__label">Presencia total</span>
              <span className="preview__value preview__value--muted">
                {preview.totalMin > 0 ? formatHM(preview.totalMin * 60000) : '—'}
              </span>
            </div>
            {preview.breakMin > 0 && (
              <div className="preview__row">
                <span className="preview__label">Descanso</span>
                <span className="preview__value preview__value--muted">
                  {formatHM(preview.breakMin * 60000)}
                </span>
              </div>
            )}
          </div>

          {preview.overnight && !preview.breakError && (
            <div style={{ marginTop: '0.85rem' }}>
              <Alert kind="info" title="Turno de noche">
                La salida se registrará en el día siguiente. La jornada completa cuenta en el día de
                entrada, que es como debe figurar en el registro.
              </Alert>
            </div>
          )}
          {preview.breakError && (
            <div style={{ marginTop: '0.85rem' }}><Alert kind="error">{preview.breakError}</Alert></div>
          )}
          {preview.tooLong && (
            <div style={{ marginTop: '0.85rem' }}>
              <Alert kind="error">
                La jornada supera las 20 horas. Revisa las horas o regístrala en dos tramos.
              </Alert>
            </div>
          )}

          <div style={{ marginTop: '1rem' }}>
            <Field
              label="Motivo"
              required
              htmlFor="j-reason"
              hint="Mínimo 10 caracteres. Un alta manual no es un fichaje en tiempo real: el motivo es lo que la justifica y queda guardado con tu nombre."
              full
            >
              <textarea
                id="j-reason"
                required
                minLength={10}
                rows={2}
                placeholder="Ej.: Olvidé fichar la salida al terminar el turno."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </div>
        </div>

        <div className="card__foot row row--end">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn" disabled={busy || invalid}>
            {busy && <span className="spinner" />}
            <IconCheck size={16} />
            Guardar jornada
          </button>
        </div>
      </form>
    </Modal>
  );
}
