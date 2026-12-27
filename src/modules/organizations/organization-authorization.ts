/**
 * Shared organization membership role permissions.
 * Platform Super Admin authorization stays outside this module.
 */

export const ORGANIZATION_MEMBERSHIP_ROLES = [
  'OWNER',
  'ADMIN',
  'MANAGER',
  'OPERATOR',
  'MEMBER',
] as const;

export type OrganizationMembershipRole =
  (typeof ORGANIZATION_MEMBERSHIP_ROLES)[number];

/** Roles that may be assigned when approving a join request (never OWNER). */
export const JOIN_REQUEST_ASSIGNABLE_ROLES = [
  'ADMIN',
  'MANAGER',
  'OPERATOR',
  'MEMBER',
] as const;

export type JoinRequestAssignableRole =
  (typeof JOIN_REQUEST_ASSIGNABLE_ROLES)[number];

export const ORGANIZATION_ACTIONS = {
  CREATE_LOCATION: 'CREATE_LOCATION',
  UPDATE_LOCATION: 'UPDATE_LOCATION',
  DELETE_LOCATION: 'DELETE_LOCATION',
  MANAGE_JOIN_REQUESTS: 'MANAGE_JOIN_REQUESTS',
  /** View inactive membership history and member contact fields. */
  LIST_MEMBER_HISTORY: 'LIST_MEMBER_HISTORY',
  CHANGE_MEMBER_ROLE: 'CHANGE_MEMBER_ROLE',
  REMOVE_MEMBER: 'REMOVE_MEMBER',
  PUBLISH_DONATION: 'PUBLISH_DONATION',
} as const;

export type OrganizationAction =
  (typeof ORGANIZATION_ACTIONS)[keyof typeof ORGANIZATION_ACTIONS];

const LOCATION_MANAGE_ROLES: ReadonlySet<OrganizationMembershipRole> = new Set([
  'OWNER',
  'ADMIN',
  'MANAGER',
  'OPERATOR',
]);

const JOIN_REQUEST_MANAGE_ROLES: ReadonlySet<OrganizationMembershipRole> =
  new Set(['OWNER', 'ADMIN']);

const LIST_MEMBER_HISTORY_ROLES: ReadonlySet<OrganizationMembershipRole> =
  new Set(['OWNER', 'ADMIN']);

const MEMBER_MANAGE_ROLES: ReadonlySet<OrganizationMembershipRole> = new Set([
  'OWNER',
  'ADMIN',
]);

const DONATION_PUBLISH_ROLES: ReadonlySet<OrganizationMembershipRole> = new Set(
  ['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR'],
);

/** Roles an ADMIN may remove. OWNER cannot be removed by ADMIN. */
const ADMIN_REMOVABLE_ROLES: ReadonlySet<OrganizationMembershipRole> = new Set([
  'MANAGER',
  'OPERATOR',
  'MEMBER',
]);

/** Roles an OWNER may remove, including another OWNER (last-OWNER is separate). */
const OWNER_REMOVABLE_ROLES: ReadonlySet<OrganizationMembershipRole> = new Set([
  'OWNER',
  'ADMIN',
  'MANAGER',
  'OPERATOR',
  'MEMBER',
]);

const OWNER_ASSIGNABLE_ROLES: ReadonlySet<JoinRequestAssignableRole> = new Set([
  'ADMIN',
  'MANAGER',
  'OPERATOR',
  'MEMBER',
]);

const ADMIN_ASSIGNABLE_ROLES: ReadonlySet<JoinRequestAssignableRole> = new Set([
  'MANAGER',
  'OPERATOR',
  'MEMBER',
]);

const ACTION_ALLOWED_ROLES: Record<
  OrganizationAction,
  ReadonlySet<OrganizationMembershipRole>
> = {
  CREATE_LOCATION: LOCATION_MANAGE_ROLES,
  UPDATE_LOCATION: LOCATION_MANAGE_ROLES,
  DELETE_LOCATION: LOCATION_MANAGE_ROLES,
  MANAGE_JOIN_REQUESTS: JOIN_REQUEST_MANAGE_ROLES,
  LIST_MEMBER_HISTORY: LIST_MEMBER_HISTORY_ROLES,
  CHANGE_MEMBER_ROLE: MEMBER_MANAGE_ROLES,
  REMOVE_MEMBER: MEMBER_MANAGE_ROLES,
  PUBLISH_DONATION: DONATION_PUBLISH_ROLES,
};

export function isOrganizationMembershipRole(
  role: string,
): role is OrganizationMembershipRole {
  return (ORGANIZATION_MEMBERSHIP_ROLES as readonly string[]).includes(role);
}

/**
 * Returns true when the membership role may perform the organization action.
 * Unknown roles are denied.
 */
export function canPerformOrganizationAction(
  role: string,
  action: OrganizationAction,
): boolean {
  if (!isOrganizationMembershipRole(role)) {
    return false;
  }
  return ACTION_ALLOWED_ROLES[action].has(role);
}

/**
 * Whether an OWNER or ADMIN may assign `assignedRole` when approving a join
 * request. OWNER cannot be assigned. ADMIN cannot assign ADMIN.
 */
export function canAssignMembershipRole(
  approverRole: string,
  assignedRole: string,
): boolean {
  if (
    !(JOIN_REQUEST_ASSIGNABLE_ROLES as readonly string[]).includes(assignedRole)
  ) {
    return false;
  }

  const target = assignedRole as JoinRequestAssignableRole;

  if (approverRole === 'OWNER') {
    return OWNER_ASSIGNABLE_ROLES.has(target);
  }
  if (approverRole === 'ADMIN') {
    return ADMIN_ASSIGNABLE_ROLES.has(target);
  }
  return false;
}

/**
 * Whether `actorRole` may remove a member whose current role is `targetRole`.
 * Last-OWNER protection is enforced separately inside the mutation transaction.
 */
export function canRemoveMembershipRole(
  actorRole: string,
  targetRole: string,
): boolean {
  if (
    !isOrganizationMembershipRole(actorRole) ||
    !isOrganizationMembershipRole(targetRole)
  ) {
    return false;
  }
  if (actorRole === 'OWNER') {
    return OWNER_REMOVABLE_ROLES.has(targetRole);
  }
  if (actorRole === 'ADMIN') {
    return ADMIN_REMOVABLE_ROLES.has(targetRole);
  }
  return false;
}
