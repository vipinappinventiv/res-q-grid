import { validate } from 'class-validator';
import { UpdateOrganizationMemberRoleDto } from './update-organization-member-role.dto';

describe('UpdateOrganizationMemberRoleDto', () => {
  it.each(['ADMIN', 'MANAGER', 'OPERATOR', 'MEMBER'] as const)(
    'accepts %s',
    async (role) => {
      const dto = Object.assign(new UpdateOrganizationMemberRoleDto(), {
        role,
      });
      expect(await validate(dto)).toEqual([]);
    },
  );

  it('rejects OWNER', async () => {
    const dto = Object.assign(new UpdateOrganizationMemberRoleDto(), {
      role: 'OWNER',
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects unknown roles', async () => {
    const dto = Object.assign(new UpdateOrganizationMemberRoleDto(), {
      role: 'SUPER_ADMIN',
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
