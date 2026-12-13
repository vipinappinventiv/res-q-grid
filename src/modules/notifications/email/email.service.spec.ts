import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Resend } from 'resend';
import type { AppConfig } from '../../../config/env.validation';
import { APP_NAME } from '../../../constants/app.constants';
import {
  EMAIL_SEND_FAILED_LOG,
  EMAIL_SEND_FAILED_MESSAGE,
} from '../../../constants/messages.constants';
import { OTP_TTL_SECONDS } from '../../../constants/otp.constants';
import { EmailService } from './email.service';
import { passwordResetOtpEmail } from './templates/password-reset-otp';
import { registrationOtpEmail } from './templates/registration-otp';

jest.mock('resend');

const MockResend = Resend as unknown as jest.Mock;

const apiKey = 're_test_ci_only_not_a_real_key';
const fromEmail = 'ResQGrid <onboarding@resend.dev>';
const recipient = 'ada@example.com';
const otp = '004281';

describe('EmailService', () => {
  let send: jest.Mock;
  let logger: {
    setContext: jest.Mock;
    error: jest.Mock;
  };
  let service: EmailService;

  beforeEach(() => {
    jest.clearAllMocks();

    send = jest.fn();
    MockResend.mockImplementation(() => ({
      emails: { send },
    }));

    logger = {
      setContext: jest.fn(),
      error: jest.fn(),
    };

    const config = {
      get: jest.fn((key: keyof AppConfig) => {
        if (key === 'RESEND_API_KEY') {
          return apiKey;
        }

        if (key === 'RESEND_FROM_EMAIL') {
          return fromEmail;
        }

        throw new Error(`unexpected config key: ${String(key)}`);
      }),
    } as unknown as ConfigService<AppConfig, true>;

    service = new EmailService(config, logger as unknown as PinoLogger);
  });

  it('sends a registration OTP email through Resend', async () => {
    send.mockResolvedValue({ data: { id: 'email_123' }, error: null });

    await expect(
      service.sendRegistrationOtp(recipient, otp),
    ).resolves.toBeUndefined();

    const content = registrationOtpEmail(otp);
    expect(send).toHaveBeenCalledWith({
      from: fromEmail,
      to: recipient,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
    expect(content.subject).toContain(APP_NAME);
    expect(content.text).toContain(otp);
    expect(content.text).toContain(String(OTP_TTL_SECONDS));
    expect(content.html).toContain(otp);
  });

  it('sends a password-reset OTP email through Resend', async () => {
    send.mockResolvedValue({ data: { id: 'email_456' }, error: null });

    await expect(
      service.sendPasswordResetOtp(recipient, otp),
    ).resolves.toBeUndefined();

    const content = passwordResetOtpEmail(otp);
    expect(send).toHaveBeenCalledWith({
      from: fromEmail,
      to: recipient,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
    expect(content.subject.toLowerCase()).toContain('password');
    expect(content.text).toContain(otp);
  });

  it('throws a safe error when Resend returns a provider error', async () => {
    send.mockResolvedValue({
      data: null,
      error: {
        name: 'validation_error',
        message: `Invalid API key ${apiKey}`,
      },
    });

    await expect(service.sendRegistrationOtp(recipient, otp)).rejects.toThrow(
      EMAIL_SEND_FAILED_MESSAGE,
    );

    expect(logger.error).toHaveBeenCalledWith(
      {
        err: {
          name: 'validation_error',
          message: 'Invalid API key re_[redacted]',
        },
      },
      EMAIL_SEND_FAILED_LOG,
    );

    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain(apiKey);
    expect(logged).not.toContain(otp);
  });

  it('throws a safe error when Resend rejects', async () => {
    send.mockRejectedValue(new Error(`network failed for ${apiKey}`));

    const thrown = await service
      .sendRegistrationOtp(recipient, otp)
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(EMAIL_SEND_FAILED_MESSAGE);
    expect((thrown as Error).message).not.toContain(apiKey);
    expect((thrown as Error).message).not.toContain(otp);

    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain(apiKey);
    expect(logged).not.toContain(otp);
    expect(logged).toContain('re_[redacted]');
  });
});

describe('registrationOtpEmail', () => {
  it('includes the OTP in both text and html bodies', () => {
    const content = registrationOtpEmail('123456');

    expect(content.subject).toBe(`Your ${APP_NAME} verification code`);
    expect(content.text).toContain('123456');
    expect(content.html).toContain('<strong>123456</strong>');
  });
});
