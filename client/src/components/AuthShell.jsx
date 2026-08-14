import { Link } from 'react-router-dom';
import Brand from './Brand.jsx';
import { IconCheck } from './Icons.jsx';
import { BRAND, HIGHLIGHTS } from '../brand.js';

/**
 * Marco común de las pantallas sin sesión (acceso, invitación, recuperación).
 *
 * Dos columnas: a la izquierda la marca y qué hace el producto —es lo primero que
 * ve un cliente—, a la derecha el formulario. En móvil el panel de marca se
 * oculta, la marca reaparece sobre el formulario y éste pasa a tarjeta: en una
 * pantalla pequeña el argumentario solo estorbaría a quien quiere fichar.
 */
export default function AuthShell({ title, subtitle, children }) {
  return (
    <div className="auth">
      <aside className="auth__aside on-dark">
        <Brand tone="light" size={34} />

        <div>
          <h2 className="auth__claim">{BRAND.claim}</h2>
          <ul className="auth__points">
            {HIGHLIGHTS.map((h) => (
              <li key={h.title}>
                <span className="auth__point-title">
                  <IconCheck size={16} className="auth__check" />
                  {h.title}
                </span>
                <span className="auth__point-text">{h.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="auth__point-text auth__foot">{BRAND.legal}</p>
      </aside>

      <main className="auth__panel">
        <div className="auth__form">
          <Brand size={30} as="div" className="auth__form-brand" />
          <h1 className="auth__title">{title}</h1>
          {subtitle && <p className="auth__subtitle">{subtitle}</p>}
          {children}
          <p className="auth__legal">
            <Link to="/privacidad">Información de protección de datos</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
