# Pendientes

Estado a 19 de agosto de 2026.

Lo que está hecho no se repite aquí: para eso está el `README.md`. Esto es
solo lo que falta, con el detalle suficiente para retomarlo sin volver a
investigarlo.

---

## 1. Bugs conocidos

### 1.1 Desbordamiento horizontal en pantallas estrechas — SIN RESOLVER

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

### 1.2 El smoke test no es idempotente

Ejecutarlo dos veces seguidas contra la misma base falla ~9 checks: el limitador
de intentos de login se dispara y los datos de la ejecución anterior siguen ahí.
No es un fallo del código de la aplicación, pero conviene que el script recree su
propio estado o que se documente que hay que reiniciar servidor y base entre
pasadas.

---

## 2. Cumplimiento normativo

Tres huecos cerrados (réplica externa de copias, validación de NIF/CIF y purga a
los 4 años). Quedan seis. **Los dos primeros son de normativa vigente desde 2019
y bloquean vender esto como producto de cumplimiento.**

### 2.1 Rol de representante legal de los trabajadores — BLOQUEANTE

*Art. 34.9 ET: el registro debe permanecer a disposición de las personas
trabajadoras, **de sus representantes legales** y de la Inspección.*

Hoy solo existen `superadmin`, `admin` y `employee`. Hace falta un cuarto rol con
acceso de lectura al registro de la plantilla.

**Decisión pendiente antes de implementarlo:** ¿el representante debe ver los
registros **individuales** de cada trabajador o solo **datos agregados** de la
plantilla? La ley reconoce el acceso pero no precisa el alcance, y suele fijarlo
el convenio. Son dos pantallas bastante distintas. *Esta pregunta está sin
contestar.*

Implica: nuevo valor en el `CHECK` de `users.role`, middleware de autorización,
pantalla propia, entrada en el menú de `AppShell` y cobertura en el smoke test.

### 2.2 Horas extraordinarias — BLOQUEANTE

*Art. 35.5 ET: registro día a día y **totalización mensual entregada al
trabajador**, con copia a los representantes.*

Cero implementado: no hay ningún cálculo de horas extra en el código. Lo que hoy
se muestra como «balance» es la diferencia con la jornada contratada, que no es lo
mismo y así está etiquetado en la interfaz.

**Depende de 2.4.** Sin saber qué días son laborables no se puede calcular un
exceso: si el sistema cree que un festivo era laborable, la cifra de horas extra
será falsa. Y esa cifra tiene consecuencias en nómina.

### 2.3 Acceso directo de la Inspección

Hoy un inspector necesita que un administrador entre y exporte. El reglamento del
registro digital que estaba en tramitación apuntaba a acceso remoto e inmediato
sin que la empresa medie.

**Antes de implementarlo hay que verificar en el BOE qué está aprobado y qué
exige.** El proyecto de ley que lo contenía (junto a la jornada de 37,5 h) fue
rechazado en el Congreso en septiembre de 2025, y el Ministerio anunció sacarlo
por Real Decreto aparte. Diseñar esto a ciegas es tirar trabajo.

### 2.4 Festivos y vacaciones

El balance mensual ignora ambos, así que cualquier cifra de exceso de jornada es
inservible. Es el cambio de modelo de datos más grande que queda: tabla de
festivos (nacionales, autonómicos y locales) y modelo de ausencias.

### 2.5 Jornada a tiempo parcial

*Art. 12.4.c ET: registro diario, total mensual y **copia al trabajador junto con
la nómina**, conservado 4 años.*

El campo `contract_type` ya distingue «Tiempo parcial», pero no hay lógica
específica ni entrega del resumen mensual.

### 2.6 Archivo del acuerdo de empresa

*Art. 34.9: el registro se organiza mediante negociación colectiva, acuerdo de
empresa o, en su defecto, decisión del empresario previa consulta.*

Ese documento hay que poder guardarlo y mostrarlo. Implica almacenamiento de
ficheros (tabla, subida, validación de tipo y tamaño, servido con control de
acceso), que hoy no existe en el proyecto.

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

### 3.2 Activar y desactivar organizaciones

Decidido: bloquear el acceso y revocar las sesiones al instante, conservando los
registros intactos (obligatorio 4 años) y pudiendo seguir generando sus informes.
Reversible.

Falta la columna de estado en `organizations`, las rutas y la columna «Estado» de
la tabla de organizaciones que aparece en el diseño.

### 3.3 Eliminar usuarios

Hoy solo hay baja (con revocación de sesión), que es irreversible solo en
apariencia porque existe reactivación.

**Ojo con el borrado real:** `clock_events.user_id` y `audit_logs.actor_user_id`
referencian `users` con `ON DELETE RESTRICT`, así que una persona con marcajes
**no se puede borrar** sin destruir el registro legal. Lo defendible es: baja +
revocación (ya está) y borrado real solo para cuentas sin ningún registro
asociado.

### 3.4 Detalles menores del diseño

- **Buscador de la barra superior.** El hueco existe (`AppShell` acepta una prop
  `search`), pero ninguna pantalla lo usa. En móvil se oculta a propósito.
- **Campana de notificaciones.** No implementada.
- **«Next Shift».** Requiere planificación de turnos, que no existe en el modelo.
- **Tile de «Overtime».** Aparece en los diseños; deliberadamente **no** se ha
  puesto un número falso. Sale con 2.2.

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
