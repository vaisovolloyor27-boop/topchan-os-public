import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'./test',
  testMatch:'**/*.spec.mjs',
  fullyParallel:false,
  use:{baseURL:'http://127.0.0.1:4191',channel:process.platform==='win32'?'msedge':'chromium',trace:'retain-on-failure'},
  webServer:{command:'node test/ui-server.mjs',url:'http://127.0.0.1:4191/health',timeout:30000},
  reporter:'list'
});
