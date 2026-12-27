import {
  ConflictException,
  ForbiddenException,
  Global,
  Module,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ORGANIZATION_NOT_FOUND_MESSAGE } from '../../../constants/messages.constants';
import {
  DatabaseService,
  type DatabaseExecutor,
  type DatabaseTransaction,
} from '../../../database/database.service';
import {
  MembershipRepository,
  type ActiveMembershipRecord,
} from '../../../database/repositories/membership.repository';
import {
  OrganizationRepository,
  type OrganizationRecord,
} from '../../../database/repositories/organization.repository';
import { ORGANIZATION_ACTIONS } from '../organization-authorization';
import { OrganizationAccessModule } from './organization-access.module';
import {
  OrganizationAccessService,
  type OrganizationMemberContext,
} from './organization-access.service';
import { OrganizationContextGuard } from './organization-context.guard';

const USER_ID = '4c000000-0000-4000-8000-000000000001';
const ORGANIZATION_ID = '4c000000-0000-4000-8000-000000000002';

const organization: OrganizationRecord = {
  id: ORGANIZATION_ID,
  name: 'ABC Restaurant',
  type: 'RESTAURANT',
  capability: 'DONATE',
  status: 'ACTIVE',
  approvedAt: null,
};

const membership: ActiveMembershipRecord = {
  id: '4c000000-0000-4000-8000-000000000003',
  userId: USER_ID,
  organizationId: ORGANIZATION_ID,
  role: 'ADMIN',
};

const executor = { select: jest.fn() } as unknown as DatabaseExecutor;
const tx = { select: jest.fn() } as unknown as DatabaseTransaction;

