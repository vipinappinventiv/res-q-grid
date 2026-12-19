import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { GetOrganizationDetailQueryDto } from './dto/get-organization-detail-query.dto';
import { SearchOrganizationsDto } from './dto/search-organizations.dto';
import { OrganizationsController } from './organizations.controller';
import type { OrganizationMembersService } from './members/organization-members.service';
import type { OrganizationsService } from './organizations.service';
import type { OrganizationSearchService } from './search/organization-search.service';

describe('OrganizationsController', () => {
  const auth: AuthenticatedSessionContext = {
    userId: 'user-42',
    sessionId: 'session-1',
    user: {
      id: 'user-42',
      fullName: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+14155552671',
      platformRole: 'USER',
      status: 'ACTIVE',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    },
  };

  let organizations: {
    listTypes: jest.Mock;
    create: jest.Mock;
    getDetail: jest.Mock;
    listLocations: jest.Mock;
    getLocation: jest.Mock;
    updateLocation: jest.Mock;
    deleteLocation: jest.Mock;
  };
  let organizationSearch: { searchForApi: jest.Mock };
  let organizationMembers: { leave: jest.Mock };
  let controller: OrganizationsController;

  beforeEach(() => {
    organizations = {
      listTypes: jest.fn(),
      create: jest.fn(),
      getDetail: jest.fn().mockResolvedValue({
        organization: {
          id: 'org-1',
          name: 'ABC NGO',
          type: 'NGO',
          capability: 'RECEIVE',
          verificationBadge: 'VERIFIED',
        },
        selectedLocation: null,
        otherLocations: [],
        viewerAccess: 'PUBLIC',
      }),
      listLocations: jest.fn(),
      getLocation: jest.fn(),
      updateLocation: jest.fn(),
      deleteLocation: jest.fn(),
    };
    organizationSearch = {
      searchForApi: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
    };
    organizationMembers = {
      leave: jest.fn(),
    };
    controller = new OrganizationsController(
      organizations as unknown as OrganizationsService,
      organizationSearch as unknown as OrganizationSearchService,
      organizationMembers as unknown as OrganizationMembersService,
    );
  });

  describe('search', () => {
    it('passes authenticated viewer ID and query fields to the search service', async () => {
      const query = Object.assign(new SearchOrganizationsDto(), {
        q: 'NGO Delhi',
        lat: 19.076,
        lng: 72.8777,
        limit: 10,
        cursor: 'cursor-token',
      });

      await controller.search(auth, query);

      expect(organizationSearch.searchForApi).toHaveBeenCalledWith({
        q: 'NGO Delhi',
        latitude: 19.076,
        longitude: 72.8777,
        limit: 10,
        cursor: 'cursor-token',
        viewerUserId: 'user-42',
      });
    });

    it('forwards coordinates-only nearby search with the viewer ID', async () => {
      const query = Object.assign(new SearchOrganizationsDto(), {
        lat: 19.076,
        lng: 72.8777,
      });

      await controller.search(auth, query);

      expect(organizationSearch.searchForApi).toHaveBeenCalledWith({
        q: undefined,
        latitude: 19.076,
        longitude: 72.8777,
        limit: undefined,
        cursor: undefined,
        viewerUserId: 'user-42',
      });
    });
  });

  describe('getDetail', () => {
    it('passes auth, organizationId, and optional locationId to the service', async () => {
      const query = Object.assign(new GetOrganizationDetailQueryDto(), {
        locationId: '0a222222-2222-4222-8222-222222222201',
      });

      await controller.getDetail(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        query,
      );

      expect(organizations.getDetail).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
      );
    });

    it('forwards undefined locationId when omitted', async () => {
      await controller.getDetail(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        new GetOrganizationDetailQueryDto(),
      );

      expect(organizations.getDetail).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        undefined,
      );
    });
  });

  describe('leaveOrganization', () => {
    it('passes auth and organizationId to the members service', async () => {
      await controller.leaveOrganization(
        auth,
        '0a222222-2222-4222-8222-222222222222',
      );

      expect(organizationMembers.leave).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
      );
    });
  });

  describe('locations', () => {
    it('forwards list, detail, update, and delete to the organizations service', async () => {
      await controller.listLocations(
        auth,
        '0a222222-2222-4222-8222-222222222222',
      );
      await controller.getLocation(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
      );
      await controller.updateLocation(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
        { name: 'Warehouse' },
      );
      await controller.deleteLocation(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
      );

      expect(organizations.listLocations).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
      );
      expect(organizations.getLocation).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
      );
      expect(organizations.updateLocation).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
        { name: 'Warehouse' },
      );
      expect(organizations.deleteLocation).toHaveBeenCalledWith(
        auth,
        '0a222222-2222-4222-8222-222222222222',
        '0a222222-2222-4222-8222-222222222201',
      );
    });
  });
});
