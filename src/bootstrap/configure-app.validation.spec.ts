import {
  ArgumentsHost,
  BadRequestException,
  type ArgumentMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsEmail, IsString, MinLength } from 'class-validator';
import type { AppConfig } from '../config/env.validation';
import { ResponseExceptionFilter } from '../common/response/response-exception.filter';
import { VALIDATION_FAILED_MESSAGE } from '../constants/messages.constants';
import { createValidationPipe } from './configure-app';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Spec-local only — not a production Auth DTO. */
class SampleRequestDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsEmail()
  email!: string;
}

const bodyMetadata: ArgumentMetadata = {
  type: 'body',
  metatype: SampleRequestDto,
  data: '',
};

describe('createValidationPipe', () => {
  const pipe = createValidationPipe();

  it('accepts valid input and transforms plain objects into the DTO class', async () => {
    const value = (await pipe.transform(
      { name: 'Ada', email: 'ada@example.com' },
      bodyMetadata,
    )) as SampleRequestDto;

    expect(value).toBeInstanceOf(SampleRequestDto);
    expect(value).toEqual({ name: 'Ada', email: 'ada@example.com' });
  });

  it('rejects a missing required field', async () => {
    await expect(
      pipe.transform({ email: 'ada@example.com' }, bodyMetadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an invalid email format', async () => {
    await expect(
      pipe.transform({ name: 'Ada', email: 'not-an-email' }, bodyMetadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties', async () => {
    await expect(
      pipe.transform(
        { name: 'Ada', email: 'ada@example.com', extra: true },
        bodyMetadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps validation failures through the global error envelope', async () => {
    const filter = new ResponseExceptionFilter({
      get: (key: keyof AppConfig) => {
        if (key !== 'NODE_ENV') {
          throw new Error(`unexpected config key ${key}`);
        }

        return 'development';
      },
    } as unknown as ConfigService<AppConfig, true>);
    const { host, status, json } = buildHost();

    try {
      await pipe.transform(
        { name: 'Ada', email: 'not-an-email' },
        bodyMetadata,
      );
      throw new Error('expected ValidationPipe to reject');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(BadRequestException);
      filter.catch(error, host);
    }

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      success: false,
      message: VALIDATION_FAILED_MESSAGE,
      errors: ['email must be an email'],
      path: '/api/v1/sample',
      timestamp: expect.stringMatching(ISO_TIMESTAMP) as unknown,
    });
  });
});

function buildHost() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    getType: () => 'http' as const,
    switchToHttp: () => ({
      getRequest: () => ({ originalUrl: '/api/v1/sample' }),
      getResponse: () => ({ headersSent: false, status, json }),
    }),
  } as ArgumentsHost;

  return { host, status, json };
}
