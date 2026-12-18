import { pgEnum } from 'drizzle-orm/pg-core';

export const platformRoleEnum = pgEnum('platform_role', [
  'USER',
  'SUPER_ADMIN',
]);

export const userStatusEnum = pgEnum('user_status', ['ACTIVE', 'SUSPENDED']);

export const organizationTypeEnum = pgEnum('organization_type', [
  'HOUSEHOLD',
  'RESTAURANT',
  'HOTEL',
  'GROCERY_STORE',
  'FOOD_BUSINESS',
  'EVENT_ORGANIZER',
  'OTHER',
  'NGO',
  'SHELTER',
  'COMMUNITY_KITCHEN',
  'TRANSPORT_PROVIDER',
  'COLLECTION_CENTER',
]);

export const organizationCapabilityEnum = pgEnum('organization_capability', [
  'DONATE',
  'RECEIVE',
  'TRANSPORT',
]);

export const organizationStatusEnum = pgEnum('organization_status', [
  'PENDING_VERIFICATION',
  'ACTIVE',
  'REJECTED',
  'SUSPENDED',
]);

export const membershipRoleEnum = pgEnum('membership_role', [
  'OWNER',
  'ADMIN',
  'MANAGER',
  'OPERATOR',
  'MEMBER',
]);

export const membershipStatusEnum = pgEnum('membership_status', [
  'ACTIVE',
  'INACTIVE',
]);

export const locationStatusEnum = pgEnum('location_status', [
  'ACTIVE',
  'INACTIVE',
]);

export const organizationJoinRequestStatusEnum = pgEnum(
  'organization_join_request_status',
  ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'],
);

export const auditActionEnum = pgEnum('audit_action', [
  'USER_SUSPENDED',
  'USER_REACTIVATED',
  'ORGANIZATION_APPROVED',
  'ORGANIZATION_REJECTED',
  'ORGANIZATION_SUSPENDED',
  'ORGANIZATION_REACTIVATED',
  'JOIN_REQUEST_APPROVED',
  'JOIN_REQUEST_REJECTED',
  'MEMBERSHIP_ROLE_CHANGED',
  'MEMBERSHIP_REMOVED',
  'MEMBERSHIP_LEFT',
]);

export const auditResourceTypeEnum = pgEnum('audit_resource_type', [
  'USER',
  'ORGANIZATION',
  'ORGANIZATION_JOIN_REQUEST',
  'MEMBERSHIP',
]);
