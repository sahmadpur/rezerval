import type { Server } from 'http';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';

/**
 * Proves `TestSupportModule`'s conditional registration actually works,
 * both ways -- not just that `isTestSupportEnabled()` returns the right
 * boolean (see `is-test-support-enabled.util.spec.ts` for that), but that
 * flipping it genuinely changes what routes exist on a booted `AppModule`.
 *
 * Every other Jest run in this repo has `NODE_ENV=test` (Jest sets it
 * automatically), which alone satisfies `isTestSupportEnabled()` --  so to
 * observe the "disabled" case at all, this file temporarily overrides
 * `process.env.NODE_ENV`/`ENABLE_TEST_SUPPORT` and re-imports `AppModule`
 * fresh (`jest.resetModules()` + dynamic `import()`) so its static
 * `imports` array (evaluated once, at module-decoration time) picks up the
 * overridden env. `DATABASE_URL`/`REDIS_URL`/etc. are left untouched, so
 * the freshly-imported `AppModule` still boots against the same
 * docker-compose Postgres/Redis as every other e2e spec.
 *
 * `@nestjs/testing`'s `Test` and `@nestjs/common`'s `ValidationPipe` are
 * also imported dynamically *inside* `bootFreshApp` (not statically at the
 * top of this file) -- `jest.resetModules()` clears Node's whole module
 * registry, so a statically-imported `Test` would be bound to the *old*
 * copy of `@nestjs/core` while a freshly-`import()`-ed `AppModule` pulls
 * in a *new* copy; Nest's internal `DiscoveryService`/`ModulesContainer`
 * class-identity checks then fail across that boundary. Loading everything
 * Nest-related after the reset keeps it all on the same fresh registry.
 *
 * The two cases are told apart by response *shape*, not just status code:
 * an unmounted route 404s via Nest's generic "Cannot GET" handler, while a
 * mounted-but-misused route 400s via `TestSupportController`'s own
 * `BadRequestException` (missing `email` query param) -- a 404 alone would
 * be ambiguous, since a mounted route can *also* 404 (e.g. "no mail
 * recorded"); a 400 can only come from the handler actually running.
 */
describe('TestSupportModule conditional registration (e2e)', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalFlag = process.env.ENABLE_TEST_SUPPORT;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalFlag === undefined) {
      delete process.env.ENABLE_TEST_SUPPORT;
    } else {
      process.env.ENABLE_TEST_SUPPORT = originalFlag;
    }
    jest.resetModules();
  });

  async function bootFreshApp(): Promise<INestApplication> {
    const { Test } = await import('@nestjs/testing');
    const { ValidationPipe } = await import('@nestjs/common');
    const { AppModule } = await import('../app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    return app as INestApplication;
  }

  it('404s on /test/* (route does not exist) when neither NODE_ENV=test nor ENABLE_TEST_SUPPORT=1', async () => {
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    delete process.env.ENABLE_TEST_SUPPORT;

    const app = await bootFreshApp();
    try {
      const res = await request(app.getHttpServer() as Server).get(
        '/api/v1/test/last-otp?email=nobody@example.com',
      );
      expect(res.status).toBe(404);
      // Nest's generic unmatched-route body, not our controller's.
      expect(String(res.body.message)).toMatch(/^Cannot GET/);

      const post = await request(app.getHttpServer() as Server)
        .post('/api/v1/test/advance-invoicing')
        .send({});
      expect(post.status).toBe(404);
      expect(String(post.body.message)).toMatch(/^Cannot POST/);
    } finally {
      await app.close();
    }
  });

  it('mounts /test/* (handler runs) when ENABLE_TEST_SUPPORT=1, even outside NODE_ENV=test', async () => {
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_TEST_SUPPORT = '1';

    const app = await bootFreshApp();
    try {
      // Missing `email` -> our own BadRequestException, proving the
      // controller (not Nest's fallback 404 handler) answered.
      const res = await request(app.getHttpServer() as Server).get(
        '/api/v1/test/last-otp',
      );
      expect(res.status).toBe(400);
      expect(String(res.body.message)).toContain('email');
    } finally {
      await app.close();
    }
  });

  it('mounts /test/* when NODE_ENV=test even with ENABLE_TEST_SUPPORT unset', async () => {
    jest.resetModules();
    process.env.NODE_ENV = 'test';
    delete process.env.ENABLE_TEST_SUPPORT;

    const app = await bootFreshApp();
    try {
      const res = await request(app.getHttpServer() as Server).get(
        '/api/v1/test/last-otp',
      );
      expect(res.status).toBe(400);
      expect(String(res.body.message)).toContain('email');
    } finally {
      await app.close();
    }
  });
});
