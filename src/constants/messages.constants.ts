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

export const RESEND_OTP_SUMMARY =
  'Resend the registration verification OTP for a pending account';

export const RESEND_OTP_SUCCESS_MESSAGE =
  'If a pending registration exists for this email, a verification code was sent.';

export const OTP_RESEND_COOLDOWN_MESSAGE =
  'Please wait before requesting another verification code.';

export const VERIFY_OTP_SUMMARY =
  'Verify the registration OTP and create an authenticated session';

export const VERIFY_OTP_SUCCESS_MESSAGE =
  'Email verified successfully. You are now signed in.';

export const VERIFY_OTP_INVALID_MESSAGE =
  'Invalid or expired verification code.';

export const LOGIN_SUMMARY =
  'Sign in with email or phone and create an authenticated session';

export const LOGIN_SUCCESS_MESSAGE = 'Signed in successfully.';

export const LOGIN_INVALID_MESSAGE = 'Invalid email/phone or password.';

export const SESSION_UNAUTHORIZED_MESSAGE = 'Authentication required.';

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

export const ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE =
  'You do not have permission to manage this organization location.';
