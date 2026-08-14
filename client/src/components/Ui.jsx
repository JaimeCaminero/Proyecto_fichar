import { useEffect } from 'react';
import { IconAlert, IconCheckCircle, IconInbox, IconInfo, IconX } from './Icons.jsx';

const ALERT_ICON = {
  error: IconAlert,
  warning: IconAlert,
  success: IconCheckCircle,
  info: IconInfo,
};

/** Aviso con icono: el color nunca es el único portador del significado. */
export function Alert({ kind = 'info', title, children }) {
  const Ico = ALERT_ICON[kind] ?? IconInfo;
  return (
    <div className={`alert alert--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Ico size={17} className="alert__icon" />
      <div className="alert__body">
        {title && <strong>{title}</strong>}
        {children}
      </div>
    </div>
  );
}

/** Encabezado de página: título, descripción y acciones a la derecha. */
export function PageHead({ title, description, children }) {
  return (
    <header className="page-head">
      <div className="page-head__row">
        <div>
          <h1>{title}</h1>
          {description && <p className="page-head__desc">{description}</p>}
        </div>
        {children && <div className="row">{children}</div>}
      </div>
    </header>
  );
}

/** Estado vacío: dice qué falta y qué hacer, no solo «sin datos». */
export function Empty({ icon: Ico = IconInbox, title, children }) {
  return (
    <div className="empty">
      <div className="empty__icon"><Ico size={21} /></div>
      <p className="empty__title">{title}</p>
      {children && <p className="empty__text">{children}</p>}
    </div>
  );
}

/** Fila de tabla con el estado vacío dentro, para no romper el `colSpan`. */
export function EmptyRow({ colSpan, ...rest }) {
  return (
    <tr className="empty--row">
      <td colSpan={colSpan}><Empty {...rest} /></td>
    </tr>
  );
}

/** Campo de formulario con etiqueta, marca de obligatorio y pista. */
export function Field({ label, required, hint, htmlFor, full, children }) {
  return (
    <div className={`field${full ? ' field--full' : ''}`}>
      <label className="field__label" htmlFor={htmlFor}>
        {label} {required && <span className="field__req" aria-hidden="true">*</span>}
      </label>
      {children}
      {hint && <span className="field__hint">{hint}</span>}
    </div>
  );
}

/** Diálogo modal: cierra con Escape y con clic en el fondo. */
export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal" onClick={onClose} role="presentation">
      <div
        className="modal__panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card__head">
          <div className="card__title">{title}</div>
          <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Cerrar">
            <IconX size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
