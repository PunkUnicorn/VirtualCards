const { test, expect } = require('./support/game');

// The creator chooses in the lobby whether players can reject questions and vote to discard, and how many have to
// agree. Both start ticked, and need half the players.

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

test('each vote needs half the players if the creator changes nothing', async ({ newPlayer }) => {
    const [alice, bob] = await startWith(newPlayer, async alice => {
        for (const choice of [alice.rejectNeeds, alice.discardNeeds]) {
            await expect(choice.locator('option:checked')).toHaveText('If half the players agree');
        }
    });
    await expect(bob.rejectButton).toContainText('1 vote needed');
    await expect(bob.discardVoteButton).toContainText('1 vote needed');

    const rejected = await bob.question.textContent();
    await alice.rejectButton.click();
    await expect(bob.question).not.toHaveText(rejected);
    await alice.discardVoteButton.click();
    await expect(bob.discardVoteButton).toContainText('discard round next');
});

test('rejecting question cards can need everyone', async ({ newPlayer }) => {
    for (const player of await startWith(newPlayer, alice => alice.rejectNeeds.selectOption('Unanimous'))) {
        await expect(player.rejectButton).toContainText('2 votes needed');
        await expect(player.discardVoteButton).toContainText('1 vote needed');
    }
});

test('voting to discard answer cards can need everyone', async ({ newPlayer }) => {
    const [alice, bob] = await startWith(newPlayer, alice => alice.discardNeeds.selectOption('Unanimous'));
    await expect(bob.rejectButton).toContainText('1 vote needed');
    await expect(bob.discardVoteButton).toContainText('2 votes needed');

    await alice.discardVoteButton.click();
    await expect(bob.discardNotice).toContainText('1 more vote needed');
    await bob.discardTooButton.click();
    await expect(alice.discardNotice).toContainText('Discard round next');
});

test('how many have to agree cannot be chosen for a vote that is turned off', async ({ newPlayer }) => {
    await startWith(newPlayer, async alice => {
        await rejectBox(alice).uncheck();
        await expect(alice.rejectNeeds).toBeDisabled();
        await expect(alice.discardNeeds).toBeEnabled();
        await rejectBox(alice).check();
        await expect(alice.rejectNeeds).toBeEnabled();
    });
});
