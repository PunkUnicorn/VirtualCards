const { test, expect, hold } = require('./support/game');

test.use({ questions: ['I like ______.', 'I hate ______.', 'I want ______.'] });

test('players vote for a discard round, swap cards, and carry on without voting', async ({ startGame }) => {
    const { alice, bob } = await startGame();
    for (const name of ['Reset', 'Discard Selected Cards']) {
        await expect(alice.page.getByRole('button', { name })).toHaveCount(0);
    }

    // Anyone can change their mind, and everyone sees the count
    await expect(alice.discardVoteButton).toHaveText('Vote to discard answer cards (1 vote needed)');
    await alice.discardVoteButton.click();
    await expect(alice.discardVoteButton).toHaveText('Cancel my vote to discard answer cards (discard round next)');
    await expect(bob.discardVoteButton).toHaveText('Vote to discard answer cards (discard round next)');
    await alice.discardVoteButton.click();
    await expect(bob.discardVoteButton).toHaveText('Vote to discard answer cards (1 vote needed)');
    await bob.discardVoteButton.click();
    await expect(alice.discardVoteButton).toContainText('discard round next');

    // The vote does not disturb the round being played
    const [card] = await alice.pickCards(1);
    await bob.pickCards(1);
    for (const player of [alice, bob]) await player.voteFor(card);
    for (const player of [alice, bob]) await player.nextRoundButton.click();

    for (const player of [alice, bob]) {
        await expect(player.round).toHaveText('Round 2');
        await expect(player.question).toHaveText('Discard these cards:');
        await expect(player.finishDiscardButton).toHaveText('Keep all my cards');
        await expect(player.submitButton).toBeHidden();
        await expect(player.discardVoteButton).toBeHidden();
    }

    // Picking cards sends nothing until the button is pressed, and a card can be put back
    const picked = await alice.pickCards(3);
    await expect(alice.finishDiscardButton).toHaveText('Discard 3 cards');
    await alice.hand.getByText(picked[2], { exact: true }).click();
    await expect(alice.finishDiscardButton).toHaveText('Discard 2 cards');
    await expect(alice.question).toContainText(picked[1]);

    // Bob going away and coming back does not lose what Alice has picked
    await bob.page.locator('#btnActivity').click();
    await expect(bob.finishDiscardButton).toBeHidden();
    await bob.page.locator('#btnActivity').click();
    await expect(bob.finishDiscardButton).toBeVisible();
    await expect(alice.finishDiscardButton).toHaveText('Discard 2 cards');

    await alice.finishDiscardButton.click();
    await expect(alice.status).toHaveText('...waiting for others to discard');
    await expect(alice.finishDiscardButton).toBeHidden();
    await expect(alice.nextRoundButton).toBeHidden();
    const bobsCards = await bob.hand.allTextContents();
    await bob.finishDiscardButton.click();

    // Straight on to a normal round
    for (const player of [alice, bob]) {
        await expect(player.round).toHaveText('Round 3');
        await expect(player.question).toHaveText(/^I (like|hate|want) ______\.$/);
        await expect(player.finishDiscardButton).toBeHidden();
        await expect(player.discardVoteButton).toHaveText('Vote to discard answer cards (1 vote needed)');
        await expect(player.score('Alice')).toHaveText('2');
    }
    await expect(alice.hand).toHaveCount(10);
    for (const gone of picked.slice(0, 2)) await expect(alice.hand.getByText(gone, { exact: true })).toHaveCount(0);
    await expect(alice.hand.getByText(picked[2], { exact: true })).toHaveCount(1);
    expect(await bob.hand.allTextContents()).toEqual(bobsCards);

    // It plays as usual
    await alice.pickCards(1);
    await bob.pickCards(1);
    for (const player of [alice, bob]) await expect(player.voteButtons).toHaveCount(2);
});

test('the next round starts when the last player to discard goes away', async ({ startGame }) => {
    const { alice, bob } = await startGame();
    await alice.discardVoteButton.click();
    const [card] = await alice.pickCards(1);
    await bob.pickCards(1);
    for (const player of [alice, bob]) await player.voteFor(card);
    for (const player of [alice, bob]) await player.nextRoundButton.click();

    await alice.finishDiscardButton.click();
    await expect(alice.status).toHaveText('...waiting for others to discard');
    await bob.pickCards(2); // these must not count as answers to the next question
    await bob.page.locator('#btnActivity').click();

    await expect(alice.round).toHaveText('Round 3');
    await expect(bob.round).toHaveText('Round 3');
    await expect(bob.question).toHaveText(/^I (like|hate|want) ______\.$/);
});

test('someone joining during a round can vote for a discard round, and counts towards it', async ({ startGame, newPlayer }) => {
    const { alice, bob } = await startGame();
    const link = await alice.page.locator('#txtGameLink').inputValue();
    await alice.discardVoteButton.click();
    await expect(bob.discardVoteButton).toHaveText('Vote to discard answer cards (discard round next)');

    const cat = await newPlayer('Cat');
    await cat.joinGame(link);
    for (const player of [bob, cat]) await expect(player.discardVoteButton).toHaveText('Vote to discard answer cards (1 more needed)');
    await cat.discardVoteButton.click();
    for (const player of [alice, cat]) {
        await expect(player.discardVoteButton).toHaveText('Cancel my vote to discard answer cards (discard round next)');
    }
});

test('someone joining during a discard round takes part in it', async ({ startGame, newPlayer }) => {
    const { alice, bob } = await startGame();
    const link = await alice.page.locator('#txtGameLink').inputValue();
    await alice.discardVoteButton.click();
    const [card] = await alice.pickCards(1);
    await bob.pickCards(1);
    for (const player of [alice, bob]) await player.voteFor(card);
    for (const player of [alice, bob]) await player.nextRoundButton.click();
    await alice.finishDiscardButton.click();
    await expect(alice.status).toHaveText('...waiting for others to discard');

    const cat = await newPlayer('Cat');
    await cat.joinGame(link);
    await expect(cat.finishDiscardButton).toHaveText('Keep all my cards');
    await expect(cat.nextRoundButton).toBeHidden();
    await bob.finishDiscardButton.click();
    await expect(bob.status).toHaveText('...waiting for others to discard');
    await cat.pickCards(1);
    await cat.finishDiscardButton.click();
    for (const player of [alice, bob, cat]) {
        await expect(player.round).toHaveText('Round 3');
        await expect(player.question).toHaveText(/^I (like|hate|want) ______\.$/);
    }
});

test.describe('two blanks', () => {
    test.use({ questions: ['First ______ then ______.', 'Not only ______ but also ______.'] });

    test('a card picked early in a round stays picked when a late reply arrives', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        for (const player of [alice, bob]) await player.pickCards(2);
        await expect(bob.voteButtons).toHaveCount(2);
        for (const player of [alice, bob]) await player.voteButtons.first().click();

        const release = await hold(bob, '/CreateRound');
        await bob.nextRoundButton.click();
        await expect(alice.scoreboardRow('Bob')).toContainText('Next');
        await alice.nextRoundButton.click();
        await expect(bob.round).toHaveText('Round 2');
        await expect(bob.question).toBeVisible();

        const [card] = await bob.pickCards(1);
        await expect(bob.question).toContainText(card);
        const refreshed = bob.page.waitForResponse(response => new URL(response.url()).pathname === '/UpdateRound');
        release();
        await refreshed;
        await expect(bob.question).toContainText(card);
    });
});
