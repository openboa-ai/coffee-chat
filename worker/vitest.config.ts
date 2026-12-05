import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrationsPath = path.join(import.meta.dirname, "migrations");
  const migrations = await readD1Migrations(migrationsPath);

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            WEB_ORIGIN: "https://coffee-chat.openboa.workers.dev",
            OAUTH_TX_SECRET: "test-oauth-tx-secret-32-bytes-minimum-value",
            LINKEDIN_CLIENT_ID: "li-client-id",
            LINKEDIN_CLIENT_SECRET: "li-client-secret",
            GITHUB_CLIENT_ID: "gh-client-id",
            GITHUB_CLIENT_SECRET: "gh-client-secret",
            GOOGLE_CLIENT_ID: "gg-client-id",
            GOOGLE_CLIENT_SECRET: "gg-client-secret",
            RATE_LIMIT_DISABLED: "true",
          },
        },
      }),
    ],
  };
});
