import { hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('hashes with Argon2 and never returns plaintext', async () => {
    const password = 'CorrectHorseBattery!';
    const hash = await hashPassword(password);

    expect(hash).not.toBe(password);
    expect(hash.startsWith('$argon2')).toBe(true);
    await expect(verifyPassword(hash, password)).resolves.toBe(true);
    await expect(verifyPassword(hash, 'wrong-password')).resolves.toBe(false);
  });
});
