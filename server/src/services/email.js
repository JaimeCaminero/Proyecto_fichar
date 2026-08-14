import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  return transporter;
}

/**
 * Envío de un correo. En modo EMAIL_DEV_LOG no envía nada: escribe el enlace por
 * el log del servidor (desarrollo y smoke tests).
 *
 * Los fallos NO se propagan: la operación de negocio (alta de empleado,
 * restablecimiento) ya está confirmada en base de datos cuando llegamos aquí, y
 * un SMTP caído no debe convertirse en un 500 que haga creer al administrador que
 * el alta no se ha hecho. Se devuelve el resultado para que la ruta lo informe.
 */
async function send({ to, subject, text, devLabel, devUrl }) {
  if (config.smtp.devLog) {
    console.log('===== EMAIL (modo desarrollo, no enviado) =====');
    console.log(`Para: ${to}`);
    console.log(`Asunto: ${subject}`);
    console.log(`${devLabel}: ${devUrl}`);
    console.log('===============================================');
    return { sent: false, dev: true };
  }

  if (!config.smtp.host) {
    console.error(`[email] SMTP_HOST sin configurar: no se ha podido enviar "${subject}" a ${to}`);
    return { sent: false, dev: false, error: 'SMTP no configurado' };
  }

  try {
    const info = await getTransporter().sendMail({
      from: config.smtp.from,
      to,
      subject,
      text,
    });
    return { sent: true, dev: false, messageId: info.messageId };
  } catch (err) {
    console.error(`[email] Fallo al enviar "${subject}" a ${to}:`, err.message);
    return { sent: false, dev: false, error: err.message };
  }
}

/** Verifica la conexión SMTP (para el diagnóstico del panel de administración). */
export async function verifySmtp() {
  if (config.smtp.devLog) {
    return { ok: false, mode: 'dev-log', detail: 'EMAIL_DEV_LOG está activo: los correos se escriben en el log del servidor, no se envían.' };
  }
  if (!config.smtp.host) {
    return { ok: false, mode: 'unconfigured', detail: 'SMTP_HOST no está configurado.' };
  }
  try {
    await getTransporter().verify();
    return { ok: true, mode: 'smtp', detail: `Conexión correcta con ${config.smtp.host}:${config.smtp.port}.` };
  } catch (err) {
    return { ok: false, mode: 'smtp', detail: err.message };
  }
}

/** Invitación para definir la contraseña de una cuenta nueva (válida 72 h). */
export async function sendInviteEmail({ to, orgName, inviteUrl }) {
  const subject = `Invitación a ${orgName} — Fichaje Digital`;
  const text = [
    `Has sido dado de alta en el sistema de control horario de ${orgName}.`,
    '',
    'Define tu contraseña desde este enlace (válido 72 horas, un solo uso):',
    inviteUrl,
    '',
    'Si no esperabas este correo, ignóralo.',
  ].join('\n');

  return send({ to, subject, text, devLabel: 'Enlace de invitación', devUrl: inviteUrl });
}

/** Restablecimiento de contraseña (válido 2 h). */
export async function sendPasswordResetEmail({ to, resetUrl, byAdmin = false }) {
  const subject = 'Restablecer tu contraseña — Fichaje Digital';
  const text = [
    byAdmin
      ? 'La administración de tu empresa ha iniciado el restablecimiento de tu contraseña del sistema de control horario.'
      : 'Has solicitado restablecer tu contraseña del sistema de control horario.',
    '',
    'Crea una contraseña nueva desde este enlace (válido 2 horas, un solo uso):',
    resetUrl,
    '',
    'Si no has solicitado este cambio, ignora este correo: tu contraseña actual sigue siendo válida.',
  ].join('\n');

  return send({ to, subject, text, devLabel: 'Enlace de restablecimiento', devUrl: resetUrl });
}
