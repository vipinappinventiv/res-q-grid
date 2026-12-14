import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Resend } from 'resend';
import type { AppConfig } from '../../../config/env.validation';
import {
  EMAIL_SEND_FAILED_LOG,
  EMAIL_SEND_FAILED_MESSAGE,
} from '../../../constants/messages.constants';
import { passwordResetOtpEmail } from './templates/password-reset-otp';
import { registrationOtpEmail } from './templates/registration-otp';

@Injectable()
export class EmailService {
  private readonly resend: Resend;
  private readonly fromEmail: string;

  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(EmailService.name);
    this.resend = new Resend(config.get('RESEND_API_KEY', { infer: true }));
    this.fromEmail = config.get('RESEND_FROM_EMAIL', { infer: true });
  }

  /**
   * Sends a registration OTP email. Callers supply the plaintext OTP;
   * this service never logs it.
   */
  async sendRegistrationOtp(to: string, otp: string): Promise<void> {
    await this.sendOtpEmail(to, registrationOtpEmail(otp));
  }

  /**
   * Sends a password-reset OTP email. Callers supply the plaintext OTP;
   * this service never logs it.
   */
  async sendPasswordResetOtp(to: string, otp: string): Promise<void> {
    await this.sendOtpEmail(to, passwordResetOtpEmail(otp));
  }

  private async sendOtpEmail(
    to: string,
    content: { subject: string; html: string; text: string },
  ): Promise<void> {
    try {
      const { error } = await this.resend.emails.send({
        from: this.fromEmail,
        to: 'vipindubeyyy@gmail.com',
        // to,
        subject: content.subject,
        html: content.html,
        text: content.text,
      });

      if (error !== null) {
        this.logProviderFailure(error);
        throw new Error(EMAIL_SEND_FAILED_MESSAGE);
      }
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        error.message === EMAIL_SEND_FAILED_MESSAGE
      ) {
        throw error;
      }

      this.logProviderFailure(error);
      throw new Error(EMAIL_SEND_FAILED_MESSAGE);
    }
  }

  private logProviderFailure(error: unknown): void {
    this.logger.error({ err: safeErrorFields(error) }, EMAIL_SEND_FAILED_LOG);
  }
}

function safeErrorFields(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: redactSecrets(error.message),
    };
  }

  if (isRecord(error) && typeof error.message === 'string') {
    return {
      name: typeof error.name === 'string' ? error.name : 'Error',
      message: redactSecrets(error.message),
    };
  }

  return { name: 'Error', message: EMAIL_SEND_FAILED_MESSAGE };
}

function redactSecrets(message: string): string {
  return message.replaceAll(/re_[A-Za-z0-9_]+/g, 're_[redacted]');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
