import nodemailer from 'nodemailer';
import env from './env.js';
import logger from './logger.js';

let transporter = null;

function getTransporter() {
  if (!env.SMTP_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export async function sendOtpEmail({ to, otp, purpose }) {
  const purposeLabel = {
    register: 'account verification',
    reset_password: 'password reset',
    change_email: 'email change',
  }[purpose];

  const subject = `MultiX 07 ${purposeLabel} code`;
  const text = `Your MultiX 07 ${purposeLabel} code is ${otp}. It expires in ${env.OTP_TTL_MINUTES} minutes. If you did not request this, ignore this email.`;

  const transport = getTransporter();

  if (!transport) {
    if (env.NODE_ENV === 'production') {
      logger.error('SMTP is not configured; cannot deliver OTP email.');
      throw new Error('Email delivery is not configured');
    }
    logger.info({ to, otp, purpose }, 'Development OTP (SMTP not configured)');
    return { delivered: false };
  }

  await transport.sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    text,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px"><h2 style="margin:0 0 8px">MultiX 07</h2><p>Your ${purposeLabel} code:</p><p style="font-size:32px;letter-spacing:8px;font-weight:700;margin:16px 0">${otp}</p><p style="color:#64748b">This code expires in ${env.OTP_TTL_MINUTES} minutes. If you did not request it, you can ignore this email.</p></div>`,
  });

  return { delivered: true };
}

export async function sendReleaseNotification({ to, release }) {
  const transport = getTransporter();
  const subject = `MultiX 07 ${release.version} is available`;
  const text = `${release.title || `MultiX 07 ${release.version}`} has been released.\n\n${release.summary || ''}`;

  if (!transport) {
    logger.info({ to, release: release.version }, 'Release notification (SMTP not configured)');
    return { delivered: false };
  }

  await transport.sendMail({ from: env.MAIL_FROM, to, subject, text });
  return { delivered: true };
}
