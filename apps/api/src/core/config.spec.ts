import { loadConfig } from './config';

describe('loadConfig', () => {
  const validEnv = {
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/rezerval',
    REDIS_URL: 'redis://localhost:6379',
    WEB_ORIGIN: 'http://localhost:3000',
    API_ORIGIN: 'http://localhost:3001',
  };

  it('parses a valid environment and applies defaults', () => {
    const config = loadConfig(validEnv);

    expect(config.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(config.REDIS_URL).toBe(validEnv.REDIS_URL);
    expect(config.API_PORT).toBe(3001);
    expect(config.SMTP_HOST).toBe('');
    expect(config.SMTP_USER).toBe('');
    expect(config.SMTP_PASS).toBe('');
    expect(config.SMTP_FROM).toBe('');
    expect(config.SMTP_PORT).toBeUndefined();
  });

  it('reads optional SMTP settings when provided', () => {
    const config = loadConfig({
      ...validEnv,
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_USER: 'user',
      SMTP_PASS: 'pass',
      SMTP_FROM: 'no-reply@rezerval.az',
    });

    expect(config.SMTP_HOST).toBe('smtp.example.com');
    expect(config.SMTP_PORT).toBe(587);
    expect(config.SMTP_USER).toBe('user');
    expect(config.SMTP_PASS).toBe('pass');
    expect(config.SMTP_FROM).toBe('no-reply@rezerval.az');
  });

  it('fails fast when DATABASE_URL is missing', () => {
    const { REDIS_URL, WEB_ORIGIN, API_ORIGIN } = validEnv;
    expect(() => loadConfig({ REDIS_URL, WEB_ORIGIN, API_ORIGIN })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('fails fast when REDIS_URL is missing', () => {
    const { DATABASE_URL, WEB_ORIGIN, API_ORIGIN } = validEnv;
    expect(() => loadConfig({ DATABASE_URL, WEB_ORIGIN, API_ORIGIN })).toThrow(
      /REDIS_URL/,
    );
  });
});
