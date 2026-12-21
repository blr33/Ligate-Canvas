import { defineConfig } from '@playwright/test';

// Set PLAYWRIGHT_CHROMIUM_PATH when a Chromium is already installed outside
// Playwright's own cache; CI installs its own and leaves this unset.
const chromium = process.env['PLAYWRIGHT_CHROMIUM_PATH'];

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://localhost:4173',
    // Most tests start in an established profile. Setup tests start empty.
    storageState: {cookies:[],origins:[{origin:'http://localhost:4173',localStorage:[
      {name:'ligate.workspaceSetup.v1',value:'done'}
    ]}]},
    ...(chromium ? { launchOptions: { executablePath: chromium, args: ['--no-sandbox'] } } : {}),
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
