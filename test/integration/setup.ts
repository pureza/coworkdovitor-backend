// Integration tests are gated on TEST_DATABASE_URL (a throwaway Postgres — they TRUNCATE tables).
// When it is set, point the app's pool at it and fill in the other required env with test values,
// so the real dev DATABASE_URL is never touched. When it is unset, the specs skip themselves.
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.JWT_SECRET ??= "integration-test-jwt-secret-value";
  process.env.APP_TIMEZONE ??= "UTC";
  process.env.NODE_ENV = "test";
}
