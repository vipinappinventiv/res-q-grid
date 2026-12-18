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
  MANAGE_JOIN_REQUESTS: 'MANAGE_JOIN_REQUESTS',
  /** View inactive membership history and member contact fields. */
  LIST_MEMBER_HISTORY: 'LIST_MEMBER_HISTORY',
} as const;

export type OrganizationAction =
  (typeof ORGANIZATION_ACTIONS)[keyof typeof ORGANIZATION_ACTIONS];

const LOCATION_CREATE_ROLES: ReadonlySet<OrganizationMembershipRole> = new Set([
  'OWNER',
  'ADMIN',
  'MANAGER',
  'OPERATOR',
]);

const JOIN_REQUEST_MANAGE_ROLES: ReadonlySet<OrganizationMembershipRole> =
  new Set(['OWNER', 'ADMIN']);

const LIST_MEMBER_HISTORY_ROLES: ReadonlySet<OrganizationMembershipRole> =
  new Set(['OWNER', 'ADMIN']);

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
  CREATE_LOCATION: LOCATION_CREATE_ROLES,
  MANAGE_JOIN_REQUESTS: JOIN_REQUEST_MANAGE_ROLES,
  LIST_MEMBER_HISTORY: LIST_MEMBER_HISTORY_ROLES,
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
