# Pendientes

Estado a 20 de agosto de 2026.

Lo que está hecho no se repite aquí: para eso está el `README.md`. Esto es
solo lo que falta, con el detalle suficiente para retomarlo sin volver a
investigarlo.

**Verificación en esta fecha:** 102 pruebas unitarias y 278 comprobaciones
end-to-end, todas en verde (`npm test` y `npm run smoke` en el servidor).
Para el smoke hay que recrear la base y reiniciar el servidor: ver 1.2.

## Lo que queda, en una línea

| Qué | Dónde | Por qué no está |
|---|---|---|
| Acceso directo de la Inspección | 2.3 | El reglamento que lo exigiría no está aprobado |
| Flujo de aprobación de altas manuales | 3.1 | Decidido, sin implementar |
| Buscador, notificaciones y «Next Shift» | 3.4 | Detalles de diseño sin funcionalidad detrás |
| Lista de comprobación de despliegue | 4 | Depende del entorno real |
| Deuda técnica menor | 5 | Nada bloqueante |

Las secciones marcadas **HECHO** se conservan porque documentan **por qué** se
resolvió así, que es lo que no se puede deducir del código.

---

## 1. Bugs conocidos

### 1.1 Desbordamiento horizontal — NO EXISTÍA (cerrado)

**Era un artefacto de mi propia herramienta de medición, no un fallo de la
aplicación.** Chrome en headless sobre Windows tiene un **ancho mínimo de ventana
de unos 500 px**: al pedirle `--window-size=390` renderiza la página a ~500 px CSS
y luego **recorta** el PNG a 390. Todo lo que quedaba entre 390 y 500 desaparecía
de la imagen, no de la maquetación.

Medido con un script dentro de la propia página:

```
vw=500  scrollW=500
.auth__panel  x=0   w=500  padL=24px
.auth__form   x=50  w=400  maxW=400px
DESBORDAN: 0          <-- ningún elemento se sale
```

`--force-device-scale-factor` no ayuda: sube el viewport (762 px), no lo baja.

La comprobación con la «regla» que en su momento se dio por concluyente **no lo
era**: en un render de 500 px recortado a 390, tanto una barra de 390 px como una
de `100vw` llenan los 390 px visibles, así que parecían idénticas.

Y la maquetación es correcta también sobre el papel: `.auth__form` tiene
`width: 100%` y `max-width: min(400px, 100%)`, así que en un viewport de 390 se
queda en 342 dentro de una caja de contenido de 342.

**Lección para la próxima vez:** para verificar anchos de móvil con este Chrome,
no sirve `--window-size`. Hay que medir desde dentro de la página
(`clientWidth`, `scrollWidth`, `getBoundingClientRect`) o usar el modo dispositivo
de un navegador real.

<details>
<summary>Diagnóstico original (se conserva por si reaparece algo parecido)</summary>

### Desbordamiento horizontal en pantallas estrechas — SIN RESOLVER

**Síntoma.** Por debajo de unos 490 px de ancho, el contenido se sale por la
derecha y queda cortado. Se reproduce en páginas reales, no solo en maquetas:
verificado en `/login` a 390 px.

**Cómo reproducirlo.**

```bash
cd client && npm run dev
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless --disable-gpu \
  --hide-scrollbars --window-size=390,860 --screenshot=out.png \
  "http://localhost:5173/login"
```

En la captura, la tarjeta del formulario empieza en x≈48 y mide unos 400 px
(su `max-width`), así que termina fuera de un viewport de 390.

**Lo que ya se ha descartado.** Ninguna de estas tres cosas lo arregla:

1. `min-width: 0` en toda la cadena de items flex/grid
   (`.shell__main`, `.shell__content`, `.topbar__inner`, `.auth`, `.auth__panel`,
   `.auth__form`, `.punchcard`, `.card`, `.stat`). *Se ha dejado aplicado porque
   es correcto de todas formas.*
2. `minmax(0, 1fr)` en los tracks de grid en lugar de `1fr`. *También se ha
   dejado: `1fr` es `minmax(auto, 1fr)` y ese mínimo `auto` impide encoger.*
3. `max-width: min(400px, 100%)` en `.auth__form`.

**Lo que sí se ha confirmado.**

- El viewport renderizado es realmente 390 px: una regla de 390 px ocupa todo el
  ancho y una de 490 px se sale. No es un artefacto de la captura.
- El bloque `@media (max-width: 900px)` **sí se aplica** en esa página: aparece la
  marca sobre el formulario (`.auth__form-brand`) y la tarjeta con borde y sombra,
  que son reglas exclusivamente móviles.
