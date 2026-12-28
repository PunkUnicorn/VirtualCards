const { test, expect } = require('./support/game');

// Each answer or vote is sent once, by the player's click, however the page is refreshed around it.

// Collects the requests a player's page sends to `path`.
function requestsTo(player, path) {
    const sent = [];
    player.page.on('request', request => {
        if (new URL(request.url()).pathname === path) sent.push(request.url());
    });
    return sent;
}

// Holds requests to `path` until the returned function is called.
async function hold(player, path) {
    let release;
    const released = new Promise(resolve => { release = resolve; });
    await player.page.route(url => url.pathname === path, async route => {
        await released;
        await route.continue();
    });
    return release;
}

async function refresh(player) {
    const refreshed = player.page.waitForResponse(response => new URL(response.url()).pathname === '/UpdateRound');
    await player.page.getByRole('button', { name: 'Refresh' }).click();
    await refreshed;
    // Drawing follows the reply on timers of 0 ms, so let those run
    await player.page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
}

test.describe('one blank', () => {
    test.use({ questions: ['Why ______?', 'Who is ______?'] });

    test('a refresh or another click while an answer is being sent does not send another', async ({ startGame }) => {
        const { alice } = await startGame();
        const sent = requestsTo(alice, '/SubmitAnswer');
        const release = await hold(alice, '/SubmitAnswer');

        const [card] = await alice.pickCards(1);
        await expect.poll(() => sent.length).toBe(1);
        await refresh(alice);
        await alice.hand.nth(5).click();
        await alice.submitButton.click();
        expect(sent).toHaveLength(1);

        release();
        await expect(alice.answerWith(card)).toBeVisible();
        expect(sent).toHaveLength(1);
    });

    test('an answer that fails to send can be sent again', async ({ startGame }) => {
        const { alice } = await startGame();
        const sent = requestsTo(alice, '/SubmitAnswer');
        await alice.page.route(url => url.pathname === '/SubmitAnswer', route => route.abort(), { times: 1 });

        const [card] = await alice.pickCards(1);
        await expect.poll(() => sent.length).toBe(1);
        await refresh(alice);
        expect(sent).toHaveLength(1);

        await alice.submitButton.click();
        await expect(alice.answerWith(card)).toBeVisible();
        expect(sent).toHaveLength(2);
    });

    test('a double click votes once', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        await alice.pickCards(1);
        const [card] = await bob.pickCards(1);
        await expect(alice.voteButtons).toHaveCount(2);
        const sent = requestsTo(alice, '/SubmitVote');

        // Both clicks land on the button even though the first one scrolls the page
        await alice.answerWith(card).getByRole('button', { name: 'press to select' })
            .evaluate(button => { button.click(); button.click(); });
        await bob.voteFor(card);

        await expect(alice.answerWith(card).locator('.fa-star')).toHaveCount(2);
        expect(sent).toHaveLength(1);
    });

    test('a vote that fails to send can be sent again', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        await alice.pickCards(1);
        const [card] = await bob.pickCards(1);
        await expect(alice.voteButtons).toHaveCount(2);
        await alice.page.route(url => url.pathname === '/SubmitVote', route => route.abort(), { times: 1 });

        const failed = alice.page.waitForEvent('requestfailed');
        await alice.voteFor(card);
        await failed;
        await expect(alice.voteButtons).toHaveCount(2);

        await alice.voteFor(card);
        await bob.voteFor(card);
        await expect(alice.answerWith(card).locator('.fa-star')).toHaveCount(2);
    });
});

test.describe('two blanks', () => {
    test.use({ questions: ['First ______ then ______.', 'Not only ______ but also ______.'] });

    test('a half-finished answer survives a refresh', async ({ startGame }) => {
        const { alice } = await startGame();
        const sent = requestsTo(alice, '/SubmitAnswer');
        const cards = (await alice.hand.allTextContents()).slice(0, 2);

        await alice.hand.getByText(cards[0], { exact: true }).click();
        await refresh(alice);
        await expect(alice.question).toContainText(cards[0]);
        expect(sent).toHaveLength(0);

        await alice.hand.getByText(cards[1], { exact: true }).click();
        await expect(alice.answerWith(cards[0])).toHaveText(new RegExp(cards.join('.*')));
        expect(sent).toHaveLength(1);
    });
});

test.describe('away', () => {
    test.use({ questions: ['Why ______?', 'Who is ______?'] });

    test('a player who goes away and comes back can still answer', async ({ startGame }) => {
        const { alice } = await startGame();
        const activity = alice.page.locator('#btnActivity');

        await activity.click();
        await expect(alice.page.locator('#notPlayingConfirm')).toBeVisible();
        const sent = requestsTo(alice, '/SubmitAnswer');
        await alice.hand.nth(0).click();
        await activity.click();
        await expect(alice.page.locator('#notPlayingConfirm')).toBeHidden();
        expect(sent).toHaveLength(0);

        const [card] = await alice.pickCards(1);
        await expect(alice.answerWith(card)).toBeVisible();
        expect(sent).toHaveLength(1);
    });
});
