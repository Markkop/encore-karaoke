import { defineConfig } from '@playwright/test'
export default defineConfig({
  webServer: process.env.SITE
    ? undefined
    : { command: 'node tests/serve.mjs', url: 'http://127.0.0.1:48137/' },
  testMatch: '**/*.e2e.ts',
  use: {
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
})
