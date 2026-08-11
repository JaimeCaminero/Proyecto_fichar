import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import Layout from '../components/Layout.jsx';

const TYPE_LABEL = {
  in: 'Entrada',
  pause_start: 'Inicio descanso',
  pause_end: 'Fin descanso',
  out: 'Salida',
};

const STATE_LABEL = { out: 'Fuera de jornada', working: 'Trabajando', paused: 'En descanso' };

function fmtTime(iso) {
  return new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(new Date(iso));
}

function fmtDate(iso) {
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' }).format(new Date(iso));
}

export default function Dashboard() {
  const [status, setStatus] = useState(null);
  const [history, setHistory] = useState([]);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(new Date());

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
    try {
      const r = await api('POST', '/api/clock/punch', { type });
      setNotice(`${TYPE_LABEL[type]} registrada a las ${fmtTime(r.event.eventTime)} (hora del servidor)`);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const a = status?.allowedActions || {};

  return (
    <Layout title="Mi jornada">
      <div className="card">
        <div className="actions-row" style={{ justifyContent: 'space-between' }}>
          <div>
            <span className={`status-badge status-${status?.state || 'out'}`}>
              {STATE_LABEL[status?.state] || '…'}
            </span>
            {status?.lastEvent && (
              <span className="muted" style={{ marginLeft: '0.75rem' }}>
                Último: {TYPE_LABEL[status.lastEvent.type]} — {fmtTime(status.lastEvent.eventTime)}
              </span>
            )}
          </div>
          <div className="mono" style={{ fontSize: '1.1rem' }}>
            {now.toLocaleTimeString('es-ES')}
          </div>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Los marcajes se registran con la hora oficial del servidor (UTC), no la de este equipo.
        </p>
      </div>

      {error && <div className="alert error">{error}</div>}
      {notice && <div className="alert success">{notice}</div>}

      <div className="card">
        <h2>Registrar</h2>
        <div className="clock-grid">
          <button className="btn big btn-clock-in" disabled={busy || !a.in} onClick={() => punch('in')}>
            Registrar entrada
          </button>
          <button className="btn big btn-pause" disabled={busy || !a.pause_start} onClick={() => punch('pause_start')}>
            Iniciar descanso
          </button>
          <button className="btn big btn-pause-end" disabled={busy || !a.pause_end} onClick={() => punch('pause_end')}>
            Fin de descanso
          </button>
          <button className="btn big btn-clock-out" disabled={busy || !a.out} onClick={() => punch('out')}>
            Registrar salida
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Mi saldo del mes</h2>
          {summary ? (
            <>
              <p style={{ fontSize: '1.6rem', margin: '0.4rem 0' }}>
                <strong>{summary.totalWorked}</strong>{' '}
                <span className="muted">trabajadas</span>
              </p>
              <p className="muted">
                Previstas: {summary.expectedHours} h · Balance:{' '}
                <strong style={{ color: summary.balanceMs >= 0 ? 'var(--success)' : 'var(--warning)' }}>
                  {summary.balance}
                </strong>
              </p>
              <table className="data">
                <thead>
                  <tr><th>Día</th><th>Trabajado</th><th>Descanso</th></tr>
                </thead>
                <tbody>
                  {summary.days.length === 0 && (
                    <tr><td colSpan="3" className="muted">Sin registros este mes</td></tr>
                  )}
                  {summary.days.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{d.worked}{d.incomplete ? ' (sin cerrar)' : ''}</td>
                      <td>{d.break}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : <p className="muted">Cargando…</p>}
        </div>

        <div className="card">
          <h2>Mis últimos fichajes</h2>
          <table className="data">
            <thead>
              <tr><th>Fecha</th><th>Hora</th><th>Evento</th><th>Origen</th></tr>
            </thead>
            <tbody>
              {history.length === 0 && (
                <tr><td colSpan="4" className="muted">Aún no tienes fichajes</td></tr>
              )}
              {history.slice(0, 20).map((ev) => (
                <tr key={ev.id}>
                  <td>{fmtDate(ev.eventTime)}</td>
                  <td className="mono">{fmtTime(ev.eventTime)}</td>
                  <td>{TYPE_LABEL[ev.type]}</td>
                  <td>
                    <span className={`badge ${ev.source}`}>
                      {ev.source === 'correction' ? 'Subsanado' : 'Web'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
