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
 * Envía el email de invitación. En modo EMAIL_DEV_LOG no envía nada:
 * escribe el enlace por el log del servidor (desarrollo).
 */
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

  if (config.smtp.devLog) {
    console.log('===== EMAIL (modo desarrollo, no enviado) =====');
    console.log(`Para: ${to}`);
    console.log(`Asunto: ${subject}`);
    console.log(`Enlace de invitación: ${inviteUrl}`);
    console.log('===============================================');
    return { dev: true };
  }

  const info = await getTransporter().sendMail({
    from: config.smtp.from,
    to,
    subject,
    text,
  });
  return { dev: false, messageId: info.messageId };
}
