const { test, expect } = require('./support/game');

// Clearing the expansions leaves one deck, so this is the only question in the game
test.use({ questions: ['Why ______?'] });

async function startShortGame(newPlayer) {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    await bob.joinGame(await alice.createGame('Friday night'));
    await expect(alice.scoreboardRow('Bob')).toBeVisible();
    await alice.page.getByRole('button', { name: 'Clear Expansions' }).click();
    await alice.startButton.click();
    return [alice, bob];
}

// Everyone votes for Bob's answer
async function playOnlyRound(alice, bob) {
    for (const player of [alice, bob]) {
        await expect(player.round).toHaveText('Round 1');
        await expect(player.question).toBeVisible();
        await expect(player.hand).toHaveCount(10);
    }
    await alice.pickCards(1);
    const [bobsCard] = await bob.pickCards(1);
    for (const player of [alice, bob]) await player.voteFor(bobsCard);
    for (const player of [alice, bob]) {
        await expect(player.nextRoundButton).toHaveText(/Final scores/);
        await expect(player.gameOver).toBeHidden();
    }
    for (const player of [alice, bob]) await player.nextRoundButton.click();
}

test('the game ends with a winner, and one click starts it again for everyone', async ({ newPlayer }) => {
    const [alice, bob] = await startShortGame(newPlayer);

    for (const again of [bob, alice]) {
        await playOnlyRound(alice, bob);
        await expect(alice.gameOver).toContainText('Bob wins!');
        await expect(bob.gameOver).toContainText('You win!');
        const prizes = [];
        for (const player of [alice, bob]) {
            const prize = player.finalScores.nth(1).getByRole('img');
            await expect(prize).toBeVisible();
            prizes.push(await prize.getAttribute('aria-label'));
            await expect(player.finalScores).toHaveText([/2$/, /0$/]);
            await expect(player.finalScores.first().locator('.fa-trophy')).toHaveCount(1);
            await expect(player.hand.first()).toBeHidden();
            await expect(player.question).toBeHidden();
        }

        expect(prizes[0]).toBe(prizes[1]); // everyone sees the same one

        await again.playAgainButton.click();
        for (const player of [alice, bob]) {
            await expect(player.gameOver).toBeHidden();
            await expect(player.question).toHaveText('Why ______?');
            await expect(player.score('Bob')).toHaveText('0');
        }
    }
});

test('the final scores are still there after refreshing the page', async ({ newPlayer }) => {
    const [alice, bob] = await startShortGame(newPlayer);
    await playOnlyRound(alice, bob);
    await expect(alice.gameOver).toBeVisible();

    await alice.page.reload();
    await expect(alice.gameOver).toContainText('Bob wins!');
    await alice.playAgainButton.click();
    await expect(bob.question).toBeVisible();
});

test('starting without any decks says why, and can be fixed', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    await alice.createGame('Friday night');
    const deck = alice.page.locator('.tabulator-row').filter({ has: alice.page.locator('.fa-check') });
    await alice.page.getByRole('button', { name: 'Clear Expansions' }).click();
    await expect(deck).toHaveCount(1);
    await deck.click();

    await alice.startButton.click();
    await expect(alice.page.getByRole('alert')).toContainText('at least one deck');
    await alice.page.locator('.tabulator-row').first().click();
    await alice.startButton.click();
    await expect(alice.round).toHaveText('Round 1');
});
