import { APP_NAME } from '../../../../constants/app.constants';
import { OTP_TTL_SECONDS } from '../../../../constants/otp.constants';

export interface RegistrationOtpEmailContent {
  subject: string;
  html: string;
  text: string;
}

/** Builds subject/html/text for a registration OTP email. */
export function registrationOtpEmail(otp: string): RegistrationOtpEmailContent {
  const subject = `Your ${APP_NAME} verification code`;
  const text = [
    `Your ${APP_NAME} verification code is ${otp}.`,
    `This code expires in ${OTP_TTL_SECONDS} seconds.`,
    'If you did not request this code, you can ignore this email.',
  ].join('\n');
  const html = [
    `<p>Your ${APP_NAME} verification code is <strong>${otp}</strong>.</p>`,
    `<p>This code expires in ${OTP_TTL_SECONDS} seconds.</p>`,
    '<p>If you did not request this code, you can ignore this email.</p>',
  ].join('');

  return { subject, html, text };
}
