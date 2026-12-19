import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  hasOrganizationLocationUpdate,
  UpdateOrganizationLocationDto,
} from './update-organization-location.dto';

describe('UpdateOrganizationLocationDto', () => {
  async function validateDto(input: Record<string, unknown>) {
    const dto = plainToInstance(UpdateOrganizationLocationDto, input);
    return {
      dto,
      errors: await validate(dto),
    };
  }

  it('accepts a partial payload and trims strings', async () => {
    const { dto, errors } = await validateDto({
      name: '  Warehouse  ',
      addressLine2: '  Near Mall  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Warehouse');
    expect(dto.addressLine2).toBe('Near Mall');
    expect(hasOrganizationLocationUpdate(dto)).toBe(true);
  });

  it('accepts a null addressLine2 to clear the optional line', async () => {
    const { dto, errors } = await validateDto({ addressLine2: null });

    expect(errors).toHaveLength(0);
    expect(dto.addressLine2).toBeNull();
    expect(hasOrganizationLocationUpdate(dto)).toBe(true);
  });

  it('accepts a latitude-only coordinate update', async () => {
    const { dto, errors } = await validateDto({ latitude: 13.1 });

    expect(errors).toHaveLength(0);
    expect(dto.latitude).toBe(13.1);
    expect(dto.longitude).toBeUndefined();
  });

  it('treats an empty object as having no editable fields', async () => {
    const { dto, errors } = await validateDto({});

    expect(errors).toHaveLength(0);
    expect(hasOrganizationLocationUpdate(dto)).toBe(false);
  });

  it('rejects empty required address fields', async () => {
    const { errors } = await validateDto({
      addressLine1: '   ',
      city: '',
    });

    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects invalid latitude', async () => {
    const { errors } = await validateDto({ latitude: 91 });

    expect(errors.some((error) => error.property === 'latitude')).toBe(true);
  });

  it('rejects invalid longitude', async () => {
    const { errors } = await validateDto({ longitude: -181 });

    expect(errors.some((error) => error.property === 'longitude')).toBe(true);
  });
});
