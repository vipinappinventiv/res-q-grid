import {
  ORGANIZATION_ACTIONS,
  ORGANIZATION_MEMBERSHIP_ROLES,
  JOIN_REQUEST_ASSIGNABLE_ROLES,
  canAssignMembershipRole,
  canPerformOrganizationAction,
  canRemoveMembershipRole,
  isOrganizationMembershipRole,
} from './organization-authorization';

describe('organization-authorization', () => {
  describe.each([
    ORGANIZATION_ACTIONS.CREATE_LOCATION,
    ORGANIZATION_ACTIONS.UPDATE_LOCATION,
    ORGANIZATION_ACTIONS.DELETE_LOCATION,
  ] as const)('canPerformOrganizationAction %s', (action) => {
    it.each(['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR'] as const)(
      'allows %s',
      (role) => {
        expect(canPerformOrganizationAction(role, action)).toBe(true);
      },
    );

    it('denies MEMBER', () => {
      expect(canPerformOrganizationAction('MEMBER', action)).toBe(false);
    });

    it('denies unknown roles', () => {
      expect(canPerformOrganizationAction('SUPER_ADMIN', action)).toBe(false);
    });
  });

  describe('canPerformOrganizationAction MANAGE_JOIN_REQUESTS', () => {
    it.each(['OWNER', 'ADMIN'] as const)('allows %s', (role) => {
      expect(
        canPerformOrganizationAction(
          role,
          ORGANIZATION_ACTIONS.MANAGE_JOIN_REQUESTS,
        ),
      ).toBe(true);
    });

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)('denies %s', (role) => {
      expect(
        canPerformOrganizationAction(
          role,
          ORGANIZATION_ACTIONS.MANAGE_JOIN_REQUESTS,
        ),
      ).toBe(false);
    });
  });

  describe('canPerformOrganizationAction LIST_MEMBER_HISTORY', () => {
    it.each(['OWNER', 'ADMIN'] as const)('allows %s', (role) => {
      expect(
        canPerformOrganizationAction(
          role,
          ORGANIZATION_ACTIONS.LIST_MEMBER_HISTORY,
        ),
      ).toBe(true);
    });

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)('denies %s', (role) => {
      expect(
        canPerformOrganizationAction(
          role,
          ORGANIZATION_ACTIONS.LIST_MEMBER_HISTORY,
        ),
      ).toBe(false);
    });
  });

  describe('canPerformOrganizationAction CHANGE_MEMBER_ROLE and REMOVE_MEMBER', () => {
    it.each(['OWNER', 'ADMIN'] as const)('allows %s', (role) => {
      expect(
        canPerformOrganizationAction(
          role,
          ORGANIZATION_ACTIONS.CHANGE_MEMBER_ROLE,
        ),
      ).toBe(true);
      expect(
        canPerformOrganizationAction(role, ORGANIZATION_ACTIONS.REMOVE_MEMBER),
      ).toBe(true);
    });

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)('denies %s', (role) => {
      expect(
        canPerformOrganizationAction(
          role,
          ORGANIZATION_ACTIONS.CHANGE_MEMBER_ROLE,
        ),
      ).toBe(false);
      expect(
        canPerformOrganizationAction(role, ORGANIZATION_ACTIONS.REMOVE_MEMBER),
      ).toBe(false);
    });
  });

  describe('canPerformOrganizationAction PUBLISH_DONATION', () => {
    it.each(['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR'] as const)(
      'allows %s',
      (role) => {
        expect(
          canPerformOrganizationAction(
            role,
            ORGANIZATION_ACTIONS.PUBLISH_DONATION,
          ),
        ).toBe(true);
      },
    );

    it('denies MEMBER', () => {
      expect(
        canPerformOrganizationAction(
          'MEMBER',
          ORGANIZATION_ACTIONS.PUBLISH_DONATION,
        ),
      ).toBe(false);
    });

    it('denies unknown roles', () => {
      expect(
        canPerformOrganizationAction(
          'SUPER_ADMIN',
          ORGANIZATION_ACTIONS.PUBLISH_DONATION,
        ),
      ).toBe(false);
    });
  });

  describe('canRemoveMembershipRole', () => {
    it.each(['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'allows OWNER to remove %s',
      (targetRole) => {
        expect(canRemoveMembershipRole('OWNER', targetRole)).toBe(true);
      },
    );

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'allows ADMIN to remove %s',
      (targetRole) => {
        expect(canRemoveMembershipRole('ADMIN', targetRole)).toBe(true);
      },
    );

    it('denies ADMIN removing OWNER or ADMIN', () => {
      expect(canRemoveMembershipRole('ADMIN', 'OWNER')).toBe(false);
      expect(canRemoveMembershipRole('ADMIN', 'ADMIN')).toBe(false);
    });

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'denies %s from removing any role',
      (actorRole) => {
        expect(canRemoveMembershipRole(actorRole, 'MEMBER')).toBe(false);
      },
    );
  });

  describe('canAssignMembershipRole', () => {
    it.each([...JOIN_REQUEST_ASSIGNABLE_ROLES])(
      'allows OWNER to assign %s',
      (assignedRole) => {
        expect(canAssignMembershipRole('OWNER', assignedRole)).toBe(true);
      },
    );

    it('denies OWNER assigning OWNER', () => {
      expect(canAssignMembershipRole('OWNER', 'OWNER')).toBe(false);
    });

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'allows ADMIN to assign %s',
      (assignedRole) => {
        expect(canAssignMembershipRole('ADMIN', assignedRole)).toBe(true);
      },
    );

    it('denies ADMIN assigning ADMIN', () => {
      expect(canAssignMembershipRole('ADMIN', 'ADMIN')).toBe(false);
    });

    it('denies ADMIN assigning OWNER', () => {
      expect(canAssignMembershipRole('ADMIN', 'OWNER')).toBe(false);
    });

    it.each(['MANAGER', 'OPERATOR', 'MEMBER'] as const)(
      'denies %s from assigning any role',
      (approverRole) => {
        for (const assignedRole of JOIN_REQUEST_ASSIGNABLE_ROLES) {
          expect(canAssignMembershipRole(approverRole, assignedRole)).toBe(
            false,
          );
        }
      },
    );
  });

  describe('isOrganizationMembershipRole', () => {
    it.each([...ORGANIZATION_MEMBERSHIP_ROLES])('accepts %s', (role) => {
      expect(isOrganizationMembershipRole(role)).toBe(true);
    });

    it('rejects unknown values', () => {
      expect(isOrganizationMembershipRole('SUPER_ADMIN')).toBe(false);
    });
  });
});
