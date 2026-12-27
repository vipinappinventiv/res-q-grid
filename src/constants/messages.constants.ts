export const DEFAULT_SUCCESS_MESSAGE = 'Operation completed successfully';

export const API_RUNNING_MESSAGE = 'API is running';

export const API_RUNNING_SUMMARY = 'Report that the API is running';

export const HEALTH_CHECK_MESSAGE = 'Health check completed';

export const HEALTH_CHECK_SUMMARY =
  'Report application, database, and Redis health';

export const SERVICE_UNAVAILABLE_MESSAGE = 'Service unavailable';

export const UNEXPECTED_ERROR_MESSAGE = 'Internal server error';

export const REQUEST_FAILED_MESSAGE = 'Request failed';

export const VALIDATION_FAILED_MESSAGE = 'Validation failed';

export const UNEXPECTED_FAILURE_LOG = 'Unexpected failure';

export const STARTUP_FAILURE_MESSAGE = 'Application failed to start';

export const DATABASE_POOL_CLOSING_MESSAGE = 'Closing the database pool';

export const DATABASE_PING_TIMEOUT_MESSAGE = 'Database ping timed out';

export const REDIS_CLOSING_MESSAGE = 'Closing the Redis connection';

export const REDIS_CLIENT_ERROR_MESSAGE = 'Redis client error';

export const REDIS_SHUTDOWN_FALLBACK_MESSAGE =
  'Redis quit timed out or failed; forcing disconnect';

export const REDIS_PING_TIMEOUT_MESSAGE = 'Redis ping timed out';

export const EMAIL_SEND_FAILED_MESSAGE = 'Failed to send email';

export const EMAIL_SEND_FAILED_LOG = 'Email delivery failed';

export const REGISTER_SUMMARY =
  'Register a new account and send a verification OTP';

export const REGISTER_SUCCESS_MESSAGE =
  'Registration pending. A verification code was sent to your email.';

export const REGISTER_CONFLICT_MESSAGE =
  'Unable to complete registration with the provided details.';

export const REGISTER_EMAIL_EXISTS_MESSAGE =
  'This email address is already registered.';

export const REGISTER_PHONE_EXISTS_MESSAGE =
  'This mobile number is already registered.';

export const REGISTER_ACCOUNT_EXISTS_MESSAGE =
  'This account is already registered.';

export const REGISTER_IDENTITY_CONFLICT_MESSAGE =
  'The email address and mobile number are associated with different accounts.';

export const REGISTER_EMAIL_DELIVERY_MESSAGE =
  'Unable to send the verification email. Please try again.';

export const CHECK_AVAILABILITY_SUMMARY =
  'Check whether an email or phone is available for registration';

export const CHECK_AVAILABILITY_SUCCESS_MESSAGE =
  'Availability check completed successfully.';

export const RESEND_OTP_SUMMARY =
  'Resend an OTP for registration or password reset';

export const RESEND_OTP_SUCCESS_MESSAGE =
  'If eligible, a verification code was sent to this email.';

export const OTP_RESEND_COOLDOWN_MESSAGE =
  'Please wait before requesting another verification code.';

export const RATE_LIMIT_EXCEEDED_MESSAGE =
  'Too many requests. Please try again later.';

export const RATE_LIMIT_UNAVAILABLE_MESSAGE =
  'Service temporarily unavailable. Please try again later.';

export const RATE_LIMIT_CHECK_FAILED_LOG = 'Rate limit check failed';

export const VERIFY_OTP_SUMMARY =
  'Verify the registration OTP and create an authenticated session';

export const VERIFY_OTP_SUCCESS_MESSAGE =
  'Email verified successfully. You are now signed in.';

export const VERIFY_OTP_INVALID_MESSAGE =
  'Invalid or expired verification code.';

export const FORGOT_PASSWORD_SUMMARY =
  'Request a password-reset OTP for an eligible account';

export const FORGOT_PASSWORD_SUCCESS_MESSAGE =
  'If an eligible account exists for this email, a password reset code was sent.';

export const VERIFY_PASSWORD_RESET_OTP_SUMMARY =
  'Verify the password-reset OTP and issue a short-lived reset token';

export const VERIFY_PASSWORD_RESET_OTP_SUCCESS_MESSAGE =
  'Password reset code verified successfully.';

export const VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE =
  'Invalid or expired password reset code.';

