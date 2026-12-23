import { describe, expect, it } from "vitest";
import { requireIsolatedTestDatabase } from "./test-database.js";

describe("isolated test database gate", () => {
  it("requires explicit configuration and refuses Neon application URLs", () => {
    expect(() => requireIsolatedTestDatabase(undefined)).toThrow("TEST_DATABASE_URL is required");
    expect(() => requireIsolatedTestDatabase("postgresql://u:p@ep-app.neon.tech/app")).toThrow("cannot point to Neon");
    expect(() => requireIsolatedTestDatabase("postgresql://u:p@localhost:5432/application")).toThrow("isolated test or CI");
    expect(requireIsolatedTestDatabase("postgresql://u:p@localhost:5432/krikbuzz_test")).toContain("krikbuzz_test");
  });
});
