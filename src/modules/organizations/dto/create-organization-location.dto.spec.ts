import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateOrganizationLocationDto } from './create-organization-location.dto';

describe('CreateOrganizationLocationDto', () => {
  const valid = {
    name: 'Main Kitchen',
    addressLine1: '12 MG Road',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560001',
    country: 'IN',
    latitude: 12.9716,
    longitude: 77.5946,
  };

  async function validateDto(input: Record<string, unknown>) {
    const dto = plainToInstance(CreateOrganizationLocationDto, input);
    return {
      dto,
      errors: await validate(dto),
    };
  }

  it('accepts a valid location payload and trims strings', async () => {
    const { dto, errors } = await validateDto({
      ...valid,
      name: '  Main Kitchen  ',
      addressLine2: '  Near Mall  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Main Kitchen');
    expect(dto.addressLine2).toBe('Near Mall');
  });

  it('rejects empty required address fields', async () => {
    const { errors } = await validateDto({
      ...valid,
      addressLine1: '   ',
      city: '',
    });

    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects invalid latitude', async () => {
    const { errors } = await validateDto({
      ...valid,
      latitude: 91,
    });

    expect(errors.some((error) => error.property === 'latitude')).toBe(true);
  });

  it('rejects invalid longitude', async () => {
    const { errors } = await validateDto({
      ...valid,
      longitude: -181,
    });

    expect(errors.some((error) => error.property === 'longitude')).toBe(true);
  });
});
