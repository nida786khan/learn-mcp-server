
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          AUTH_TOKEN_SECRET: "local-test-secret-only-not-for-deploy",
        },
      },
    }),
  ],
  test: { testTimeout: 60000, isolate: false },
});
