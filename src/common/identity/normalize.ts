/** Lowercase and trim email for uniqueness. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Normalize phone toward E.164: strip separators, convert a leading 00 to +,
 * and require a final +[country][subscriber] form.
 */
export function normalizePhone(phone: string): string {
  const compact = phone.trim().replace(/[\s()-]/g, '');
  const withPlus = compact.startsWith('00') ? `+${compact.slice(2)}` : compact;

  if (!/^\+[1-9]\d{7,14}$/.test(withPlus)) {
    throw new Error('INVALID_PHONE');
  }

  return withPlus;
}

export function normalizeFullName(fullName: string): string {
  return fullName.trim().replace(/\s+/g, ' ');
}
