import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH } from '../../../constants/organization-join-request.constants';
import { SubmitJoinRequestDto } from './submit-join-request.dto';

describe('SubmitJoinRequestDto', () => {
  async function validateDto(input: Record<string, unknown>) {
    const dto = plainToInstance(SubmitJoinRequestDto, input);
    return {
      dto,
      errors: await validate(dto),
    };
  }

  it('accepts an omitted message', async () => {
    const { dto, errors } = await validateDto({});

    expect(errors).toHaveLength(0);
    expect(dto.message).toBeUndefined();
  });

  it('trims message and converts blank strings to null', async () => {
    const trimmed = await validateDto({
      message: '  I would like to contribute.  ',
    });
    const blank = await validateDto({ message: '   ' });

    expect(trimmed.errors).toHaveLength(0);
    expect(trimmed.dto.message).toBe('I would like to contribute.');
    expect(blank.errors).toHaveLength(0);
    expect(blank.dto.message).toBeNull();
  });

  it('rejects messages longer than 500 characters', async () => {
    const { errors } = await validateDto({
      message: 'x'.repeat(ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH + 1),
    });

    expect(errors.some((error) => error.property === 'message')).toBe(true);
  });
});
