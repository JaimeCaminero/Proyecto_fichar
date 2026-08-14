import { formatTimeES } from '../utils/time.js';

/**
 * Línea de tiempo de la jornada: barra apilada de parte-a-todo que muestra qué
 * tramos fueron trabajo y cuáles descanso.
 *
 * La escala NO es un día de 24 h fijo, es el propio arco de la jornada (del primer
 * marcaje al último, o a la hora actual si sigue abierta). Un eje de 00:00 a 24:00
 * dejaría la barra casi vacía en una jornada normal y encima se rompería con los
 * turnos de noche.
 *
 * Trabajo y descanso son estados con significado, así que la leyenda va siempre:
 * el color por sí solo no identifica nada.
 */
export default function DayTimeline({ periods = [], openSegment = null, now }) {
  const segments = [
    ...periods.map((p) => ({
      kind: p.kind,
      start: new Date(p.start).getTime(),
      end: new Date(p.end).getTime(),
    })),
    ...(openSegment
      ? [{ kind: openSegment.kind, start: openSegment.start, end: now.getTime(), open: true }]
      : []),
  ].sort((a, b) => a.start - b.start);

  if (segments.length === 0) return null;

  const from = segments[0].start;
  const to = Math.max(...segments.map((s) => s.end));
  const span = Math.max(to - from, 1); // evita dividir por cero en el primer segundo

  const hasBreak = segments.some((s) => s.kind === 'break');
  const hasOpen = segments.some((s) => s.open);

  return (
    <div className="timeline">
      <div className="timeline__track">
        {segments.map((s, i) => {
          const left = ((s.start - from) / span) * 100;
          const width = ((s.end - s.start) / span) * 100;
          const label = `${s.kind === 'break' ? 'Descanso' : 'Trabajo'} de ${formatTimeES(s.start)} a ${
            s.open ? 'ahora' : formatTimeES(s.end)
          }`;
          return (
            <span
              key={`${s.start}-${i}`}
              className={`timeline__seg timeline__seg--${s.open ? 'open' : s.kind}`}
              // Los 2px que se restan son la separación en color de superficie
              // entre tramos contiguos: es el hueco lo que los distingue.
              style={{ left: `${left}%`, width: `max(3px, calc(${width}% - 2px))` }}
              title={label}
            />
          );
        })}
      </div>

      <div className="timeline__scale">
        <span>{formatTimeES(from)}</span>
        <span>{openSegment ? 'ahora' : formatTimeES(to)}</span>
      </div>

      <p className="legend">
        <span className="legend__item">
          <span className="legend__swatch legend__swatch--work" />
          Trabajo
        </span>
        {hasBreak && (
          <span className="legend__item">
            <span className="legend__swatch legend__swatch--break" />
            Descanso
          </span>
        )}
        {hasOpen && (
          <span className="legend__item">
            <span className="legend__swatch legend__swatch--open" />
            En curso
          </span>
        )}
      </p>
    </div>
  );
}
