import { ListAdminAuditLogsQueryDto } from './dto/list-admin-audit-logs-query.dto';
import { AdminAuditLogsController } from './admin-audit-logs.controller';
import type { AdminAuditLogsService } from './audit-logs/admin-audit-logs.service';

describe('AdminAuditLogsController', () => {
  let adminAuditLogs: {
    listAuditLogs: jest.Mock;
  };
  let controller: AdminAuditLogsController;

  beforeEach(() => {
    adminAuditLogs = {
      listAuditLogs: jest.fn().mockResolvedValue({
        items: [],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      }),
    };
    controller = new AdminAuditLogsController(
      adminAuditLogs as unknown as AdminAuditLogsService,
    );
  });

  it('lists audit logs with query filters', async () => {
    const query = Object.assign(new ListAdminAuditLogsQueryDto(), {
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      limit: 10,
      cursor: 'cursor-1',
    });

    await controller.listAuditLogs(query);

    expect(adminAuditLogs.listAuditLogs).toHaveBeenCalledWith(query);
  });
});