- La regla `.auth__form` del bloque móvil se aplica: al forzarle
  `max-width: 200px; background: yellow` de prueba, la tarjeta se volvió amarilla
  y midió 200 px.

**Pista sin acotar.** Durante el diagnóstico se inyectaron dos barras de
referencia con `position: fixed; top: 0`, y se renderizaron a **258 px del borde
superior** en lugar de en el 0. Eso apunta a que algún ancestro está creando un
bloque contenedor inesperado (`transform`, `filter`, `backdrop-filter`,
`contain`, `will-change`, `perspective`). Por ahí es por donde hay que seguir:
localizar qué ancestro lo provoca probablemente explique también el
desbordamiento, porque afectaría a la resolución de porcentajes.

**Nota.** `backdrop-filter` ya causó un bug análogo y confirmado: en `.topbar`
convertía a la barra en bloque contenedor de `.topbar__quick`, que es
`position: fixed`, y la barra de fichar acabó anclada al fondo de la barra
superior tapando la hamburguesa, la marca y el avatar. Está arreglado
(`backdrop-filter: none` en móvil), pero conviene revisar si queda otro caso.

</details>

### 1.2 El smoke test no es idempotente

Ejecutarlo dos veces seguidas contra la misma base falla ~9 checks: el limitador
de intentos de login se dispara y los datos de la ejecución anterior siguen ahí.
No es un fallo del código de la aplicación, pero conviene que el script recree su
propio estado o que se documente que hay que reiniciar servidor y base entre
pasadas.

---

## 2. Cumplimiento normativo

De los nueve huecos que se identificaron, **quedan dos**, y ninguno es un
bloqueante de normativa vigente: uno depende de un reglamento que todavía no
existe (2.3) y el otro es una decisión de producto ya tomada pero sin
implementar (3.1).

Cerrados desde la última revisión: réplica externa de copias, validación de
NIF/CIF con dígito de control, purga a los 4 años, calendario laboral y
ausencias, horas extraordinarias del art. 35.5, rol de representación legal,
jornada a tiempo parcial del art. 12.4.c y archivo documental del art. 34.9.

### 2.1 Rol de representante legal de los trabajadores — HECHO

Rol `worker_rep` con acceso de **solo lectura** al registro de la plantilla
(migración 007). No ficha por nadie, no subsana, no da de alta ni de baja, y su
organización puede retirarle el acceso (`organizations.worker_rep_access`) si el
convenio lo limita.

La duda sobre el alcance se resolvió por lo más defendible: **ve los registros
individuales**, porque el art. 34.9 le reconoce el acceso al registro —que es
individual por definición— y un agregado no permitiría detectar el
incumplimiento de una persona concreta. A cambio, **cada consulta suya queda
auditada** (`worker_rep_access`): son datos personales de terceros y su acceso
tiene que ser trazable.

### 2.2 Horas extraordinarias — HECHO

`services/overtime.js` clasifica cada jornada contra el calendario laboral:
ordinarias hasta la jornada diaria, extraordinarias el exceso, y el trabajo en
día festivo, de descanso o de ausencia **en un cubo aparte**, porque su
tratamiento y su retribución son distintos y mezclarlos daría una cifra inútil
para la nómina. Se marca además el exceso sobre las 9 h diarias del art. 34.3 y
se avisa del tope anual de 80 h del art. 35.2 antes de alcanzarlo.

La totalización aparece en el resumen del trabajador, en el panel de la
organización y en un bloque propio de los informes CSV y PDF.

Lo que el módulo **no** decide, a propósito: si las extraordinarias se abonan o
se compensan con descanso (art. 35.1). Eso no se puede inferir de unos marcajes,
y por eso el tope anual se presenta como aviso y no como veredicto.

### 2.3 Acceso directo de la Inspección

Hoy un inspector necesita que un administrador entre y exporte. El reglamento del
registro digital que estaba en tramitación apuntaba a acceso remoto e inmediato
sin que la empresa medie.

**Antes de implementarlo hay que verificar en el BOE qué está aprobado y qué
exige.** El proyecto de ley que lo contenía (junto a la jornada de 37,5 h) fue
rechazado en el Congreso en septiembre de 2025, y el Ministerio anunció sacarlo
por Real Decreto aparte. Diseñar esto a ciegas es tirar trabajo.

### 2.4 Festivos y vacaciones — HECHO

Migración 006: tablas `holidays` (con ámbito nacional, autonómico o local) y
`absences` (vacaciones, bajas y permisos), más `workdays_per_week` y
`overtime_yearly_cap` por organización. Pantalla **Calendario y ausencias** con
importación de los festivos nacionales, incluido el Viernes Santo, que se calcula
(algoritmo de Gauss/Meeus) porque es móvil.

