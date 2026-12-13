import { APP_NAME } from '../../../../constants/app.constants';
import { OTP_TTL_SECONDS } from '../../../../constants/otp.constants';

export interface PasswordResetOtpEmailContent {
  subject: string;
  html: string;
  text: string;
}

/** Builds subject/html/text for a password-reset OTP email. */
export function passwordResetOtpEmail(
  otp: string,
): PasswordResetOtpEmailContent {
  const subject = `Your ${APP_NAME} password reset code`;
  const text = [
    `Your ${APP_NAME} password reset code is ${otp}.`,
    `This code expires in ${OTP_TTL_SECONDS} seconds.`,
    'If you did not request a password reset, you can ignore this email.',
  ].join('\n');
  const html = [
    `<p>Your ${APP_NAME} password reset code is <strong>${otp}</strong>.</p>`,
    `<p>This code expires in ${OTP_TTL_SECONDS} seconds.</p>`,
    '<p>If you did not request a password reset, you can ignore this email.</p>',
  ].join('');

  return { subject, html, text };
}
