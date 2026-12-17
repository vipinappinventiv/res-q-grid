import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../../../bootstrap/configure-app';
import {
  ORGANIZATION_SEARCH_MAX_PAGE_SIZE,
  ORGANIZATION_SEARCH_QUERY_MAX_LENGTH,
} from '../../../constants/organization-search.constants';
import {
  SEARCH_LAT_LNG_PAIR_MESSAGE,
  SEARCH_QUERY_OR_COORDINATES_MESSAGE,
} from '../../../constants/messages.constants';
import { SearchOrganizationsDto } from './search-organizations.dto';

describe('SearchOrganizationsDto', () => {
  const pipe = createValidationPipe();
  const metadata: ArgumentMetadata = {
    type: 'query',
    metatype: SearchOrganizationsDto,
    data: '',
  };

  it('accepts keyword-only search', async () => {
    const value = (await pipe.transform(
      { q: '  NGO Delhi  ' },
      metadata,
    )) as SearchOrganizationsDto;

    expect(value.q).toBe('NGO Delhi');
    expect(value.lat).toBeUndefined();
    expect(value.lng).toBeUndefined();
  });

  it('accepts coordinates-only search', async () => {
    const value = (await pipe.transform(
      { lat: '19.076', lng: '72.8777', limit: '10' },
      metadata,
    )) as SearchOrganizationsDto;

    expect(value.lat).toBe(19.076);
    expect(value.lng).toBe(72.8777);
    expect(value.limit).toBe(10);
  });

  it('rejects missing query and coordinates', async () => {
    await expect(pipe.transform({}, metadata)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    try {
      await pipe.transform({}, metadata);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      const body = (error as BadRequestException).getResponse() as {
        message: string | string[];
      };
      const messages = Array.isArray(body.message)
        ? body.message
        : [body.message];
      expect(messages).toEqual(
        expect.arrayContaining([SEARCH_QUERY_OR_COORDINATES_MESSAGE]),
      );
    }
  });

  it('rejects only lat without lng', async () => {
    await expect(
      pipe.transform({ q: 'NGO', lat: '19.0' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);

    try {
      await pipe.transform({ q: 'NGO', lat: '19.0' }, metadata);
    } catch (error) {
      const body = (error as BadRequestException).getResponse() as {
        message: string | string[];
      };
      const messages = Array.isArray(body.message)
        ? body.message
        : [body.message];
      expect(messages).toEqual(
        expect.arrayContaining([SEARCH_LAT_LNG_PAIR_MESSAGE]),
      );
    }
  });

  it('rejects out-of-range coordinates', async () => {
    await expect(
      pipe.transform({ lat: '91', lng: '0' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ lat: '0', lng: '181' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects non-finite coordinates', async () => {
    await expect(
      pipe.transform({ lat: 'NaN', lng: '0' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown query parameters', async () => {
    await expect(
      pipe.transform({ q: 'NGO', radius: '5000' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects oversized query and invalid limit', async () => {
    await expect(
      pipe.transform(
        { q: 'x'.repeat(ORGANIZATION_SEARCH_QUERY_MAX_LENGTH + 1) },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        { q: 'NGO', limit: String(ORGANIZATION_SEARCH_MAX_PAGE_SIZE + 1) },
        metadata,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('treats blank q as absent', async () => {
    await expect(
      pipe.transform({ q: '   ' }, metadata),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
