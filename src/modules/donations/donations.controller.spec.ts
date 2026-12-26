import { DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE } from '../../constants/messages.constants';
import { groupCatalogOptions } from './catalog/donation-catalog.service';
import type {
  DonationCatalogOptionsResult,
  DonationCatalogService,
} from './catalog/donation-catalog.service';
import { DonationsController } from './donations.controller';

/** `DECORATORS.API_RESPONSE` in @nestjs/swagger, which does not export it. */
const API_RESPONSE_METADATA = 'swagger/apiResponse';

describe('DonationsController', () => {
  it('returns the catalog options from the service', async () => {
    const catalog = groupCatalogOptions([]);
    const listActiveOptions = jest.fn().mockResolvedValue(catalog);
    const controller = new DonationsController({
      listActiveOptions,
    } as unknown as DonationCatalogService);

    await expect(controller.listCatalogOptions()).resolves.toBe(catalog);
    expect(listActiveOptions).toHaveBeenCalledTimes(1);
  });

  describe('Swagger example', () => {
    const okExample = () => {
      const handler: unknown = Object.getOwnPropertyDescriptor(
        DonationsController.prototype,
        'listCatalogOptions',
      )?.value;
      const responses = Reflect.getMetadata(
        API_RESPONSE_METADATA,
        handler!,
      ) as Record<
        string,
        {
          schema: {
            example: {
              success: boolean;
              message: string;
              data: DonationCatalogOptionsResult;
            };
          };
        }
      >;
      return responses['200'].schema.example;
    };

    it('keeps the success envelope', () => {
      expect(okExample()).toMatchObject({
        success: true,
        message: DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
      });
    });

    it('shows sizes linked to their item type by parentOptionId', () => {
      const { fields } = okExample().data.categories.CLOTHING;
      const sizesOf = (itemValue: string) => {
        const item = fields.itemType.find(
          (option) => option.value === itemValue,
        );
        return fields.size
          .filter((option) => option.parentOptionId === item?.id)
          .map(({ value, label }) => ({ value, label }));
      };

      expect(sizesOf('SHIRT')).toEqual(
        ['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((label) => ({
          value: `SHIRT_${label}`,
          label,
        })),
      );
      expect(sizesOf('JEANS')).toEqual(
        ['28', '30', '32', '34', '36', '38', '40', '42'].map((label) => ({
          value: `JEANS_${label}`,
          label,
        })),
      );
      expect(fields.size).toHaveLength(14);
      expect(
        fields.size.every(
          (option) =>
            option.quantityPrecision === null && option.requiresSize === null,
        ),
      ).toBe(true);
    });

    it('uses unique ids and keeps PUJA freshness empty', () => {
      const { categories } = okExample().data;
      const ids = Object.values(categories).flatMap((category) =>
        Object.values(category.fields).flatMap((options) =>
          options.map((option) => option.id),
        ),
      );

      expect(new Set(ids).size).toBe(ids.length);
      expect(categories.PUJA.fields.freshness).toEqual([]);
    });
  });
});
