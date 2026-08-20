import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../../components/Ui.jsx';
import {
  IconAlert,
  IconCheckCircle,
  IconDownload,
  IconFile,
  IconShield,
  IconTrash,
  IconX,
} from '../../components/Icons.jsx';

const KINDS = [
  { value: 'acuerdo_registro', label: 'Acuerdo que organiza el registro (art. 34.9 ET)' },
  { value: 'convenio', label: 'Convenio colectivo aplicable' },
  { value: 'consulta_representacion', label: 'Acta de consulta a la representación legal' },
  { value: 'instruccion_interna', label: 'Instrucciones internas de uso' },
  { value: 'pacto_complementarias', label: 'Pacto de horas complementarias (art. 12.5 ET)' },
  { value: 'otro', label: 'Otro documento' },
];

const KIND_PILL = {
  acuerdo_registro: 'active',
  convenio: 'web',
  consulta_representacion: 'neutral',
  instruccion_interna: 'neutral',
  pacto_complementarias: 'invited',
  otro: 'neutral',
};

const emptyForm = {
  kind: 'acuerdo_registro',
  title: '',
  effectiveFrom: '',
  targetUserId: '',
  notes: '',
};

const fmtSize = (b) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.round(b / 1024)} kB`;

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/**
 * Archivo documental de la organización.
 *
 * Cierra el hueco menos evidente del art. 34.9: el registro «se organizará y
 * documentará». Una inspección pide primero ese documento y después los datos; sin
 * él, un registro impecable sigue incumpliendo el artículo.
 */
export default function Documents() {
  const scope = useOrgScope();
  const fileRef = useRef(null);

  const [docs, setDocs] = useState([]);
  const [hasAgreement, setHasAgreement] = useState(true);
  const [employees, setEmployees] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    try {
      const [d, u] = await Promise.all([
        api('GET', `/api/documents${scope.qs}`),
        api('GET', `/api/users${scope.qs}`),
      ]);
      setDocs(d.documents);
      setHasAgreement(d.hasAgreement);
      setEmployees(u.users.filter((x) => x.status !== 'disabled'));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [scope.ready, scope.qs]);

  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function run(fn, msg) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const r = await fn();
      if (msg) setNotice(msg);
      await load();
      return r;
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function onUpload(e) {
    e.preventDefault();
    if (!file) {
      setError('Elige el fichero que quieres archivar.');
      return;
    }
    const params = new URLSearchParams({
      kind: form.kind,
      title: form.title,
      filename: file.name,
    });
    if (form.effectiveFrom) params.set('effectiveFrom', form.effectiveFrom);
    if (form.notes) params.set('notes', form.notes);
    if (form.kind === 'pacto_complementarias' && form.targetUserId) {
      params.set('targetUserId', form.targetUserId);
    }
    if (scope.isSuper && scope.orgId) params.set('orgId', scope.orgId);

    // El fichero va como cuerpo binario: no hace falta multipart para un formulario.
    const r = await run(async () => {
      const csrf = await api('GET', '/api/auth/csrf-token');
      const res = await fetch(`/api/documents?${params}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-CSRF-Token': csrf.csrfToken,
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      return data;
    }, 'Documento archivado.');

    if (r) {
      setForm(emptyForm);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const partTimeStaff = employees.filter((u) => u.partTime);
  const vigentes = docs.filter((d) => !d.archivedAt);
  const archivados = docs.filter((d) => d.archivedAt);

  return (
    <>
      <PageHead
        title="Documentación"
        description="El art. 34.9 no solo obliga a registrar la jornada: obliga a documentar cómo se organiza ese registro. Aquí se archiva ese documento y los pactos escritos relacionados."
      />

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        {!hasAgreement ? (
          <Alert kind="warning" title="No consta el documento que organiza el registro">
            El art. 34.9 ET exige que el registro de jornada se organice y documente por convenio,
            acuerdo de empresa o, en su defecto, decisión de la empresa previa consulta a la
            representación legal. Es lo primero que pide una inspección: sin ese documento, el
            registro puede ser impecable y el requerimiento seguir incumplido. Archívalo aquí.
          </Alert>
        ) : (
          <Alert kind="success" title="El acuerdo del art. 34.9 está archivado">
            Puedes descargarlo en cualquier momento y sustituirlo cuando cambie: el anterior se
            archiva con su periodo de vigencia, que es lo que importa si la inspección revisa meses
            pasados.
          </Alert>
        )}

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Archivar un documento</div>
              <p className="card__desc">
                PDF, imagen o documento ofimático, hasta 10 MB. Se guarda dentro de la base de datos,
                así que entra en la misma copia de seguridad que el registro de jornada.
              </p>
            </div>
            <IconShield size={20} className="muted" />
          </div>
          <div className="card__body">
            <form onSubmit={onUpload} noValidate>
              <div className="form-grid">
                <Field label="Tipo de documento" required htmlFor="d-kind" full>
                  <select id="d-kind" value={form.kind} onChange={set('kind')}>
                    {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                </Field>
                <Field label="Título" required htmlFor="d-title" full>
                  <input
                    id="d-title"
                    required
                    minLength={3}
                    placeholder="Ej.: Acuerdo de empresa sobre registro de jornada 2026"
                    value={form.title}
                    onChange={set('title')}
                  />
                </Field>
                {form.kind === 'pacto_complementarias' && (
                  <Field
                    label="Persona"
                    required
                    htmlFor="d-user"
                    full
                    hint="El pacto de horas complementarias es individual. Solo aparecen las personas con contrato a tiempo parcial."
                  >
                    <select id="d-user" required value={form.targetUserId} onChange={set('targetUserId')}>
                      <option value="">— Selecciona —</option>
                      {partTimeStaff.map((u) => (
                        <option key={u.id} value={u.id}>{u.fullName}</option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field label="En vigor desde" htmlFor="d-from">
                  <input
                    id="d-from"
                    type="date"
                    value={form.effectiveFrom}
                    onChange={set('effectiveFrom')}
                  />
                </Field>
                <Field label="Fichero" required htmlFor="d-file">
                  <input
                    id="d-file"
                    ref={fileRef}
                    type="file"
                    required
                    accept=".pdf,.png,.jpg,.jpeg,.docx,.odt"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </Field>
                <Field label="Notas" htmlFor="d-notes" full>
                  <input id="d-notes" value={form.notes} onChange={set('notes')} />
                </Field>
              </div>

              {form.kind === 'pacto_complementarias' && partTimeStaff.length === 0 && (
                <div style={{ marginTop: '1rem' }}>
                  <Alert kind="info" title="Nadie con contrato a tiempo parcial">
                    Marca el contrato como parcial en la ficha de la persona antes de archivar su
                    pacto de horas complementarias.
                  </Alert>
                </div>
              )}

              <div className="row row--end" style={{ marginTop: '1.1rem' }}>
                <button className="btn" disabled={busy || !file || form.title.trim().length < 3}>
                  {busy && <span className="spinner" />}
                  <IconFile size={16} />
                  Archivar documento
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Documentos en vigor</div>
              <p className="card__desc">
                {vigentes.length} {vigentes.length === 1 ? 'documento' : 'documentos'}. Cada descarga
                queda registrada en la auditoría.
              </p>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Documento</th>
                    <th>Tipo</th>
                    <th>Vigencia</th>
                    <th>Archivado</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {vigentes.length === 0 && (
                    <EmptyRow colSpan={5} icon={IconFile} title="Sin documentos archivados">
                      Empieza por el acuerdo o la decisión que organiza el registro de jornada.
                    </EmptyRow>
                  )}
                  {vigentes.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <div className="strong">{d.title}</div>
                        <div className="muted small">
                          {d.filename} · {fmtSize(d.byteSize)}
                          {d.targetName && <> · {d.targetName}</>}
                        </div>
                        {d.notes && <div className="muted small">{d.notes}</div>}
                      </td>
                      <td>
                        <span className={`pill pill--${KIND_PILL[d.kind] ?? 'neutral'}`}>
                          {d.kindLabel}
                        </span>
                      </td>
                      <td className="small muted">
                        {d.effectiveFrom ? <>desde {fmtDate(d.effectiveFrom)}</> : '—'}
                      </td>
                      <td className="small muted">
                        {fmtDate(d.createdAt)}
                        {d.uploadedBy && <div>por {d.uploadedBy}</div>}
                      </td>
                      <td>
                        <div className="cell-actions">
                          <a
                            className="btn btn--secondary btn--sm"
                            href={`/api/documents/${d.id}/content`}
                          >
                            <IconDownload size={14} />
                            Descargar
                          </a>
                          <button
                            className="btn btn--secondary btn--sm"
                            disabled={busy}
                            title="Cerrar su vigencia sin borrarlo: lo que importa en una inspección es qué documento regía en cada periodo."
                            onClick={() =>
                              run(
                                () => api('POST', `/api/documents/${d.id}/archive`),
                                'Vigencia cerrada. El documento sigue consultable.'
                              )
                            }
                          >
                            <IconX size={14} />
                            Archivar
                          </button>
                          <button
                            className="btn btn--danger btn--sm"
                            disabled={busy}
                            onClick={() => {
                              if (!window.confirm(
                                `¿Eliminar «${d.title}»?\n\nSi lo que quieres es sustituirlo por una versión nueva, usa «Archivar»: así queda constancia de qué documento regía en cada periodo. La eliminación queda registrada en la auditoría.`
                              )) return;
                              run(
                                () => api('DELETE', `/api/documents/${d.id}`),
                                'Documento eliminado. La auditoría conserva su título y su huella.'
                              );
                            }}
                          >
                            <IconTrash size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {archivados.length > 0 && (
          <div className="card card--flush">
            <div className="card__head">
              <div>
                <div className="card__title">Histórico</div>
                <p className="card__desc">
                  Documentos con vigencia cerrada. Se conservan porque una inspección puede revisar
                  meses en los que regían estos y no los actuales.
                </p>
              </div>
            </div>
            <div className="card__body">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Documento</th><th>Tipo</th><th>Vigencia</th><th /></tr>
                  </thead>
                  <tbody>
                    {archivados.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <div className="strong">{d.title}</div>
                          <div className="muted small">{d.filename} · {fmtSize(d.byteSize)}</div>
                        </td>
                        <td><span className="pill pill--neutral">{d.kindLabel}</span></td>
                        <td className="small muted">
                          {fmtDate(d.effectiveFrom)} → {fmtDate(d.effectiveTo)}
                        </td>
                        <td>
                          <div className="cell-actions">
                            <a
                              className="btn btn--secondary btn--sm"
                              href={`/api/documents/${d.id}/content`}
                            >
                              <IconDownload size={14} />
                              Descargar
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Qué conviene tener archivado</div>
            </div>
            <IconAlert size={20} className="muted" />
          </div>
          <div className="card__body">
            <ul className="bullets small">
              <li>
                <strong>El acuerdo o la decisión que organiza el registro.</strong> Obligatorio
                (art. 34.9 ET). Si no hay convenio ni acuerdo de empresa, vale la decisión de la
                empresa, pero previa consulta a la representación legal —y esa consulta también
                conviene documentarla.
              </li>
              <li>
                <strong>El convenio colectivo aplicable</strong>, que puede modificar topes de horas
                extraordinarias y de complementarias.
              </li>
              <li>
                <strong>Los pactos de horas complementarias</strong> de cada persona a tiempo
                parcial. Sin pacto escrito no pueden realizarse (art. 12.5 ET), y el panel avisa
                cuando detecta horas sin pacto registrado.
              </li>
              <li>
                <strong>Las instrucciones de uso</strong> entregadas a la plantilla: acreditan que
                se les informó de cómo fichar y de sus derechos sobre el registro.
              </li>
            </ul>
            <div style={{ marginTop: '1rem' }}>
              <Alert kind="info" title="La plantilla puede consultar los documentos generales">
                <IconCheckCircle size={13} /> Cada persona ve desde su perfil el acuerdo, el
                convenio y las instrucciones, además de su propio pacto de complementarias. Es el
                documento que rige cómo se registra su jornada.
              </Alert>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
