import {
  SUPER_ADMIN_UNEXPECTED_FAILURE_MESSAGE,
  SUPER_ADMIN_UNSUPPORTED_NODE_ENV_MESSAGE,
} from '../constants/admin-bootstrap.constants';
import {
  classifyUnexpectedBootstrapError,
  createCloseOnce,
  formatUnexpectedBootstrapFailure,
  resolveBootstrapNodeEnv,
  UnsupportedBootstrapNodeEnvError,
} from './admin-bootstrap.support';

describe('admin-bootstrap.support', () => {
  describe('resolveBootstrapNodeEnv', () => {
    it('defaults unset and blank values to development', () => {
      expect(resolveBootstrapNodeEnv(undefined)).toBe('development');
      expect(resolveBootstrapNodeEnv('')).toBe('development');
      expect(resolveBootstrapNodeEnv('   ')).toBe('development');
    });

    it('normalizes supported casing', () => {
      expect(resolveBootstrapNodeEnv('Development')).toBe('development');
      expect(resolveBootstrapNodeEnv('QA')).toBe('qa');
      expect(resolveBootstrapNodeEnv('PRODUCTION')).toBe('production');
    });

    it('rejects unsupported values without falling back', () => {
      expect(() => resolveBootstrapNodeEnv('prod')).toThrow(
        UnsupportedBootstrapNodeEnvError,
      );
      expect(() => resolveBootstrapNodeEnv('staging')).toThrow(
        SUPER_ADMIN_UNSUPPORTED_NODE_ENV_MESSAGE,
      );
      expect(() => resolveBootstrapNodeEnv('test')).toThrow(
        UnsupportedBootstrapNodeEnvError,
      );
    });
  });

  describe('unexpected error sanitization', () => {
    it('never includes raw driver messages or stacks', () => {
      const error = Object.assign(
        new Error(
          'password authentication failed for user "resqgrid" host=db.internal',
        ),
        { code: '28P01', stack: 'Error: secret stack\n    at db' },
      );

      const formatted = formatUnexpectedBootstrapFailure(error);

      expect(formatted).toContain(SUPER_ADMIN_UNEXPECTED_FAILURE_MESSAGE);
      expect(formatted).toContain('code=28P01');
      expect(formatted).not.toContain('password');
      expect(formatted).not.toContain('db.internal');
      expect(formatted).not.toContain('secret stack');
      expect(formatted).not.toContain(error.message);
    });

    it('classifies named errors without leaking messages', () => {
      class BoomError extends Error {
        constructor() {
          super('SELECT * FROM users WHERE password_hash = ...');
          this.name = 'BoomError';
        }
      }

      expect(classifyUnexpectedBootstrapError(new BoomError())).toBe(
        'type=BoomError',
      );
      expect(formatUnexpectedBootstrapFailure(new BoomError())).not.toContain(
        'password_hash',
      );
    });

    it('falls back to type=unknown for opaque values', () => {
      expect(classifyUnexpectedBootstrapError('nope')).toBe('type=unknown');
      expect(classifyUnexpectedBootstrapError(null)).toBe('type=unknown');
    });
  });

  describe('createCloseOnce', () => {
    it('invokes close only once across concurrent callers', async () => {
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });

      const closeOnce = createCloseOnce(async () => {
        calls += 1;
        await gate;
      });

      const first = closeOnce();
      const second = closeOnce();

      expect(calls).toBe(1);

      release();
      await Promise.all([first, second]);
      expect(calls).toBe(1);

      await closeOnce();
      expect(calls).toBe(1);
    });

    it('shares rejection with concurrent callers without swallowing it', async () => {
      const closeOnce = createCloseOnce(() =>
        Promise.reject(new Error('close failed with DATABASE_URL=secret')),
      );

      const first = closeOnce();
      const second = closeOnce();

      await expect(first).rejects.toThrow('close failed');
      await expect(second).rejects.toThrow('close failed');
    });
  });
});
