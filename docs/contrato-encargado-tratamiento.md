# CONTRATO DE ENCARGADO DE TRATAMIENTO DE DATOS PERSONALES

**(art. 28 del Reglamento (UE) 2016/679 — RGPD, y art. 32 de la Ley Orgánica 3/2018 — LOPDGDD)**

> Plantilla para formalizar entre la empresa cliente (responsable) y el proveedor de la
> aplicación de control horario (encargado). Cumplimentar los campos entre corchetes `[...]`
> y revisar por asesoría jurídica antes de su firma.

---

## REUNIDOS

**De una parte**, `[RAZÓN SOCIAL DE LA EMPRESA CLIENTE]`, con CIF `[CIF]` y domicilio en
`[DIRECCIÓN COMPLETA]`, representada por `[NOMBRE Y CARGO]`, en adelante, **el Responsable**.

**De otra parte**, `[RAZÓN SOCIAL DEL PROVEEDOR]`, con CIF `[CIF]` y domicilio en
`[DIRECCIÓN COMPLETA]`, representada por `[NOMBRE Y CARGO]`, en adelante, **el Encargado**.

## EXPONEN

I. Que el Responsable ha contratado al Encargado la prestación del servicio de la aplicación
de registro de jornada «Fichaje Digital», en adelante **el Servicio**.

II. Que para la prestación del Servicio el Encargado tratará datos personales por cuenta del
Responsable, por lo que ambas partes formalizan el presente contrato conforme al art. 28 RGPD.

## CLÁUSULAS

### 1. Objeto y duración

1.1. El presente contrato regula el tratamiento de datos personales que el Encargado realiza
por cuenta del Responsable con ocasión del Servicio, y tiene la misma duración que este,
quedando sujeto a lo dispuesto en la cláusula 8 para la fase posterior a su terminación.

### 2. Naturaleza, finalidad y categorías del tratamiento

2.1. **Finalidad**: prestación del Servicio de registro diario de jornada conforme al
art. 34.9 del Estatuto de los Trabajadores y al Real Decreto-ley 8/2019, incluyendo la
conservación de los registros durante el plazo legal de 4 años y su puesta a disposición del
Responsable y, a través de él, de la Inspección de Trabajo y Seguridad Social.

2.2. **Categorías de interesados**: personas trabajadoras y personal administrador designado
por el Responsable.

2.3. **Categorías de datos**: identificativos (nombre, correo electrónico, NIF/NIE), marcajes
de jornada (tipo, fecha y hora del servidor) y datos técnicos de seguridad del marcaje
(dirección IP y agente de usuario). **No se tratan categorías especiales de datos (art. 9
RGPD) ni datos biométricos.**

2.4. El detalle del tratamiento se recoge en el **Anexo I**.

### 3. Instrucciones documentadas

3.1. El Encargado tratará los datos únicamente siguiendo las instrucciones documentadas del
Responsable, incluidas las del presente contrato. Si alguna instrucción infringiera el RGPD,
el Encargado lo comunicará de inmediato al Responsable.

### 4. Obligaciones del Encargado

El Encargado se compromete a:

a) Garantizar que las personas autorizadas para tratar los datos asumen un compromiso de
   confidencialidad.

b) Aplicar las medidas técnicas y organizativas del **Anexo II**, entre ellas: cifrado en
   tránsito (TLS 1.3), hash de contraseñas (bcrypt), inalterabilidad de los registros de
   fichaje a nivel de base de datos, control de acceso por roles y registro de auditoría de
   las correcciones.

c) No recurrir a otro encargado (subencargado) sin autorización previa del Responsable,
   conforme a la cláusula 6.

d) Asistir al Responsable, teniendo en cuenta la naturaleza del tratamiento, en el
   cumplimiento de las obligaciones relativas al ejercicio de los derechos de las personas
   interesadas (acceso, rectificación, supresión, oposición, limitación y portabilidad).

e) Ayudar al Responsable a garantizar el cumplimiento de las obligaciones de seguridad
   (arts. 32 a 36 RGPD), incluida la notificación de brechas de seguridad.

f) **Notificar al Responsable sin dilación indebida** cualquier brecha de seguridad de los
   datos personales de la que tenga conocimiento, con la información necesaria para que el
   Responsable pueda, en su caso, notificarla a la AEPD en el plazo de 72 horas.

