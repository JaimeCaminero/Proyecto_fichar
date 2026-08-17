/**
 * Anillo de progreso con la acción principal de fichaje en el centro.
 *
 * El anillo mide el avance de la jornada de hoy contra la jornada teórica del
 * contrato, así que de un vistazo se sabe si queda mucho o poco. Cuando se pasa
 * del objetivo el anillo cambia a ámbar en vez de seguir creciendo: es
 * información útil (horas por encima de lo previsto), no un error.
 *
 * El botón central hace SIEMPRE la transición que corresponde al estado, la única
 * que la máquina de estados del servidor va a aceptar. Así no hay que elegir
 * entre cuatro botones iguales.
 */
const R = 74;
const STROKE = 9;
const SIZE = (R + STROKE) * 2;
const C = 2 * Math.PI * R;

const ICONS = {
  play: <path d="M9 6.5v11l9-5.5-9-5.5Z" />,
  stop: <rect x="7.5" y="7.5" width="9" height="9" rx="1.6" />,
  resume: <path d="M9 6.5v11l9-5.5-9-5.5Z" />,
};

export default function ClockRing({
  progress = 0,
  over = false,
  state = 'out',
  action,
  disabled,
  busy,
  onAction,
}) {
  // Se recorta a [0,1] para dibujar: pasado el objetivo el color ya lo indica.
  const shown = Math.max(0, Math.min(1, progress));

  return (
    <div className={`ring ring--${state}${over ? ' ring--over' : ''}`}>
      <svg
        className="ring__svg"
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        aria-hidden="true"
        focusable="false"
      >
        {/* Pista: paso claro del mismo tono que el relleno, para que el estado se
            lea a lo largo de todo el anillo. */}
        <circle
          className="ring__track"
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          fill="none"
          strokeWidth={STROKE}
        />
        <circle
          className="ring__fill"
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - shown)}
          // Se empieza arriba, como un reloj, no a las 3 en punto.
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </svg>

      <button
        type="button"
        className="ring__btn"
        disabled={disabled || busy}
        onClick={onAction}
        aria-label={action.label}
      >
        {busy ? (
          <span className="spinner ring__spinner" />
        ) : (
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
          >
            {ICONS[action.icon]}
          </svg>
        )}
        <span className="ring__btn-label">{action.label}</span>
      </button>
    </div>
  );
}
