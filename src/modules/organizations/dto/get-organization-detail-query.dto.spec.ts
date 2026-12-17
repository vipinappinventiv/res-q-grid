import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../../../bootstrap/configure-app';
import { GetOrganizationDetailQueryDto } from './get-organization-detail-query.dto';

describe('GetOrganizationDetailQueryDto', () => {
  const pipe = createValidationPipe();
  const metadata: ArgumentMetadata = {
    type: 'query',
    metatype: GetOrganizationDetailQueryDto,
    data: '',
  };

  it('accepts an omitted locationId', async () => {
    const value = (await pipe.transform(
      {},
      metadata,
    )) as GetOrganizationDetailQueryDto;

    expect(value.locationId).toBeUndefined();
  });

  it('accepts a UUID locationId', async () => {
    const value = (await pipe.transform(
      { locationId: '0a222222-2222-4222-8222-222222222201' },
      metadata,
    )) as GetOrganizationDetailQueryDto;

    expect(value.locationId).toBe('0a222222-2222-4222-8222-222222222201');
  });

  it('rejects a non-UUID locationId', async () => {
    await expect(
      pipe.transform({ locationId: 'not-a-uuid' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown query parameters', async () => {
    await expect(
      pipe.transform({ locationId: undefined, includeInactive: 'true' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
