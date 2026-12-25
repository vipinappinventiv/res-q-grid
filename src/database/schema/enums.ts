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
  'DONATION_PUBLISHED',
  'DONATION_UPDATED',
  'DONATION_CANCELLED',
  'DONATION_REPUBLISHED',
  'DONATION_REQUEST_ACCEPTED',
  'DONATION_REQUEST_REJECTED',
  'DONATION_VERIFIED',
]);

export const auditResourceTypeEnum = pgEnum('audit_resource_type', [
  'USER',
  'ORGANIZATION',
  'ORGANIZATION_JOIN_REQUEST',
  'MEMBERSHIP',
  'DONATION',
  'DONATION_REQUEST',
]);

export const donationCategoryEnum = pgEnum('donation_category', [
  'FOOD',
  'CLOTHING',
  'PUJA',
]);

export const donationHandoverMethodEnum = pgEnum('donation_handover_method', [
  'HOME_PICKUP',
  'COLLECTION_CENTER_DROPOFF',
]);

export const donationStatusEnum = pgEnum('donation_status', [
  'PUBLISHED',
  'IN_PROGRESS',
  'COMPLETED',
  'PARTIALLY_ACCEPTED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]);

export const donationAvailabilityStateEnum = pgEnum(
  'donation_availability_state',
  ['ACTIVE', 'AWAITING_REPUBLISH', 'EXPIRED'],
);

export const donationRequestStatusEnum = pgEnum('donation_request_status', [
  'PENDING',
  'COORDINATION_PENDING',
  'COORDINATED',
  'EXPIRED',
  'REJECTED',
  'CLOSED',
]);

export const donationDropoffStatusEnum = pgEnum('donation_dropoff_status', [
  'AWAITING_DROPOFF',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'CANCELLED',
]);

export const donationVerificationOutcomeEnum = pgEnum(
  'donation_verification_outcome',
  ['FULLY_ACCEPTED', 'PARTIALLY_ACCEPTED', 'REJECTED'],
);

export const donationUploadAssetStatusEnum = pgEnum(
  'donation_upload_asset_status',
  ['TEMPORARY', 'ATTACHED', 'DELETED'],
);

export const donationEventTypeEnum = pgEnum('donation_event_type', [
  'DONATION_PUBLISHED',
  'DONATION_UPDATED',
  'DONATION_CANCELLED',
  'DONATION_EXPIRED',
  'REQUEST_RECEIVED',
  'REQUEST_ACCEPTED',
  'REQUEST_REJECTED',
  'COORDINATION_CONFIRMED',
  'COORDINATION_EXPIRED',
  'OTHER_REQUESTS_CLOSED',
  'DONATION_VERIFIED',
  'DONATION_REPUBLISH_REQUESTED',
  'DONATION_REPUBLISHED',
]);
