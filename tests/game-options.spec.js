const { test, expect } = require('./support/game');

// The creator chooses in the lobby whether players can reject questions and vote to discard. Both start ticked.

test.use({ questions: ['Why ______?', 'Who is ______?'] });

const rejectBox = player => player.page.getByLabel('Vote to reject question cards');
const discardBox = player => player.page.getByLabel('Vote to discard answer cards');

async function startWith(newPlayer, choose) {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    await bob.joinGame(await alice.createGame('Friday night'));
    await expect(alice.scoreboardRow('Bob')).toBeVisible();

    await expect(rejectBox(alice)).toBeChecked();
    await expect(discardBox(alice)).toBeChecked();
    await expect(rejectBox(bob)).toBeHidden();
    await expect(discardBox(bob)).toBeHidden();

    await choose(alice);
    await alice.startButton.click();
    for (const player of [alice, bob]) {
        await expect(player.round).toHaveText('Round 1');
        await expect(player.scoreboardRow('Alice')).toBeVisible(); // drawn along with the discard vote button
    }
    return [alice, bob];
}

test('both buttons are there if the creator changes nothing', async ({ newPlayer }) => {
    for (const player of await startWith(newPlayer, async () => {})) {
        await expect(player.rejectButton).toBeVisible();
        await expect(player.discardVoteButton).toBeVisible();
    }
});

test('rejecting question cards can be turned off', async ({ newPlayer }) => {
    for (const player of await startWith(newPlayer, alice => rejectBox(alice).uncheck())) {
        await expect(player.discardVoteButton).toBeVisible();
        await expect(player.rejectButton).toBeHidden();
    }
});

test('voting to discard answer cards can be turned off', async ({ newPlayer }) => {
    for (const player of await startWith(newPlayer, alice => discardBox(alice).uncheck())) {
        await expect(player.rejectButton).toBeVisible();
        await expect(player.discardVoteButton).toBeHidden();
    }
});
