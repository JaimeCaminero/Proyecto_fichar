import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import Layout from '../components/Layout.jsx';
import PunchCard from '../components/PunchCard.jsx';
import JourneyForm from '../components/JourneyForm.jsx';
import { Alert, EmptyRow, PageHead } from '../components/Ui.jsx';
import { IconClock, IconDownload, IconHistory } from '../components/Icons.jsx';
import { formatTimeES, madridDayKey } from '../utils/time.js';

const TYPE_LABEL = {
  in: 'Entrada',
  pause_start: 'Inicio descanso',
  pause_end: 'Fin descanso',
  out: 'Salida',
};

function fmtDayLong(dayKey) {
  // dayKey es YYYY-MM-DD (día civil de Madrid): se formatea a mediodía para que
  // ningún desplazamiento de zona lo mueva al día anterior.
  return new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${dayKey}T12:00:00`));
}

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function Dashboard() {
  const { user } = useAuth();
  const [status, setStatus] = useState(null);
  const [history, setHistory] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualError, setManualError] = useState('');
  const [now, setNow] = useState(() => new Date());
  // Desfase entre el reloj del equipo y la hora oficial del servidor, recalculado
  // en cada carga: lo que se muestra en pantalla no depende del reloj local.
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const [st, hi, su] = await Promise.all([
        api('GET', '/api/clock/status'),
        api('GET', '/api/clock/history'),
        api('GET', '/api/clock/summary'),
      ]);
      setStatus(st);
      setHistory(hi.events);
      setSummary(su);
      setServerOffsetMs(new Date(st.serverTime).getTime() - Date.now());
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  async function punch(type) {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const r = await api('POST', '/api/clock/punch', { type });
      setNotice(`${TYPE_LABEL[type]} registrada a las ${formatTimeES(r.event.eventTime)}.`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitJourney(payload) {
    setManualError('');
    setBusy(true);
    try {
      await api('POST', '/api/clock/journey', payload);
      setManualOpen(false);
      setNotice('Jornada registrada. Queda marcada como alta manual y visible para tu administración.');
      await refresh();
    } catch (err) {
      setManualError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  function downloadMine(format) {
    // GET no lleva CSRF; la cookie de sesión viaja igual y el servidor limita el
    // informe a los datos de quien lo pide.
    window.location.href = `/api/reports/mine?month=${currentMonth()}&format=${format}`;
  }

  const serverNow = new Date(now.getTime() + serverOffsetMs);
  const days = summary?.days ?? [];
  const today = days.find((d) => d.date === madridDayKey(serverNow));

  // Referencia para los medidores diarios: la jornada más larga del mes, con un
  // mínimo de 8 h para que un mes flojo no exagere las barras.
  const maxDayMs = Math.max(8 * 3600000, ...days.map((d) => d.workedMs));
  const balancePositive = (summary?.balanceMs ?? 0) >= 0;

  return (
    <Layout>
      <PageHead
        title="Mi jornada"
        description="Tu registro personal de entradas, descansos y salidas. Solo tú y la administración de tu empresa podéis verlo."
      />

      {error && <div style={{ marginBottom: '1rem' }}><Alert kind="error">{error}</Alert></div>}
      {notice && <div style={{ marginBottom: '1rem' }}><Alert kind="success">{notice}</Alert></div>}

      <PunchCard
        status={status}
        today={today}
        serverNow={serverNow}
        weeklyHours={user?.weeklyHours ?? 40}
        busy={busy}
        onPunch={punch}
        onManualEntry={user?.org?.selfEntryEnabled ? () => { setManualError(''); setManualOpen(true); } : null}
      />

      {manualOpen && (
        <JourneyForm
          title="Registrar una jornada"
          lunch={{
            start: user?.org?.lunchStart ?? '14:00',
            end: user?.org?.lunchEnd ?? '15:00',
          }}
          busy={busy}
          error={manualError}
          onSubmit={submitJourney}
          onClose={() => setManualOpen(false)}
        />
      )}

      <div className="stats" style={{ margin: '1.4rem 0' }}>
        <div className="stat">
          <span className="stat__label">Trabajado este mes</span>
          <span className="stat__value">{summary?.totalWorked ?? '—'}</span>
          <span className="stat__meta">{summary?.totalWorkedDecimal ?? 0} h en decimal</span>
        </div>
        <div className="stat">
          <span className="stat__label">Jornada prevista</span>
          <span className="stat__value">{summary ? `${summary.expectedHours} h` : '—'}</span>
          <span className="stat__meta">Según tu contrato, sin festivos</span>
        </div>
        <div className="stat">
          <span className="stat__label">Balance</span>
          <span className="stat__value">{summary?.balance ?? '—'}</span>
          <span className={`stat__meta stat__meta--${balancePositive ? 'ok' : 'warn'}`}>
            {balancePositive ? 'Por encima de lo previsto' : 'Por debajo de lo previsto'}
          </span>
        </div>
        <div className="stat">
          <span className="stat__label">Descansos del mes</span>
          <span className="stat__value">{summary?.totalBreak ?? '—'}</span>
          <span className="stat__meta">No cuentan como tiempo efectivo</span>
        </div>
      </div>

      <div className="grid-2 grid-2--wide">
        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Detalle del mes</div>
              <p className="card__desc">Horas efectivas por jornada. Un turno de noche cuenta en su día de entrada.</p>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Jornada</th>
                    <th>Efectivas</th>
                    <th style={{ width: '34%' }}>Reparto</th>
                    <th>Descanso</th>
                  </tr>
                </thead>
                <tbody>
                  {days.length === 0 && (
                    <EmptyRow
                      colSpan={4}
                      icon={IconClock}
                      title="Aún no hay jornadas este mes"
                    >
                      En cuanto registres tu primera entrada aparecerá aquí el detalle diario.
                    </EmptyRow>
                  )}
                  {days.map((d) => (
                    <tr key={d.date} className={d.incomplete || d.review ? 'is-flagged' : undefined}>
                      <td>
                        {fmtDayLong(d.date)}
                        {d.incomplete && (
                          <>
                            {' '}
                            <span className="pill pill--invited">sin cerrar</span>
                          </>
                        )}
                        {!d.incomplete && d.review && (
                          <>
                            {' '}
                            <span className="pill pill--invited">revisar</span>
                          </>
                        )}
                      </td>
                      <td className="time">{d.worked}</td>
                      <td>
                        <div className="meter" title={`${d.worked} efectivas`}>
                          <div
                            className={`meter__fill${d.workedMs > 9 * 3600000 ? ' meter__fill--over' : ''}`}
                            style={{ width: `${Math.min(100, (d.workedMs / maxDayMs) * 100)}%` }}
                          />
                        </div>
                      </td>
                      <td className="time muted">{d.breakMs > 0 ? d.break : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card__foot row row--between">
            <span className="muted small">Puedes descargar tu propio registro del mes en curso.</span>
            <span className="row">
              <button className="btn btn--secondary btn--sm" onClick={() => downloadMine('pdf')}>
                <IconDownload size={15} />
                PDF
              </button>
              <button className="btn btn--secondary btn--sm" onClick={() => downloadMine('csv')}>
                <IconDownload size={15} />
                CSV
              </button>
            </span>
          </div>
        </div>

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Últimos marcajes</div>
              <p className="card__desc">Los 20 más recientes, tal y como constan en el registro.</p>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Hora</th>
                    <th>Marcaje</th>
                    <th>Origen</th>
                  </tr>
                </thead>
                <tbody>
                  {history.length === 0 && (
                    <EmptyRow colSpan={4} icon={IconHistory} title="Todavía no tienes marcajes">
                      Aquí irá quedando constancia de cada entrada, descanso y salida.
                    </EmptyRow>
                  )}
                  {history.slice(0, 20).map((ev) => (
                    <tr key={ev.id}>
                      <td className="muted small">{fmtDayLong(madridDayKey(new Date(ev.eventTime)))}</td>
                      <td className="time">{formatTimeES(ev.eventTime)}</td>
                      <td>{TYPE_LABEL[ev.type]}</td>
                      <td>
                        <span className={`pill pill--${ev.source}`}>
                          {ev.source === 'correction' ? 'Subsanado' : 'Web'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
