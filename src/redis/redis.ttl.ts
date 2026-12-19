/** OTP lifetime in Redis. */
export const OTP_TTL_SECONDS = 60;

/**
 * Shared cooldown between registration OTP delivery and POST /auth/resend-otp.
 * No fixed maximum resend count — only this cooldown gates retries.
 */
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

/** Password-reset authorization token lifetime in Redis. */
export const PASSWORD_RESET_TOKEN_TTL_SECONDS = 10 * 60;

/** Common sliding-window lengths used by API policies. */
export const RATE_LIMIT_WINDOW_15_MINUTES_SECONDS = 15 * 60;
export const RATE_LIMIT_WINDOW_1_HOUR_SECONDS = 60 * 60;
