import { isTestSupportEnabled } from './is-test-support-enabled.util';

describe('isTestSupportEnabled', () => {
  it('is enabled when NODE_ENV=test, regardless of the explicit flag', () => {
    expect(isTestSupportEnabled({ NODE_ENV: 'test' })).toBe(true);
    expect(
      isTestSupportEnabled({ NODE_ENV: 'test', ENABLE_TEST_SUPPORT: '0' }),
    ).toBe(true);
  });

  it('is enabled when ENABLE_TEST_SUPPORT=1, even outside NODE_ENV=test', () => {
    expect(
      isTestSupportEnabled({
        NODE_ENV: 'production',
        ENABLE_TEST_SUPPORT: '1',
      }),
    ).toBe(true);
  });

  it('is disabled when neither condition holds', () => {
    expect(isTestSupportEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(isTestSupportEnabled({ NODE_ENV: 'development' })).toBe(false);
    expect(isTestSupportEnabled({})).toBe(false);
    expect(
      isTestSupportEnabled({
        NODE_ENV: 'production',
        ENABLE_TEST_SUPPORT: 'true', // must be the literal string "1"
      }),
    ).toBe(false);
  });
});