export const RESET_PASSWORD_SUMMARY =
  'Set a new password using a password-reset authorization token';

export const RESET_PASSWORD_SUCCESS_MESSAGE =
  'Password updated successfully. Please sign in.';

export const RESET_PASSWORD_INVALID_MESSAGE =
  'Invalid or expired password reset token.';

export const LOGIN_SUMMARY =
  'Sign in with email or phone and create an authenticated session';

export const LOGIN_SUCCESS_MESSAGE = 'Signed in successfully.';

export const LOGIN_INVALID_MESSAGE = 'Invalid email/phone or password.';

export const SESSION_UNAUTHORIZED_MESSAGE = 'Authentication required.';

export const SUPER_ADMIN_FORBIDDEN_MESSAGE = 'Super Admin access is required.';

export const LOGOUT_SUMMARY = 'Sign out and revoke the current session';

export const LOGOUT_SUCCESS_MESSAGE = 'Signed out successfully.';

export const PROFILE_SUMMARY =
  'Fetch the authenticated user profile and organization context';

export const PROFILE_SUCCESS_MESSAGE = 'Profile fetched successfully.';

export const USER_NOT_FOUND_MESSAGE = 'User not found.';

export const ORGANIZATION_TYPES_SUMMARY =
  'List participation groups and organization types for onboarding';

export const ORGANIZATION_TYPES_SUCCESS_MESSAGE =
  'Organization types fetched successfully.';

export const CREATE_ORGANIZATION_SUMMARY =
  'Create an organization and the creator OWNER membership';

export const CREATE_ORGANIZATION_SUCCESS_MESSAGE =
  'Organization created successfully.';

export const CREATE_ORGANIZATION_LOCATION_SUMMARY =
  'Add a physical location to an organization';

export const CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE =
  'Organization location created successfully.';

export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organization not found.';

export const ORGANIZATION_ID_HEADER_REQUIRED_MESSAGE =
  'X-Organization-Id header is required.';

export const ORGANIZATION_ID_HEADER_INVALID_MESSAGE =
  'X-Organization-Id header must be a valid UUID.';

export const ORGANIZATION_DETAIL_SUMMARY =
  'Get organization details and active locations for discovery or membership';

export const ORGANIZATION_DETAIL_SUCCESS_MESSAGE =
  'Organization details fetched successfully.';

export const ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE =
  'You do not have permission to manage this organization location.';

export const ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE =
  'Locations cannot be created for suspended or rejected organizations.';

export const ORGANIZATION_LOCATIONS_LIST_SUMMARY =
  'List active locations for an organization';

export const ORGANIZATION_LOCATIONS_FETCHED_MESSAGE =
  'Organization locations fetched successfully.';

export const ORGANIZATION_LOCATION_DETAIL_SUMMARY =
  'Get one active organization location';

export const ORGANIZATION_LOCATION_FETCHED_MESSAGE =
  'Organization location fetched successfully.';

export const ORGANIZATION_LOCATION_UPDATE_SUMMARY =
  'Update an active organization location';

export const ORGANIZATION_LOCATION_UPDATED_MESSAGE =
  'Organization location updated successfully.';

export const ORGANIZATION_LOCATION_DELETE_SUMMARY =
  'Soft-delete an active organization location';

export const ORGANIZATION_LOCATION_DELETED_MESSAGE =
  'Organization location deleted successfully.';

export const ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE =
  'Locations cannot be changed for suspended or rejected organizations.';

export const ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE =
  'The last active organization location cannot be deleted.';

export const ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE =
  'Provide at least one location field to update.';

export const SEARCH_CURSOR_INVALID_MESSAGE =
  'Invalid or expired search cursor.';

export const SEARCH_COORDINATES_REQUIRED_MESSAGE =
  'Coordinates are required for nearby organization search.';

export const SEARCH_ORGANIZATIONS_SUMMARY =
  'Search discoverable organizations by keyword, type, place, and nearby location';

export const SEARCH_ORGANIZATIONS_SUCCESS_MESSAGE =
  'Organizations search completed successfully.';

export const SEARCH_LAT_LNG_PAIR_MESSAGE =
  'Provide both lat and lng together, or omit both.';

export const SEARCH_QUERY_OR_COORDINATES_MESSAGE =
  'Provide a search query or coordinates.';

export const JOIN_REQUEST_SUBMITTED_MESSAGE =
  'Join request submitted successfully.';

