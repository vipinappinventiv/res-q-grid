import * as argon2 from 'argon2';

/** Hash a plaintext password with Argon2id. Never log the input or output. */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

/** Verify a plaintext password against an Argon2 hash. */
export async function verifyPassword(
  hash: string,
  password: string,
): Promise<boolean> {
  return argon2.verify(hash, password);
}
