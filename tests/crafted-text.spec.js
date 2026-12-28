const { test, expect } = require('./support/game');

// Text sent by one player is shown to the others as text, and never runs as code in their browsers.

// An <img> that cannot load runs its onerror code in whichever page puts it in its HTML.
const crafted = label => `${label} <img src=x onerror="window.ranCode=true">`;

async function expectNothingRan(player) {
    // The image has to fail to load first, so give it time to
    await player.page.waitForTimeout(500);
    expect(await player.page.evaluate(() => window.ranCode)).toBeUndefined();
}

test.describe('crafted text', () => {
    test.use({ questions: ['Why ______?'] });

    test('an answer is shown as text', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        const answer = crafted("Costs $' & more");

        // The page only offers the cards in the hand, so a crafted answer is sent straight to the server
        await bob.page.evaluate(cards => fetch('/SubmitAnswer' + location.search + '&Cards='
            + encodeURIComponent(JSON.stringify(cards))), [answer]);
        await alice.pickCards(1);

        await expect(alice.answers).toHaveCount(2);
        await expect(alice.answerWith(`Why ${answer}?`)).toBeVisible();
        await expectNothingRan(alice);
    });

    test('player and game names are shown as text', async ({ newPlayer }) => {
        const alice = await newPlayer('Alice');
        const mallory = await newPlayer(crafted('Mallory'));

        const inviteLink = await alice.createGame(crafted('Friday'));
        await mallory.joinGame(inviteLink);
        await expect(alice.scoreboardRow(mallory.name)).toBeVisible();
        await expectNothingRan(alice);

        await alice.startButton.click();
        for (const player of [alice, mallory]) await expect(player.round).toHaveText('Round 1');
        await expect(alice.scoreboardRow(mallory.name)).toBeVisible();
        await expect(mallory.scoreboardRow('Alice')).toBeVisible();
        await expectNothingRan(alice);
        await expectNothingRan(mallory);
    });
});
