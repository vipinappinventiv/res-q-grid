import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../../../bootstrap/configure-app';
import { CheckAvailabilityDto } from './check-availability.dto';

describe('CheckAvailabilityDto', () => {
  const pipe = createValidationPipe();
  const metadata: ArgumentMetadata = {
    type: 'query',
    metatype: CheckAvailabilityDto,
    data: '',
  };

  it('accepts a trimmed lowercase email', async () => {
    const value = (await pipe.transform(
      { email: '  Ada@Example.COM ' },
      metadata,
    )) as CheckAvailabilityDto;

    expect(value.email).toBe('ada@example.com');
    expect(value.phone).toBeUndefined();
  });

  it('accepts and normalizes an E.164 phone', async () => {
    const value = (await pipe.transform(
      { phone: '00 1 (415) 555-2671' },
      metadata,
    )) as CheckAvailabilityDto;

    expect(value.phone).toBe('+14155552671');
    expect(value.email).toBeUndefined();
  });

  it('rejects an invalid email', async () => {
    await expect(
      pipe.transform({ email: 'not-an-email' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an invalid phone', async () => {
    await expect(
      pipe.transform({ phone: '9876543210' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects when both email and phone are provided', async () => {
    await expect(
      pipe.transform(
        { email: 'ada@example.com', phone: '+14155552671' },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects when neither email nor phone is provided', async () => {
    await expect(pipe.transform({}, metadata)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('treats blank email as absent and still requires one identifier', async () => {
    await expect(
      pipe.transform({ email: '   ' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
