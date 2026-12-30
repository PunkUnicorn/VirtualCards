// Playing game after game in one tab, with the browser keeping the pages that were left, as it does for real players.
const { test, expect } = require('./support/game');

// Playwright normally turns this off, and its cut-down headless browser does not have it
test.use({ channel: 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } });

test('the cards still arrive after several games in the same tab', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');

    for (let game = 1; game <= 4; game++) {
        await alice.createGame('Game ' + game);
        await alice.startButton.click();
        await expect(alice.hand).toHaveCount(10);
    }
});

test('going back to the game reconnects it to live updates', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    const inviteLink = await alice.createGame('Friday night');
    await bob.joinGame(inviteLink);
    await expect(alice.scoreboardRow('Bob')).toBeVisible();
    await alice.startButton.click();
    await expect(alice.hand).toHaveCount(10);
    await expect(bob.hand).toHaveCount(10);

    await alice.page.goto(alice.serverUrl);
    await expect(alice.startButton).toBeHidden(); // the lobby
    // page.goBack() waits for the page to load, which a page that was kept never does
    await alice.page.evaluate(() => history.back());
    await expect(alice.hand).toHaveCount(10);

    await bob.rejectButton.click();
    await expect(alice.rejectNotice).toBeVisible();
});
