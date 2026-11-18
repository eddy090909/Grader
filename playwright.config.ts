import { defineConfig } from "@playwright/test";

const PORT = 3100;

// Requires the local Supabase stack (`npm run db:start`) and a production build (`npm run build`).
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  retries: 0,
  use: { baseURL: `http://localhost:${PORT}`, trace: "off", acceptDownloads: true },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { MOCK_AI: "1" },
  },
});