export const JOIN_REQUEST_SUBMIT_SUMMARY =
  'Submit a request to join an organization';

export const JOIN_REQUESTS_FETCHED_MESSAGE =
  'Join requests fetched successfully.';

export const JOIN_REQUESTS_LIST_INCOMING_SUMMARY =
  'List join requests for an organization';

export const JOIN_REQUESTS_LIST_MINE_SUMMARY =
  'List the authenticated user join requests';

export const JOIN_REQUEST_APPROVED_MESSAGE =
  'Join request approved successfully.';

export const JOIN_REQUEST_REJECTED_MESSAGE =
  'Join request rejected successfully.';

export const JOIN_REQUEST_DECIDE_SUMMARY =
  'Approve or reject an organization join request';

export const JOIN_REQUEST_CANCELLED_MESSAGE =
  'Join request cancelled successfully.';

export const JOIN_REQUEST_CANCEL_SUMMARY =
  'Cancel your pending organization join request';

export const JOIN_REQUEST_NOT_FOUND_MESSAGE = 'Join request not found.';

export const JOIN_REQUEST_NOT_JOINABLE_MESSAGE =
  'This organization is not available to join.';

export const JOIN_REQUEST_ALREADY_MEMBER_MESSAGE =
  'You are already an active member of this organization.';

export const JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE =
  'A pending join request already exists for this organization.';

export const JOIN_REQUEST_FORBIDDEN_MESSAGE =
  'You do not have permission to manage join requests for this organization.';

export const JOIN_REQUEST_ORG_NOT_ACTIVE_MESSAGE =
  'Join requests cannot be approved for organizations that are not active.';

export const JOIN_REQUEST_STATE_CONFLICT_MESSAGE =
  'This join request can no longer be updated.';

export const JOIN_REQUEST_CURSOR_INVALID_MESSAGE =
  'Invalid or expired join request cursor.';

export const ORGANIZATION_MEMBERS_LIST_SUMMARY =
  'List memberships for an organization';

export const ORGANIZATION_MEMBERS_FETCHED_MESSAGE =
  'Organization members fetched successfully.';

export const ORGANIZATION_MEMBER_DETAIL_SUMMARY =
  'Get a membership for an organization';

export const ORGANIZATION_MEMBER_DETAIL_FETCHED_MESSAGE =
  'Organization member fetched successfully.';

export const ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE =
  'You do not have permission to view membership history for this organization.';

export const ORGANIZATION_MEMBERS_CURSOR_INVALID_MESSAGE =
  'Invalid or expired organization members cursor.';

export const ORGANIZATION_LEAVE_SUMMARY = 'Leave an organization';

export const ORGANIZATION_LEFT_MESSAGE =
  'You have left the organization successfully.';

export const ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE =
  'The organization owner cannot leave the organization.';

export const ORGANIZATION_MEMBER_REMOVE_SUMMARY =
  'Remove a member from an organization';

export const ORGANIZATION_MEMBER_REMOVED_MESSAGE =
  'Organization member removed successfully.';

export const ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE =
  'You cannot remove yourself from the organization. Use the leave endpoint instead.';

export const ORGANIZATION_MEMBER_ROLE_UPDATE_SUMMARY =
  'Change an organization member role';

export const ORGANIZATION_MEMBER_ROLE_UPDATED_MESSAGE =
  'Organization member role updated successfully.';

export const ORGANIZATION_MEMBER_SELF_ROLE_FORBIDDEN_MESSAGE =
  'You cannot change your own organization role.';

export const ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE =
  'You do not have permission to manage members for this organization.';

export const ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE =
  'Members cannot be managed while the organization is not active.';

export const ORGANIZATION_LAST_OWNER_CONFLICT_MESSAGE =
  'The last active organization owner cannot be removed or demoted.';

export const ADMIN_USERS_LIST_SUMMARY = 'List platform users for Super Admin';

export const ADMIN_USERS_DETAIL_SUMMARY =
  'Get platform user details for Super Admin';

export const ADMIN_USERS_FETCHED_MESSAGE = 'Users fetched successfully.';

export const ADMIN_USERS_DETAIL_FETCHED_MESSAGE =
  'User details fetched successfully.';

export const ADMIN_USERS_CURSOR_INVALID_MESSAGE =
  'Invalid or expired admin users cursor.';