Los autonómicos y locales se añaden a mano y la pantalla lo dice: dependen del
centro de trabajo y no se pueden adivinar.

### 2.5 Jornada a tiempo parcial — HECHO

Migración 009: `users.part_time` y `users.complementary_pct`. Se dejó de mirar
`contract_type`, que era texto libre con un desplegable que mezclaba cosas no
excluyentes —un indefinido puede ser a tiempo parcial— y decidir una clasificación
de nómina con un LIKE sobre texto libre no es aceptable.

Lo sustantivo: a tiempo parcial **no existen las horas extraordinarias**
(art. 12.4.c). El exceso sobre la jornada son **complementarias**, con pacto
escrito, tope propio (30% del art. 12.5, hasta el 60% por convenio) y otra
retribución. El sistema las separa, avisa cuando se pasan del tope y avisa —esto
es lo que más cuesta en una inspección— cuando **hay complementarias sin pacto
registrado**.

Sobre la entrega: los informes de una persona a tiempo parcial llevan la
totalización del art. 12.4.c en vez de la del 35.5, y cada emisión se audita con
acción propia (`part_time_summary`). La pantalla de Informes lleva un seguimiento
mes a mes de a quién se le ha emitido su resumen y a quién le falta, porque el
artículo no se cumple calculando las horas sino **entregándolas**.

### 2.6 Archivo del acuerdo de empresa — HECHO

Migración 010 y pantalla **Documentación**. Guarda el acuerdo que organiza el
registro, el convenio aplicable, el acta de consulta a la representación, las
instrucciones internas y los pactos individuales de horas complementarias.

Decisiones que conviene recordar:

- **El contenido va en la base de datos, no en disco.** La copia de seguridad que
  la empresa hace y verifica es la de la base; un fichero en el sistema de
  archivos del servidor se queda fuera sin que nadie se entere. A cambio, límite
  de 10 MB por documento.
- **El tipo se comprueba por la firma binaria**, no por el `Content-Type` que
  declara el navegador, y todo se sirve como adjunto con `nosniff`.
- **La plantilla puede consultar** el acuerdo, el convenio y las instrucciones
  desde su perfil, además de su propio pacto. Es el documento que rige cómo se
  registra su jornada; esconderlo sería difícil de defender.
- **Un acuerdo sustituido no se borra, se archiva** con su periodo de vigencia:
  lo que importa en una inspección es qué documento regía en el mes revisado.
- Si no consta un acuerdo en vigor, el panel de control lo avisa. El registro
  puede ser impecable y el art. 34.9 seguir incumplido por falta de ese papel.

---

## 3. Funcionalidad de los diseños que falta

De las pantallas de Google Stitch en `docs/`.

### 3.1 Flujo de aprobación — decidido, sin implementar

Se acordó el modelo **mixto**:

- Lo que registra la **administración** se aplica al instante: es quien responde
  legalmente del registro.
- Lo que pide un **empleado** queda **pendiente** y no altera el cómputo hasta que
  la administración lo aprueba o rechaza.

Es lo que muestran los diseños («Pending/Approved», «Approve All (3)»,
«Corrections require supervisor approval») y lo más defendible: nadie modifica su
propio registro de jornada de forma unilateral.

**Estado actual:** el alta manual del empleado (`POST /api/clock/journey`) se
aplica **al instante**, marcada como declarada y auditada. Por eso el botón se
llama «Añadir jornada» y no «Solicitar»: etiquetarlo como solicitud sería mentir
sobre lo que hace.

Implica: tabla de solicitudes, bandeja de aprobaciones, estados en la tabla del
registro, y reutilizar `insertJourney()` en el momento de aprobar con el
administrador como actor.

### 3.2 Activar y desactivar organizaciones — HECHO

Migración 008: `organizations.status` con `suspended_at` y `suspended_reason`
obligatorio. Suspender corta el acceso a **toda** la organización —también a su
administración—, revoca las sesiones abiertas en la misma transacción y deja los
registros intactos: la empresa sigue obligada a conservarlos cuatro años, y el
superadministrador puede seguir emitiendo sus informes para la Inspección.

Quien lo intente recibe un mensaje que explica que los registros se conservan, en
lugar de un «credenciales incorrectas» que le haría reintentar sin entender nada.
Reversible en cualquier momento, y todo auditado.

### 3.3 Eliminar usuarios — HECHO

Resuelto de una forma que conviene entender antes de tocarla. Un `DELETE` real es
imposible por diseño: `audit_logs` referencia `users` con `ON DELETE RESTRICT` y
**toda** cuenta nace con un asiento de auditoría, así que ninguna es físicamente
borrable. Eso es una propiedad deseada, no un obstáculo.

