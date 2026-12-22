import { defineConfig, devices } from "@playwright/test";

// Network-mocked phone checks (no DB, no deployed app): starts the local Vite
// dev server with placeholder Supabase env and runs e2e/mobile/public-*.spec.ts and mock-*.spec.ts.
export default defineConfig({
  testDir: "./e2e/mobile",
  testMatch: ["**/public-*.spec.ts", "**/mock-*.spec.ts"],
  timeout: 60_000,
  use: { baseURL: "http://localhost:5199", ...devices["Pixel 5"], viewport: { width: 390, height: 844 } },
  webServer: {
    command: "npx vite --port 5199 --strictPort",
    url: "http://localhost:5199",
    reuseExistingServer: true,
    env: { VITE_SUPABASE_URL: "http://127.0.0.1:54321", VITE_SUPABASE_ANON_KEY: "sb_publishable_mock" },
  },
});
