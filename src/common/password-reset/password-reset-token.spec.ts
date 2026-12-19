import { hashPasswordResetToken } from '../../redis/redis.hash';
import { passwordResetTokenRedisKey } from '../../redis/redis.keys';
import { generatePasswordResetToken } from './password-reset-token';

describe('password-reset-token', () => {
  it('generates an opaque token and stores only its hash key shape', () => {
    const token = generatePasswordResetToken(() =>
      Buffer.from('0123456789abcdef0123456789abcdef'),
    );
    const tokenHash = hashPasswordResetToken(token);

    expect(token.length).toBeGreaterThan(20);
    expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(passwordResetTokenRedisKey(tokenHash)).toBe(
      `password-reset:${tokenHash}`,
    );
    expect(passwordResetTokenRedisKey(tokenHash)).not.toContain(token);
  });
});
