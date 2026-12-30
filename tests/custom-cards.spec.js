const { test, expect } = require('./support/game');

// The creator can type their own cards in the lobby. They are sent by clicking Start, with no extra clicks.

test.use({ questions: ['Why ______?'] });

const questionsBox = player => player.page.getByLabel('Your questions');
const answersBox = player => player.page.getByLabel('Your answers');
const crafted = label => `${label} <img src=x onerror="window.ranCode=true">`;

test('custom cards are dealt to everyone and shown as text', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    await bob.joinGame(await alice.createGame('Friday night'));
    await expect(alice.scoreboardRow('Bob')).toBeVisible();
    await expect(answersBox(bob)).toBeHidden();

    // The most that can be added, so that both hands are all but certain to hold some
    await questionsBox(alice).fill(Array.from({ length: 200 }, (_, i) => crafted(`Dave ${i} likes ___`)).join('\n'));
    await answersBox(alice).fill(Array.from({ length: 200 }, (_, i) => crafted(`custom ${i}`)).join('\n'));
    await alice.startButton.click();

    for (const player of [alice, bob]) {
        await expect(player.round).toHaveText('Round 1');
        await expect(player.hand).toHaveCount(10);
        await expect(player.hand.filter({ hasText: '<img src=x' })).not.toHaveCount(0);
        await player.page.waitForTimeout(500);
        expect(await player.page.evaluate(() => window.ranCode)).toBeUndefined();
    }
});

test('a card that is too long stops the start and says why, and can be fixed', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    await alice.createGame('Friday night');

    await answersBox(alice).fill('x'.repeat(201));
    await alice.startButton.click();
    await expect(alice.page.getByRole('alert')).toContainText('too long');

    await answersBox(alice).fill('');
    await alice.startButton.click();
    await expect(alice.round).toHaveText('Round 1');
});

test('custom cards need a deck to go with them', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    await alice.createGame('Friday night');
    await alice.page.locator('.tabulator-row').filter({ has: alice.page.locator('.fa-check') }).first().click();

    await answersBox(alice).fill('a caravan');
    await alice.startButton.click();
    await expect(alice.page.getByRole('alert')).toContainText('at least one deck');
});
