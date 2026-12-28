const { defineConfig } = require('@playwright/test');

// Each test starts its own copy of server.js (see tests/support/game.js), so there is no shared
// server to configure here.
module.exports = defineConfig({
    testDir: './tests',
    // *.test.js files are for Node's own test runner (npm run test:server)
    testMatch: '*.spec.js',
    outputDir: './test-results',
    fullyParallel: true,
    timeout: 60000,
    expect: { timeout: 15000 },
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 900 },
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure'
    }
});
