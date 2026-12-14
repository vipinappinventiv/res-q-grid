import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../bootstrap/configure-app';
import { RegisterDto } from '../modules/auth/dto/register.dto';

describe('public registration Super Admin protection', () => {
  const pipe = createValidationPipe();
  const metadata: ArgumentMetadata = {
    type: 'body',
    metatype: RegisterDto,
    data: '',
  };

  const validBody = {
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    password: 'CorrectHorseBattery!',
  };

  it('rejects platformRole on the registration DTO', async () => {
    await expect(
      pipe.transform(
        {
          ...validBody,
          platformRole: 'SUPER_ADMIN',
        },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects status and other privileged fields on registration', async () => {
    await expect(
      pipe.transform(
        {
          ...validBody,
          status: 'ACTIVE',
          otpVerifiedAt: new Date().toISOString(),
        },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a normal registration payload without privileged fields', async () => {
    const value = (await pipe.transform(validBody, metadata)) as RegisterDto;
    expect(value).toBeInstanceOf(RegisterDto);
    expect(value).not.toHaveProperty('platformRole');
    expect(value).not.toHaveProperty('status');
  });
});
