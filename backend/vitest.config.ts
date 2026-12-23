import { defineConfig } from "vitest/config";
export default defineConfig({ test: { environment: "node", testTimeout: 20_000, setupFiles: ["./src/test-setup.ts"], exclude: ["dist/**", "node_modules/**"] } });
