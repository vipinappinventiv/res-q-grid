import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateOrganizationDto } from './create-organization.dto';

describe('CreateOrganizationDto', () => {
  async function validateDto(input: Record<string, unknown>) {
    const dto = plainToInstance(CreateOrganizationDto, input);
    return {
      dto,
      errors: await validate(dto),
    };
  }

  it('accepts a trimmed name and supported type', async () => {
    const { dto, errors } = await validateDto({
      name: '  My Restaurant  ',
      type: 'RESTAURANT',
    });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('My Restaurant');
    expect(dto.type).toBe('RESTAURANT');
  });

  it('rejects an empty or whitespace-only name', async () => {
    const empty = await validateDto({ name: '', type: 'HOUSEHOLD' });
    const whitespace = await validateDto({ name: '   ', type: 'HOUSEHOLD' });

    expect(empty.errors.length).toBeGreaterThan(0);
    expect(whitespace.errors.length).toBeGreaterThan(0);
  });

  it('rejects an unsupported organization type', async () => {
    const { errors } = await validateDto({
      name: 'Volunteer Group',
      type: 'VOLUNTEER',
    });

    expect(errors.some((error) => error.property === 'type')).toBe(true);
  });
});
