import {
  ArgumentsHost,
  BadRequestException,
  type ArgumentMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsEmail, IsString, MinLength } from 'class-validator';
import type { AppConfig, NodeEnv } from '../config/env.validation';
import { ResponseExceptionFilter } from '../common/response/response-exception.filter';
import { createValidationPipe } from './configure-app';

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
    const filter = filterFor('development');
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
      success: false,
      message: 'email must be an email',
      errors: [],
    });
  });
});

function filterFor(nodeEnv: NodeEnv): ResponseExceptionFilter {
  const config = {
    get: (key: keyof AppConfig) => {
      if (key !== 'NODE_ENV') {
        throw new Error(`unexpected config key ${key}`);
      }

      return nodeEnv;
    },
  } as unknown as ConfigService<AppConfig, true>;

  return new ResponseExceptionFilter(config);
}

function buildHost() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    getType: () => 'http' as const,
    switchToHttp: () => ({
      getRequest: () => ({}),
      getResponse: () => ({ headersSent: false, status, json }),
    }),
  } as ArgumentsHost;

  return { host, status, json };
}