«Suprimir» significa entonces: credencial destruida, sesiones revocadas,
invitaciones pendientes invalidadas, correo liberado para poder reutilizarlo y
estado `deleted` irreversible.

- Si la cuenta **nunca fichó**, no hay registro que preservar y los datos
  personales se van también (nombre y NIF).
- Si **tiene registro**, el nombre y el NIF se conservan mientras ese registro
  siga dentro del plazo legal: el art. 34.9 exige que sea atribuible a una
  persona identificada. Lo que desaparece es el acceso, no la prueba. La interfaz
  lo explica con esas palabras.

Salvaguardas: hay que dar de baja antes de suprimir, no se puede suprimir la
única administración de una organización, ni una cuenta de otra organización, ni
la propia. Motivo obligatorio y todo auditado.

### 3.4 Detalles menores del diseño

- **Buscador de la barra superior.** El hueco existe (`AppShell` acepta una prop
  `search`), pero ninguna pantalla lo usa. En móvil se oculta a propósito.
- **Campana de notificaciones.** No implementada.
- **«Next Shift».** Requiere planificación de turnos, que no existe en el modelo.

---

## 4. Antes de desplegar en producción

- [ ] **Cambiar las tres contraseñas demo.** Están en `server/.env` en claro (es
      su sitio, el archivo está fuera de git) pero se han escrito en una
      conversación, así que dalas por comprometidas. Para producción basta dejar
      `DEMO_ADMIN_PASSWORD` y `DEMO_USER_PASSWORD` vacías: el seed no crea esas
      cuentas.
- [ ] **Generar `SESSION_SECRET`.** La aplicación se niega a arrancar en
      producción con un valor de ejemplo, pero hay que generarlo:
      `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- [ ] **Configurar SMTP.** Sin él no salen invitaciones ni restablecimientos, y en
      producción la aplicación no arranca. El panel de Empleados avisa en rojo si
      no está operativo.
- [ ] **Configurar `OFFSITE_REMOTE`.** El servicio de réplica externa existe y
      funciona, pero si se deja vacío solo avisa en el log y no hace nada. Sin él,
      perder el VPS es perder los 4 años de registro.
- [ ] **Probar una restauración.** Una copia que nunca se ha restaurado no es una
      copia.
- [ ] **Programar la purga** (`npm run purge:apply`) mensualmente. No se ha
      automatizado a propósito: borrar registros de jornada merece revisarse antes
      de dejarlo en piloto automático.
- [ ] **Revisión por un laboralista.** El registro es técnicamente sólido e
      inalterable, pero eso no certifica que cumpla. Y si se vende como servicio,
      hace falta el contrato de encargado de tratamiento firmado con cada empresa
      (borrador en `docs/contrato-encargado-tratamiento.md`).
- [ ] **`APP_BASE_URL`** apunta a `localhost:5173`. En producción, al dominio real,
      o los enlaces de invitación y restablecimiento no funcionarán.
- [ ] El servidor de desarrollo de Vite escucha en toda la red local
      (`host: true` en `vite.config.js`) para poder probar desde el móvil. Es solo
      para desarrollo.

---

## 5. Deuda técnica menor

- **Sin paginación en la auditoría.** `LIMIT 500` fijo. Con retención de 4 años,
  los movimientos antiguos son inalcanzables desde la interfaz. El registro de
  horas sí tiene paginación.
- **El administrador puede subsanar sus propios fichajes.** Queda auditado, pero
  convendría marcarlo de forma visible o exigir un segundo aprobador.
- **Tema oscuro poco probado.** Los tokens están completos y elegidos para fondo
  oscuro, pero no se ha revisado pantalla por pantalla.
- **`docs/` con los diseños de Stitch** pesa 2,3 MB. Si molesta en el repositorio,
  moverlo fuera y dejar solo los `DESIGN.md`, que son los que definen los tokens.
- **El seguimiento del art. 12.4.c hace una consulta por persona.** `part-time-status`
  recorre la plantilla a tiempo parcial una a una. Con veinte personas no se nota;
  con doscientas habrá que agrupar los eventos en una sola consulta, como ya hace
  el panel de control.
- **Los festivos autonómicos y locales se teclean.** No hay fuente oficial
  legible por máquina que cubra los 8.000 municipios. Un importador por comunidad
  autónoma sería el siguiente paso razonable.
- **El aviso del tope anual de extraordinarias cuenta todas las registradas.** El
  art. 35.2 computa solo las abonadas, y la aplicación no sabe cuáles se
  compensaron con descanso. Está etiquetado como aviso, no como veredicto, pero si
  se quisiera que fuese exacto habría que registrar esa decisión por jornada.
