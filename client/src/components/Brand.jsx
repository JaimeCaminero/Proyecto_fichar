import { BRAND } from '../brand.js';

/**
 * Logotipo: reloj geométrico con las agujas marcando la hora.
 * El trazo va en `currentColor` salvo el disco, así que el mismo SVG funciona
 * sobre el panel oscuro del acceso y sobre fondo claro en la barra lateral.
 */
export function Logomark({ size = 32 }) {
  return (
    <svg
      className="logomark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="9" className="logomark__plate" />
      <circle cx="16" cy="16" r="10" className="logomark__dial" />
      <path d="M16 9.6V16h4.7" className="logomark__hands" />
    </svg>
  );
}

/**
 * Marca completa. `tone="light"` para fondos oscuros; `compact` oculta el
 * descriptivo cuando el espacio no da (barra lateral estrecha, móvil).
 */
export default function Brand({
  size = 32,
  tone = 'dark',
  compact = false,
  className = '',
  as: Tag = 'div',
  // El resto de props llegan al elemento envolvente: es lo que permite usarla como
  // `<Brand as={Link} to="/" />` sin que `to` se quede por el camino.
  ...rest
}) {
  return (
    <Tag className={`brand brand--${tone}${className ? ` ${className}` : ''}`} {...rest}>
      <Logomark size={size} />
      <span className="brand__text">
        <span className="brand__name">{BRAND.name}</span>
        {!compact && <span className="brand__tagline">{BRAND.tagline}</span>}
      </span>
    </Tag>
  );
}
