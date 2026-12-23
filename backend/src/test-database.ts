export function requireIsolatedTestDatabase(value: string | undefined) {
  const configured = value?.trim();
  if (!configured) throw new Error("TEST_DATABASE_URL is required; refusing to load application database credentials for tests");
  let parsed: URL;
  try { parsed = new URL(configured); } catch { throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL URL"); }
  if (!(parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") || !parsed.pathname.slice(1)) {
    throw new Error("TEST_DATABASE_URL must identify a PostgreSQL test database");
  }
  if (parsed.hostname === "neon.tech" || parsed.hostname.endsWith(".neon.tech")) {
    throw new Error("TEST_DATABASE_URL cannot point to Neon; configure an isolated test database");
  }
  if (!/(?:test|_ci)(?:$|_)/i.test(parsed.pathname.slice(1))) {
    throw new Error("TEST_DATABASE_URL database name must identify an isolated test or CI database");
  }
  return configured;
}
