import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH } from '../../../constants/organization-join-request.constants';
import { DecideJoinRequestDto } from './decide-join-request.dto';

describe('DecideJoinRequestDto', () => {
  async function validateDto(input: Record<string, unknown>) {
    const dto = plainToInstance(DecideJoinRequestDto, input);
    return {
      dto,
      errors: await validate(dto),
    };
  }

  it('rejects APPROVE without assignedRole', async () => {
    const { errors } = await validateDto({ decision: 'APPROVE' });

    expect(errors.some((error) => error.property === 'assignedRole')).toBe(
      true,
    );
  });

  it('rejects APPROVE with an invalid assignedRole', async () => {
    const owner = await validateDto({
      decision: 'APPROVE',
      assignedRole: 'OWNER',
    });
    const unknown = await validateDto({
      decision: 'APPROVE',
      assignedRole: 'SUPERUSER',
    });

    expect(
      owner.errors.some((error) => error.property === 'assignedRole'),
    ).toBe(true);
    expect(
      unknown.errors.some((error) => error.property === 'assignedRole'),
    ).toBe(true);
  });

  it('rejects REJECT when assignedRole is present', async () => {
    const { errors } = await validateDto({
      decision: 'REJECT',
      assignedRole: 'MEMBER',
    });

    expect(errors.some((error) => error.property === 'assignedRole')).toBe(
      true,
    );
  });

  it('accepts REJECT without assignedRole', async () => {
    const { dto, errors } = await validateDto({
      decision: 'REJECT',
      reviewNote: 'Not right now',
    });

    expect(errors).toHaveLength(0);
    expect(dto.decision).toBe('REJECT');
    expect(dto.assignedRole).toBeUndefined();
  });

  it('accepts a valid APPROVE body', async () => {
    const { dto, errors } = await validateDto({
      decision: 'APPROVE',
      assignedRole: 'MANAGER',
      reviewNote: '  Welcome  ',
    });

    expect(errors).toHaveLength(0);
    expect(dto.assignedRole).toBe('MANAGER');
    expect(dto.reviewNote).toBe('Welcome');
  });

  it('rejects reviewNote longer than 500 characters', async () => {
    const { errors } = await validateDto({
      decision: 'REJECT',
      reviewNote: 'x'.repeat(ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH + 1),
    });

    expect(errors.some((error) => error.property === 'reviewNote')).toBe(true);
  });
});