g) Mantener un registro de las actividades de tratamiento realizadas por cuenta del
   Responsable (art. 30.2 RGPD), cuando resulte aplicable.

h) Poner a disposición del Responsable la información necesaria para demostrar el
   cumplimiento de este artículo y **permitir auditorías** —realizadas por el Responsable o
   por un auditor autorizado— con un preaviso razonable de `[15]` días.

### 5. Obligaciones del Responsable

5.1. El Responsable garantiza que dispone de base jurídica para el tratamiento (obligación
legal del art. 34.9 ET), que ha informado a las personas trabajadoras conforme a los arts.
13 y 14 RGPD —pudiendo utilizar la página «Protección de datos» integrada en la aplicación—
y que las instrucciones que imparte son lícitas.

### 6. Subencargados

6.1. El Responsable autoriza de forma general los subencargados siguientes:
`[p. ej.: proveedor de alojamiento VPS — identificar empresa y ubicación UE]`.

6.2. El Encargado informará al Responsable de cualquier incorporación o sustitución de
subencargados, que podrá oponerse en el plazo de `[15]` días. Los subencargados quedarán
sujetos a las mismas obligaciones que el Encargado.

### 7. Transferencias internacionales

7.1. El tratamiento se realiza en servidores ubicados en `[país UE/EEE]`. No se realizarán
transferencias internacionales de datos sin autorización previa y escrita del Responsable y
las garantías del capítulo V RGPD.

### 8. Terminación: devolución y supresión

8.1. A la terminación del Servicio, el Encargado entregará al Responsable la totalidad de
los registros en formatos estándar (CSV/PDF) y, a elección del Responsable, suprimirá o
devolverá los datos personales, salvo obligación legal de conservación, en cuyo caso se
bloquearán conforme al art. 32 LOPDGDD.

### 9. Responsabilidad

9.1. Cada parte responde frente a las personas interesadas y frente a la AEPD por el
incumplimiento de las obligaciones que le sean propias conforme al RGPD.

### 10. Legislación aplicable y jurisdicción

10.1. Este contrato se rige por la legislación española. Para cualquier controversia, las
partes se someten a los Juzgados de `[CIUDAD]`, salvo fuero imperativo distinto.

---

## ANEXO I — Descripción del tratamiento

| Elemento | Descripción |
|---|---|
| Finalidad | Registro diario de jornada (art. 34.9 ET, RD-ley 8/2019) |
| Interesados | Personas trabajadoras y administradores del Responsable |
| Datos | Nombre, email, NIF/NIE; marcajes (tipo, fecha/hora servidor UTC); IP y agente de usuario del marcaje |
| Categorías especiales | Ninguna. Sin biometría, sin geolocalización |
| Conservación | 4 años desde cada registro |
| Destinatarios | Responsable; Inspección de Trabajo y Seguridad Social (a través del Responsable) |
| Transferencias internacionales | No |

## ANEXO II — Medidas técnicas y organizativas

- Cifrado en tránsito: HTTPS con TLS 1.3.
- Contraseñas: hash bcrypt (coste ≥ 10). Tokens de invitación aleatorios, de un solo uso,
  caducidad 72 h, almacenados hasheados (SHA-256).
- Inalterabilidad: la tabla de registros de fichaje es *append-only* (la base de datos
  rechaza UPDATE/DELETE mediante triggers); las correcciones se realizan mediante
  subsanaciones con registro en log de auditoría (autor, fecha, valores y motivo).
- Control de acceso por roles (empleado / administrador / superadministrador); cada persona
  trabajadora accede únicamente a sus propios registros.
- Sesiones: cookies httpOnly + SameSite=Strict, cierre automático por inactividad y
  protección CSRF y contra fuerza bruta (limitación de intentos).
- Copias de seguridad diarias cifradas con conservación mínima de 4 años.
- Pseudonimización no aplicable por la finalidad legal del tratamiento.

---

En `[CIUDAD]`, a `[DÍA]` de `[MES]` de `[AÑO]`.

**Por el Responsable** — Nombre, cargo y firma

**Por el Encargado** — Nombre, cargo y firma
