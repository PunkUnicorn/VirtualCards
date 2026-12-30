const { test, expect } = require('./support/game');

const questions = Array.from({ length: 8 }, (_, i) => `Question ${i} is ______.`);

// Alice, Bob and Cat, in round 2
async function startGameOfThree({ startGame, newPlayer }) {
    const { alice, bob } = await startGame();
    const cat = await newPlayer('Cat');
    await cat.joinGame(await alice.page.locator('#txtGameLink').inputValue());
    await expect(cat.waitingMessage).toBeVisible();
    await answer(alice, bob);
    await vote(alice, bob);
    await nextRound(alice, bob);
    for (const player of [alice, bob, cat]) await expect(player.round).toHaveText('Round 2');
    return { alice, bob, cat };
}

async function answer(...players) {
    for (const player of players) {
        await player.pickCards(1);
        await expect(player.answersArea).toBeVisible();
    }
}

async function vote(...players) {
    for (const player of players) await player.voteButtons.first().click();
}

async function nextRound(...players) {
    for (const player of players) await player.nextRoundButton.click();
}

async function leave(player) {
    const link = player.page.url();
    await player.page.goto('about:blank');
    return () => player.page.goto(link);
}

test.describe('leaving the page', () => {
    // Long enough for the pages to load on a busy computer
    test.use({ questions, serverEnv: { SECONDS_UNTIL_AWAY: '4' } });

    test('the others can vote without someone who left, who can come back in time to answer', async ({ startGame, newPlayer }) => {
        const { alice, bob, cat } = await startGameOfThree({ startGame, newPlayer });
        const comeBack = await leave(alice);
        await answer(bob, cat);
        for (const player of [bob, cat]) await expect(player.voteButtons).toHaveCount(2);
        await expect(bob.scoreboardRow('Alice')).toContainText('Away');

        await comeBack();
        await expect(bob.voteButtons).toHaveCount(0);
        await answer(alice);
        for (const player of [alice, bob, cat]) await expect(player.voteButtons).toHaveCount(3);
    });

    test('the next round starts without someone who left, and has them in it if they come back', async ({ startGame, newPlayer }) => {
        const { alice, bob, cat } = await startGameOfThree({ startGame, newPlayer });
        await answer(alice, bob, cat);
        await vote(alice, bob, cat);
        await expect(cat.nextRoundButton).toBeVisible();
        const comeBack = await leave(alice);
        await nextRound(bob, cat);
        for (const player of [bob, cat]) await expect(player.round).toHaveText('Round 3');

        await answer(bob, cat);
        await vote(bob);
        await expect(cat.scoreboardRow('Bob')).toContainText('Voted');
        await comeBack();
        await expect(alice.waitingMessage).toBeVisible();
        await expect(alice.returnButton).toBeHidden();
        await vote(cat);
        await nextRound(bob, cat);
        for (const player of [alice, bob, cat]) await expect(player.round).toHaveText('Round 4');
        await expect(alice.waitingMessage).toBeHidden();
        await answer(alice);
    });

    test('reloading the page, or staying on it, does not count as leaving', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        await alice.page.reload();
        await bob.page.waitForTimeout(7000);
        for (const name of ['Alice', 'Bob']) await expect(bob.scoreboardRow(name)).not.toContainText('Away');
        await expect(alice.returnButton).toBeHidden();
    });
});

test.describe('staying on the page without playing', () => {
    test.use({ questions, serverEnv: { SECONDS_UNTIL_CARRY_ON: '4' } });

    test('those waiting are offered a button to carry on, and one click brings the other back', async ({ startGame, newPlayer }) => {
        const { alice, bob, cat } = await startGameOfThree({ startGame, newPlayer });
        await answer(bob);
        await answer(cat);
        await expect(bob.carryOnNotice).toBeHidden(); // not straight away
        for (const player of [bob, cat]) await expect(player.carryOnNotice).toContainText('Still waiting for Alice');
        await expect(alice.carryOnNotice).toBeHidden();

        await bob.carryOnButton.click();
        for (const player of [bob, cat]) {
            await expect(player.carryOnNotice).toBeHidden();
            await expect(player.voteButtons).toHaveCount(2);
        }
        await alice.returnButton.click();
        await expect(alice.returnButton).toBeHidden();
        await answer(alice);
        for (const player of [alice, bob, cat]) await expect(player.voteButtons).toHaveCount(3);
    });
});
