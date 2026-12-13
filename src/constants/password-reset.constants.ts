/** Password-reset authorization token lifetime in Redis. */
export const PASSWORD_RESET_TOKEN_TTL_SECONDS = 10 * 60;

/** Opaque reset token byte length before encoding. */
export const PASSWORD_RESET_TOKEN_BYTES = 32;

/** Redis key namespace: password-reset:{tokenHash} */
export const PASSWORD_RESET_TOKEN_KEY_PREFIX = 'password-reset';

/**
 * Atomically read and delete a password-reset token key.
 * KEYS[1] = reset token key.
 * Returns the stored userId string on success, or false when missing.
 */
export const PASSWORD_RESET_TOKEN_CONSUME_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then
  return false
end
redis.call('DEL', KEYS[1])
return current
`.trim();