describe('OrganizationAccessService', () => {
  let organizations: { findById: jest.Mock; lockById: jest.Mock };
  let memberships: { findActive: jest.Mock; lockActive: jest.Mock };
  let service: OrganizationAccessService;

  beforeEach(() => {
    organizations = {
      findById: jest.fn().mockResolvedValue(organization),
      lockById: jest.fn().mockResolvedValue(organization),
    };
    memberships = {
      findActive: jest.fn().mockResolvedValue(membership),
      lockActive: jest.fn().mockResolvedValue(membership),
    };
    service = new OrganizationAccessService(organizations, memberships);
  });

  describe('requireActiveMember', () => {
    it('returns the organization and membership read on the given executor', async () => {
      await expect(
        service.requireActiveMember(executor, USER_ID, ORGANIZATION_ID),
      ).resolves.toEqual({ organization, membership });

      expect(organizations.findById).toHaveBeenCalledWith(
        executor,
        ORGANIZATION_ID,
      );
      expect(memberships.findActive).toHaveBeenCalledWith(
        executor,
        USER_ID,
        ORGANIZATION_ID,
      );
      expect(organizations.lockById).not.toHaveBeenCalled();
      expect(memberships.lockActive).not.toHaveBeenCalled();
    });

    it('returns 404 when the organization does not exist', async () => {
      organizations.findById.mockResolvedValue(undefined);

      await expect(
        service.requireActiveMember(executor, USER_ID, ORGANIZATION_ID),
      ).rejects.toThrow(new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE));
      expect(memberships.findActive).not.toHaveBeenCalled();
    });

    it('returns the same 404 when the caller is not an active member', async () => {
      memberships.findActive.mockResolvedValue(undefined);

      await expect(
        service.requireActiveMember(executor, USER_ID, ORGANIZATION_ID),
      ).rejects.toThrow(new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE));
    });
  });

  describe('lockActiveMember', () => {
    it('locks the organization first and reads the membership without locking it by default', async () => {
      await expect(
        service.lockActiveMember(tx, USER_ID, ORGANIZATION_ID),
      ).resolves.toEqual({ organization, membership });

      expect(organizations.lockById).toHaveBeenCalledWith(tx, ORGANIZATION_ID);
      expect(memberships.findActive).toHaveBeenCalledWith(
        tx,
        USER_ID,
        ORGANIZATION_ID,
      );
      expect(memberships.lockActive).not.toHaveBeenCalled();
      expect(organizations.lockById.mock.invocationCallOrder[0]).toBeLessThan(
        memberships.findActive.mock.invocationCallOrder[0],
      );
    });

    it('also locks the membership, after the organization, when asked', async () => {
      await service.lockActiveMember(tx, USER_ID, ORGANIZATION_ID, {
        lockMembership: true,
      });

      expect(memberships.lockActive).toHaveBeenCalledWith(
        tx,
        USER_ID,
        ORGANIZATION_ID,
      );
      expect(memberships.findActive).not.toHaveBeenCalled();
      expect(organizations.lockById.mock.invocationCallOrder[0]).toBeLessThan(
        memberships.lockActive.mock.invocationCallOrder[0],
      );
    });

    it('returns 404 without touching memberships when the organization does not exist', async () => {
      organizations.lockById.mockResolvedValue(undefined);

      await expect(
        service.lockActiveMember(tx, USER_ID, ORGANIZATION_ID, {
          lockMembership: true,
        }),
      ).rejects.toThrow(new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE));
      expect(memberships.lockActive).not.toHaveBeenCalled();
      expect(memberships.findActive).not.toHaveBeenCalled();
    });

    it('returns 404 when the caller is not an active member', async () => {
      memberships.lockActive.mockResolvedValue(undefined);

      await expect(
        service.lockActiveMember(tx, USER_ID, ORGANIZATION_ID, {
          lockMembership: true,
        }),
      ).rejects.toThrow(new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE));
    });
  });

  describe('rule checks', () => {
    const context = (
      overrides: {
        organization?: Partial<OrganizationRecord>;
        membership?: Partial<ActiveMembershipRecord>;
      } = {},
    ): OrganizationMemberContext => ({
      organization: { ...organization, ...overrides.organization },
      membership: { ...membership, ...overrides.membership },
    });

    it('requireAction allows a role permitted for the action', () => {
      expect(() =>
        service.requireAction(
          context({ membership: { role: 'OPERATOR' } }),
          ORGANIZATION_ACTIONS.CREATE_LOCATION,
          'forbidden',
        ),
      ).not.toThrow();
    });

    it('requireAction rejects other roles with 403 and the caller message', () => {
      expect(() =>
        service.requireAction(
          context({ membership: { role: 'MEMBER' } }),
          ORGANIZATION_ACTIONS.CREATE_LOCATION,
          'Cannot manage locations.',
        ),
      ).toThrow(new ForbiddenException('Cannot manage locations.'));
    });

    it.each(['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR'] as const)(
      'requireAction allows %s to publish a donation',
      (role) => {
        expect(() =>
          service.requireAction(
            context({ membership: { role } }),
            ORGANIZATION_ACTIONS.PUBLISH_DONATION,
            'Cannot publish donations.',
          ),
        ).not.toThrow();
      },
    );

    it('requireAction rejects MEMBER publishing a donation with 403', () => {
      expect(() =>
        service.requireAction(
          context({ membership: { role: 'MEMBER' } }),
          ORGANIZATION_ACTIONS.PUBLISH_DONATION,
          'Cannot publish donations.',
        ),
      ).toThrow(new ForbiddenException('Cannot publish donations.'));
    });

    it('requireStatus allows a listed status', () => {
      expect(() =>
        service.requireStatus(
          context({ organization: { status: 'PENDING_VERIFICATION' } }),
          ['ACTIVE', 'PENDING_VERIFICATION'],
          'conflict',
        ),
      ).not.toThrow();
    });

    it('requireStatus rejects other statuses with 409 and the caller message', () => {
      expect(() =>
        service.requireStatus(
          context({ organization: { status: 'SUSPENDED' } }),
          ['ACTIVE'],
          'Organization is not active.',
        ),
      ).toThrow(new ConflictException('Organization is not active.'));
    });

    it('requireCapability allows the matching capability', () => {
      expect(() =>
        service.requireCapability(context(), 'DONATE', 'forbidden'),
      ).not.toThrow();
    });

    it('requireStatus and requireCapability check an organization the caller is not a member of', () => {
      const receiver: OrganizationRecord = {
        ...organization,
        type: 'NGO',
        capability: 'RECEIVE',
        status: 'SUSPENDED',
      };

      expect(() =>
        service.requireCapability(
          { organization: receiver },
          'RECEIVE',
          'forbidden',
        ),
      ).not.toThrow();
      expect(() =>
        service.requireStatus(
          { organization: receiver },
          ['ACTIVE'],
          'Receiver is not active.',
        ),
      ).toThrow(new ConflictException('Receiver is not active.'));
    });

    it('requireCapability rejects another capability with 403 and the caller message', () => {
      expect(() =>
        service.requireCapability(
          context({ organization: { capability: 'RECEIVE' } }),
          'DONATE',
          'Only donor organizations can donate.',
        ),
      ).toThrow(new ForbiddenException('Only donor organizations can donate.'));
    });
  });
});

describe('OrganizationAccessModule', () => {
  @Global()
  @Module({
    providers: [
      OrganizationRepository,
      MembershipRepository,
      { provide: DatabaseService, useValue: {} },
    ],
    exports: [OrganizationRepository, MembershipRepository, DatabaseService],
  })
  class RepositoriesModule {}

  it('resolves OrganizationAccessService and OrganizationContextGuard from the global providers', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RepositoriesModule, OrganizationAccessModule],
    }).compile();

    expect(moduleRef.get(OrganizationAccessService)).toBeInstanceOf(
      OrganizationAccessService,
    );
    expect(moduleRef.get(OrganizationContextGuard)).toBeInstanceOf(
      OrganizationContextGuard,
    );
    await moduleRef.close();
  });
});
