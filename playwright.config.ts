import {demoPlasmid as legacyDemo} from './e2e/fixtures/legacyDemo';
import { defineConfig } from '@playwright/test';

// Set PLAYWRIGHT_CHROMIUM_PATH when a Chromium is already installed outside
// Playwright's own cache; CI installs its own and leaves this unset.
const chromium = process.env['PLAYWRIGHT_CHROMIUM_PATH'];

// Most interaction tests use known coordinates in a saved legacy workspace.
// setup.spec.ts exercises production startup without any recovery data.
const demo=legacyDemo();
const recovery={activeId:demo.id,data:{
  documents:[demo],folders:[{id:'example',name:'Example project',parentId:null,project:true}],
  folderOf:{[demo.id]:'example'},notes:[],proteins:[],oligos:[],alignments:[],
}};

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://localhost:4173',
    // Most tests start in an established profile. Setup tests start empty.
    storageState: {cookies:[],origins:[{origin:'http://localhost:4173',localStorage:[
      {name:'ligate.workspaceSetup.v1',value:'done'},
      {name:'ligate.recovery.v1',value:JSON.stringify(recovery)}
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
