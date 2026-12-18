import { createHmac } from 'node:crypto';
import { CURSOR_HMAC_SECRET_MIN_LENGTH } from '../../constants/cursor.constants';
import {
  assertCursorHmacSecret,
  decodeSignedCursorPayload,
  encodeSignedCursor,
  isCursorExpired,
  signCursorBody,
  splitSignedCursorToken,
  verifyCursorSignature,
} from './signed-cursor';

const SECRET = 'test-only-search-cursor-hmac-secret!!';
const OTHER_SECRET = 'different-search-cursor-hmac-secret!';
const PURPOSE_A = 'cursor-purpose-a';
const PURPOSE_B = 'cursor-purpose-b';

describe('signed-cursor', () => {
  const payload = {
    v: 1,
    scopeHash: 'abc',
    createdAt: '2026-06-15T11:00:00.000Z',
    id: '11111111-1111-4111-8111-111111111111',
    exp: Math.floor(Date.parse('2026-06-15T12:30:00.000Z') / 1000),
  };

  it('signs and verifies a valid cursor', () => {
    const cursor = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload,
      hmacSecret: SECRET,
    });

    expect(
      decodeSignedCursorPayload({
        cursor,
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: true, payload });
  });

  it('rejects an invalid signature', () => {
    const cursor = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload,
      hmacSecret: SECRET,
    });
    const [body] = cursor.split('.');
    const badSignature = createHmac('sha256', SECRET)
      .update(`${PURPOSE_A}:tampered`, 'utf8')
      .digest('base64url');

    expect(
      decodeSignedCursorPayload({
        cursor: `${body}.${badSignature}`,
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
  });

  it('rejects a tampered payload body', () => {
    const cursor = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload,
      hmacSecret: SECRET,
    });
    const [, signature] = cursor.split('.');
    const tamperedBody = Buffer.from(
      JSON.stringify({
        ...payload,
        id: '22222222-2222-4222-8222-222222222222',
      }),
      'utf8',
    ).toString('base64url');

    expect(
      decodeSignedCursorPayload({
        cursor: `${tamperedBody}.${signature}`,
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
  });

  it('rejects a cursor verified with the wrong purpose', () => {
    const cursor = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload,
      hmacSecret: SECRET,
    });

    expect(
      decodeSignedCursorPayload({
        cursor,
        purpose: PURPOSE_B,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });

    const body = cursor.split('.')[0];
    expect(
      verifyCursorSignature(
        PURPOSE_B,
        body,
        signCursorBody(PURPOSE_A, body, SECRET),
        SECRET,
      ),
    ).toBe(false);
  });

  it('rejects a cursor signed with a different secret', () => {
    const cursor = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload,
      hmacSecret: SECRET,
    });

    expect(
      decodeSignedCursorPayload({
        cursor,
        purpose: PURPOSE_A,
        hmacSecret: OTHER_SECRET,
      }),
    ).toEqual({ ok: false });
  });

  it('does not interpret expiry — callers use isCursorExpired', () => {
    const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
    const expiredExp = Math.floor(nowMs / 1000) - 1;
    const cursor = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload: { ...payload, exp: expiredExp },
      hmacSecret: SECRET,
    });

    const decoded = decodeSignedCursorPayload({
      cursor,
      purpose: PURPOSE_A,
      hmacSecret: SECRET,
    });
    expect(decoded).toEqual({
      ok: true,
      payload: { ...payload, exp: expiredExp },
    });
    expect(isCursorExpired(expiredExp, nowMs)).toBe(true);
    expect(isCursorExpired(expiredExp + 120, nowMs)).toBe(false);
  });

  it('rejects malformed tokens and missing sections', () => {
    expect(
      decodeSignedCursorPayload({
        cursor: 'not-a-cursor',
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
    expect(
      decodeSignedCursorPayload({
        cursor: 'onlybody.',
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
    expect(
      decodeSignedCursorPayload({
        cursor: '.onlysig',
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
    expect(splitSignedCursorToken('a.b.c')).toBeNull();
    expect(splitSignedCursorToken('')).toBeNull();
  });

  it('rejects invalid or empty secrets', () => {
    expect(() => assertCursorHmacSecret('')).toThrow(
      `Cursor HMAC secret must be at least ${CURSOR_HMAC_SECRET_MIN_LENGTH} characters`,
    );
    expect(() =>
      assertCursorHmacSecret('x'.repeat(CURSOR_HMAC_SECRET_MIN_LENGTH - 1)),
    ).toThrow();
    expect(() => assertCursorHmacSecret(null)).toThrow();
    expect(() =>
      encodeSignedCursor({
        purpose: PURPOSE_A,
        payload,
        hmacSecret: '   ',
      }),
    ).toThrow();
  });

  it('rejects cross-purpose tokens end-to-end', () => {
    const cursorA = encodeSignedCursor({
      purpose: PURPOSE_A,
      payload,
      hmacSecret: SECRET,
    });
    const cursorB = encodeSignedCursor({
      purpose: PURPOSE_B,
      payload,
      hmacSecret: SECRET,
    });

    expect(cursorA).not.toBe(cursorB);
    expect(
      decodeSignedCursorPayload({
        cursor: cursorA,
        purpose: PURPOSE_B,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
    expect(
      decodeSignedCursorPayload({
        cursor: cursorB,
        purpose: PURPOSE_A,
        hmacSecret: SECRET,
      }),
    ).toEqual({ ok: false });
  });
});
