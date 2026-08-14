import { Link } from 'react-router-dom';
import Brand from '../components/Brand.jsx';
import { IconArrowLeft } from '../components/Icons.jsx';

/**
 * Página pública de información de protección de datos (art. 13 RGPD).
 * Accesible sin sesión desde el login y desde el pie de la aplicación.
 * En este SaaS multiempresa, el responsable del tratamiento es cada empresa
 * empleadora; el proveedor de la aplicación actúa como encargado (art. 28).
 */
export default function Privacy() {
  return (
    <div className="doc-page">
      <div className="row row--between" style={{ marginBottom: '1.5rem' }}>
        <Brand size={30} />
        <Link className="btn btn--secondary btn--sm" to="/login">
          <IconArrowLeft size={15} />
          Volver
        </Link>
      </div>

      <div className="card">
        <div className="card__body prose">
        <h1>Protección de datos personales</h1>
        <p>
          Información para personas trabajadoras conforme al Reglamento (UE) 2016/679 (RGPD)
          y a la Ley Orgánica 3/2018 (LOPDGDD).
        </p>

        <h2>1. ¿Quién es responsable del tratamiento?</h2>
        <p>
          El <strong>responsable del tratamiento es tu empresa empleadora</strong>, que es quien te
          ha dado de alta en esta aplicación y determina la finalidad del registro de jornada. Sus
          datos identificativos (razón social, CIF y contacto) constan en tu contrato de trabajo y
          en el alta de la plataforma.
        </p>
        <p>
          El proveedor de esta aplicación actúa como <strong>encargado del tratamiento</strong>{' '}
          (art. 28 RGPD): trata los datos únicamente siguiendo instrucciones documentadas de tu
          empresa y bajo un contrato de encargo que garantiza la confidencialidad, la seguridad y
          la asistencia en el ejercicio de tus derechos.
        </p>

        <h2>2. ¿Con qué finalidad se tratan tus datos?</h2>
        <p>
          Exclusivamente para el <strong>registro diario de la jornada laboral</strong> (hora de
          entrada, pausas y salida), obligatorio según el artículo 34.9 del Estatuto de los
          Trabajadores y el Real Decreto-ley 8/2019, incluyendo su conservación y puesta a
          disposición de la Inspección de Trabajo y Seguridad Social.
        </p>

        <h2>3. ¿Cuál es la base jurídica?</h2>
        <p>
          El cumplimiento de una <strong>obligación legal</strong> (art. 6.1.c RGPD) y la ejecución
          de la relación laboral (art. 6.1.b RGPD). No se requiere tu consentimiento y no se tratan
          datos para ninguna otra finalidad.
        </p>

        <h2>4. ¿Qué datos se registran?</h2>
        <ul>
          <li>Datos identificativos: nombre, correo electrónico corporativo y NIF/NIE.</li>
          <li>Marcajes de jornada con fecha y hora oficial del servidor (UTC).</li>
          <li>Datos técnicos de seguridad del marcaje: dirección IP y navegador, con el único fin de garantizar la integridad del registro.</li>
        </ul>
        <p>
          La aplicación <strong>no utiliza datos biométricos</strong>, no geolocaliza y no elabora
          perfiles ni toma decisiones automatizadas sobre ti.
        </p>

        <h2>5. ¿Cuánto tiempo se conservan?</h2>
        <p>
          Los registros se conservan durante <strong>4 años</strong>, plazo exigido por la normativa
          laboral, y permanecen a disposición de la persona trabajadora, de sus representantes
          legales y de la Inspección de Trabajo y Seguridad Social. Transcurrido ese plazo se
          bloquean o suprimen.
        </p>

        <h2>6. ¿A quién se comunican?</h2>
        <p>
          No se ceden datos a terceros, salvo obligación legal (Inspección de Trabajo y Seguridad
          Social) y el personal administrador designado por tu empresa. El proveedor de la
          aplicación accede solo para el mantenimiento del servicio, en el marco del contrato de
          encargo. <strong>No se realizan transferencias internacionales de datos.</strong>
        </p>

        <h2>7. ¿Cuáles son tus derechos?</h2>
        <p>Puedes ejercer ante tu empresa (responsable del tratamiento):</p>
        <ul>
          <li><strong>Acceso</strong>: consultar tus registros (disponible siempre en tu panel personal).</li>
          <li><strong>Rectificación</strong>: por la naturaleza inalterable del registro, los errores se corrigen mediante <em>subsanaciones</em> documentadas y auditadas, nunca borrando el asiento original.</li>
          <li><strong>Supresión, limitación y oposición</strong>: con los límites que impone la obligación legal de conservación (4 años).</li>
          <li><strong>Portabilidad</strong>: tus registros son exportables en formatos estándar (PDF/CSV).</li>
        </ul>
        <p>
          Si consideras que no se han atendido correctamente, puedes reclamar ante la{' '}
          <strong>Agencia Española de Protección de Datos</strong> (www.aepd.es).
        </p>

        <h2>8. ¿Cómo se protegen los datos?</h2>
        <ul>
          <li>Cifrado en tránsito (HTTPS con TLS 1.3) y contraseñas con hash robusto (bcrypt).</li>
          <li>Registros de fichaje <strong>inalterables</strong>: la base de datos impide su modificación o borrado.</li>
          <li>Cada persona accede únicamente a sus propios registros; las correcciones quedan auditadas con autor, fecha y motivo.</li>
          <li>Cierre de sesión automático por inactividad y protección contra accesos no autorizados.</li>
        </ul>

        <h2>9. Cookies</h2>
        <p>
          Esta aplicación utiliza <strong>una única cookie técnica de sesión</strong>, imprescindible
          para que funcione el servicio (autenticación). Está exceptuada del deber de consentimiento
          (art. 22.2 LSSI). No se usan cookies de análisis, publicidad ni de terceros.
        </p>

        </div>
        <div className="card__foot row row--between">
          <span className="muted small">
            Última revisión de este texto: agosto de 2026.
          </span>
          <Link className="btn btn--secondary btn--sm" to="/login">
            Volver al inicio de sesión
          </Link>
        </div>
      </div>
    </div>
  );
}
