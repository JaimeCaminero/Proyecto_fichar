/**
 * Identidad del producto — ÚNICO sitio donde cambiar el nombre.
 *
 * Si vendes esto con otra marca (o con la del cliente), cambia `name` y `tagline`
 * aquí: el logotipo, el título de la pestaña, las pantallas de acceso y el pie
 * los leen de este archivo. El favicon y el <title> están en `index.html`.
 */
export const BRAND = {
  name: 'Jornada',
  tagline: 'Control horario',
  /** Frase de la pantalla de acceso. */
  claim: 'El registro de jornada de tu equipo, listo para la Inspección',
  /** Se muestra en el pie de la aplicación. */
  legal: 'Registro conforme al art. 34.9 del Estatuto de los Trabajadores y al RD-ley 8/2019.',
};

/** Argumentos del panel de bienvenida del acceso. */
export const HIGHLIGHTS = [
  {
    title: 'Registros inalterables',
    text: 'Cada marcaje se sella con la hora del servidor y la base de datos impide modificarlo o borrarlo.',
  },
  {
    title: 'Trazabilidad completa',
    text: 'Las subsanaciones no borran nada: crean un asiento nuevo con autor, fecha y motivo.',
  },
  {
    title: 'Informes en un clic',
    text: 'PDF y CSV con los datos de empresa, trabajador y detalle diario, listos para entregar.',
  },
];