export const ADMIN_USER_ORGANIZATIONS_SUMMARY =
  'List organization memberships for a platform user (Super Admin)';

export const ADMIN_USER_ORGANIZATIONS_FETCHED_MESSAGE =
  'User organizations fetched successfully.';

export const ADMIN_USER_ORGANIZATIONS_CURSOR_INVALID_MESSAGE =
  'Invalid or expired admin user organizations cursor.';

export const ADMIN_USER_SUSPEND_SUMMARY =
  'Suspend a platform user (Super Admin)';

export const ADMIN_USER_SUSPENDED_MESSAGE = 'User suspended successfully.';

export const ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE =
  'You cannot suspend your own account.';

export const ADMIN_USER_REACTIVATE_SUMMARY =
  'Reactivate a suspended platform user (Super Admin)';

export const ADMIN_USER_REACTIVATED_MESSAGE = 'User reactivated successfully.';

export const ADMIN_ORGANIZATIONS_LIST_SUMMARY =
  'List platform organizations for Super Admin';

export const ADMIN_ORGANIZATIONS_DETAIL_SUMMARY =
  'Get platform organization details for Super Admin';

export const ADMIN_ORGANIZATIONS_FETCHED_MESSAGE =
  'Organizations fetched successfully.';

export const ADMIN_ORGANIZATIONS_DETAIL_FETCHED_MESSAGE =
  'Organization details fetched successfully.';

export const ADMIN_ORGANIZATIONS_CURSOR_INVALID_MESSAGE =
  'Invalid or expired admin organizations cursor.';

export const ADMIN_ORGANIZATIONS_APPROVE_SUMMARY =
  'Approve a platform organization (Super Admin)';

export const ADMIN_ORGANIZATIONS_APPROVED_MESSAGE =
  'Organization approved successfully.';

export const ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE =
  'Rejected organizations cannot be approved.';

export const ADMIN_ORGANIZATIONS_APPROVE_SUSPENDED_CONFLICT_MESSAGE =
  'Suspended organizations cannot be approved directly.';

export const ADMIN_ORGANIZATIONS_REJECT_SUMMARY =
  'Reject a platform organization (Super Admin)';

export const ADMIN_ORGANIZATIONS_REJECTED_MESSAGE =
  'Organization rejected successfully.';

export const ADMIN_ORGANIZATIONS_REJECT_ACTIVE_CONFLICT_MESSAGE =
  'Active organizations cannot be rejected directly.';

export const ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE =
  'Organization has already been rejected.';

export const ADMIN_ORGANIZATIONS_REJECT_SUSPENDED_CONFLICT_MESSAGE =
  'Suspended organizations cannot be rejected.';

export const ADMIN_ORGANIZATIONS_STATUS_SUMMARY =
  'Update organization status (Super Admin)';

export const ADMIN_ORGANIZATIONS_SUSPENDED_MESSAGE =
  'Organization suspended successfully.';

export const ADMIN_ORGANIZATIONS_REACTIVATED_MESSAGE =
  'Organization reactivated successfully.';

export const ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE =
  'Pending organizations cannot be suspended.';

export const ADMIN_ORGANIZATIONS_STATUS_PENDING_REACTIVATE_CONFLICT_MESSAGE =
  'Pending organizations cannot be reactivated.';

export const ADMIN_ORGANIZATIONS_STATUS_REJECTED_SUSPEND_CONFLICT_MESSAGE =
  'Rejected organizations cannot be suspended.';

export const ADMIN_ORGANIZATIONS_STATUS_REJECTED_REACTIVATE_CONFLICT_MESSAGE =
  'Rejected organizations cannot be reactivated.';

export const ADMIN_AUDIT_LOGS_LIST_SUMMARY =
  'List platform audit logs for Super Admin';

export const ADMIN_AUDIT_LOGS_FETCHED_MESSAGE =
  'Audit logs fetched successfully.';

export const ADMIN_AUDIT_LOGS_CURSOR_INVALID_MESSAGE =
  'Invalid or expired admin audit logs cursor.';

export const ADMIN_AUDIT_LOGS_DATE_RANGE_MESSAGE =
  'createdFrom must be earlier than or equal to createdTo.';

export const DONATION_CATALOG_OPTIONS_SUMMARY =
  'List active donation dropdown options by category and field';

export const DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE =
  'Donation catalog options fetched successfully.';
