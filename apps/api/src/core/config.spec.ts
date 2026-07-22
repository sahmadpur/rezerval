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

  // Regression: `.env.example` documents `SMTP_PORT=` (an empty string, the
  // literal value dotenv/docker-compose loads when the var is left blank).
  // `z.coerce.number()` turns `''` into `0` *before* `.optional()` sees it,
  // so without the empty-string-to-undefined preprocess this throws instead
  // of falling back to the log-only mail transport.
  it('treats an empty SMTP_PORT as unset instead of failing to parse', () => {
    const config = loadConfig({ ...validEnv, SMTP_PORT: '' });
    expect(config.SMTP_PORT).toBeUndefined();
  });

  it('treats a whitespace-only SMTP_PORT as unset instead of failing to parse', () => {
    const config = loadConfig({ ...validEnv, SMTP_PORT: '   ' });
    expect(config.SMTP_PORT).toBeUndefined();
  });

  it('parses a numeric SMTP_PORT', () => {
    const config = loadConfig({ ...validEnv, SMTP_PORT: '587' });
    expect(config.SMTP_PORT).toBe(587);
  });

  it('still rejects a non-positive SMTP_PORT', () => {
    expect(() => loadConfig({ ...validEnv, SMTP_PORT: '-1' })).toThrow(
      /SMTP_PORT/,
    );
  });

  it('treats an empty API_PORT as unset and falls back to the default', () => {
    const config = loadConfig({ ...validEnv, API_PORT: '' });
    expect(config.API_PORT).toBe(3001);
  });

  it('defaults VAT_PERCENT to 0 when unset', () => {
    const config = loadConfig(validEnv);
    expect(config.VAT_PERCENT).toBe(0);
  });

  it('treats an empty VAT_PERCENT as unset and falls back to the default', () => {
    const config = loadConfig({ ...validEnv, VAT_PERCENT: '' });
    expect(config.VAT_PERCENT).toBe(0);
  });

  it('reads a configured VAT_PERCENT', () => {
    const config = loadConfig({ ...validEnv, VAT_PERCENT: '18' });
    expect(config.VAT_PERCENT).toBe(18);
  });

  it('rejects a negative VAT_PERCENT', () => {
    expect(() => loadConfig({ ...validEnv, VAT_PERCENT: '-1' })).toThrow(
      /VAT_PERCENT/,
    );
  });

  it('defaults AZBANK_API_KEY to empty when unset', () => {
    const config = loadConfig(validEnv);
    expect(config.AZBANK_API_KEY).toBe('');
  });

  it('reads a configured AZBANK_API_KEY', () => {
    const config = loadConfig({ ...validEnv, AZBANK_API_KEY: 'secret-key' });
    expect(config.AZBANK_API_KEY).toBe('secret-key');
  });
});
