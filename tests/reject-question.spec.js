const { test, expect, hold } = require('./support/game');

// Players can swap a black card they don't like. These games need everyone to agree, so that one vote of two is not
// enough. Games that need half are in game-options.spec.js.

test.use({ rejectNeeds: 'Unanimous' });

test.describe('one blank', () => {
    test.use({ questions: ['Why ______?', 'Who is ______?', 'Where is ______?', 'When is ______?'] });

    test('the card changes when both players reject it, even if one has answered', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        const rejected = await alice.question.textContent();
        const hand = await alice.hand.allTextContents();
        await alice.pickCards(1);
        await expect(alice.answers).toHaveCount(1);

        await bob.rejectButton.click();
        for (const player of [alice, bob]) await expect(player.rejectButton).toContainText('1 more needed');
        await expect(bob.rejectButton).toHaveText(/^\s*Voted to reject question card \(1 more needed\)$/);
        await expect(bob.rejectButton).toBeDisabled();
        await expect(bob.question).toHaveText(rejected);

        await alice.rejectButton.click();
        for (const player of [alice, bob]) {
            await expect(player.question).toBeVisible();
            await expect(player.question).not.toHaveText(rejected);
            await expect(player.round).toHaveText('Round 1');
            await expect(player.rejectButton).toHaveText(/^\s*Vote to reject question card \(2 votes needed\)$/);
        }
        await expect(alice.hand).toHaveText(hand); // Alice has her card back

        // The new card is playable, and can't be rejected once everyone has answered
        const [card] = await alice.pickCards(1);
        await bob.pickCards(1);
        for (const player of [alice, bob]) {
            await expect(player.voteButtons).toHaveCount(2);
            await expect(player.rejectButton).toBeHidden();
        }
        await alice.voteFor(card);
        await bob.voteFor(card);
        await expect(alice.answerWith(card).locator('.fa-star')).toHaveCount(2);
    });

    test('someone joining during the round can reject the card, and plays the new one', async ({ startGame, newPlayer }) => {
        const { alice, bob } = await startGame();
        const rejected = await alice.question.textContent();
        await alice.rejectButton.click();
        await bob.pickCards(1);

        const cat = await newPlayer('Cat');
        await cat.joinGame(await alice.page.locator('#txtGameLink').inputValue());
        await expect(cat.waitingMessage).toBeVisible();
        await expect(cat.rejectButton).toContainText('2 more needed');
        await cat.rejectButton.click();
        await expect(bob.rejectButton).toContainText('1 more needed');
        await bob.rejectButton.click();

        const players = [alice, bob, cat];
        for (const player of players) {
            await expect(player.question).not.toHaveText(rejected);
            await expect(player.question).toBeVisible();
            await expect(player.rejectButton).toHaveText(/^\s*Vote to reject question card \(3 votes needed\)$/);
            for (const name of ['Alice', 'Bob', 'Cat']) await expect(player.scoreboardRow(name)).toContainText('New card');
        }
        await expect(cat.waitingMessage).toBeHidden();
        await expect(cat.nextRoundButton).toBeHidden();

        // Cat plays the rest of the round like everyone else
        const [card] = await cat.pickCards(1);
        await alice.pickCards(1);
        await expect(alice.voteButtons).toHaveCount(0);
        await bob.pickCards(1);
        for (const player of players) await expect(player.voteButtons).toHaveCount(3);
        for (const player of players) await player.voteFor(card);
        await expect(cat.answerWith(card).locator('.fa-star')).toHaveCount(3);
        for (const player of players) await player.nextRoundButton.click();
        for (const player of players) await expect(player.round).toHaveText('Round 2');
    });

    test('the count goes up when people join', async ({ startGame, newPlayer }) => {
        const { alice } = await startGame();
        await alice.rejectButton.click();
        await expect(alice.rejectButton).toContainText('1 more needed');

        const link = await alice.page.locator('#txtGameLink').inputValue();
        for (const name of ['Cat', 'Dan']) {
            const player = await newPlayer(name);
            await player.joinGame(link);
            await expect(alice.scoreboardRow(name)).toBeVisible();
        }
        await expect(alice.rejectButton).toContainText('3 more needed');
    });

    test('a message says who voted to reject the card, and lets the others join in', async ({ startGame, newPlayer }) => {
        const { alice, bob } = await startGame();
        const link = await alice.page.locator('#txtGameLink').inputValue();
        const [cat, dan] = [await newPlayer('Cat'), await newPlayer('Dan')];
        for (const player of [cat, dan]) {
            await player.joinGame(link);
            await expect(player.waitingMessage).toBeVisible();
        }
        const players = [alice, bob, cat, dan];
        for (const player of players) await expect(player.rejectNotice).toBeHidden();

        // Notes each time the thumb starts to twisle. One twisle is several animations, so count the first spin only
        await dan.page.evaluate(() => {
            window.twisles = 0;
            document.querySelector('#rejectNotice').addEventListener('animationstart', event => {
                if (event.elapsedTime === 0 && event.target.getAnimations()[0]?.currentTime < 150) window.twisles++;
            });
        });
        const rejected = await alice.question.textContent();
        await alice.rejectButton.click();
        for (const player of [bob, cat, dan]) {
            await expect(player.rejectNotice).toContainText('Alice voted to reject this question');
            await expect(player.rejectNotice).toContainText('3 more votes needed');
        }
        await expect(alice.rejectNotice).toBeHidden(); // she has voted
        await expect.poll(() => dan.page.evaluate(() => window.twisles)).toBe(1);

        // Drawing the page again without a new vote leaves the thumb alone
        const refreshed = dan.page.waitForResponse(response => new URL(response.url()).pathname === '/Players');
        await dan.page.getByRole('button', { name: 'Refresh' }).last().click();
        await refreshed;
        expect(await dan.page.evaluate(() => window.twisles)).toBe(1);

        await bob.rejectTooButton.click();
        await expect(dan.rejectNotice).toContainText('Bob voted to reject this question');
        await expect(dan.rejectNotice).toContainText('2 more votes needed');
        await expect.poll(() => dan.page.evaluate(() => window.twisles)).toBe(2);
        await expect(bob.rejectNotice).toBeHidden();
        await expect(bob.question).toHaveText(rejected);

        await cat.rejectTooButton.click();
        await expect(dan.rejectNotice).toContainText('1 more vote needed');
        await dan.rejectTooButton.click();
        for (const player of players) {
            await expect(player.question).not.toHaveText(rejected);
            await expect(player.rejectNotice).toBeHidden();
        }
    });

    test('the message goes away once everyone has answered', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        await alice.rejectButton.click();
        await bob.pickCards(1);
        await expect(bob.rejectNotice).toContainText('Alice voted'); // Bob can still agree to a new card
        await alice.pickCards(1);
        await expect(bob.voteButtons).toHaveCount(2);
        await expect(bob.rejectNotice).toBeHidden();
    });

    test('an answer sent just as the card is rejected is not used for the next card', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        await alice.rejectButton.click();
        await expect(bob.rejectButton).toContainText('1 more needed');

        const release = await hold(alice, '/SubmitAnswer');
        await alice.pickCards(1);
        const rejected = await bob.question.textContent();
        await bob.rejectButton.click();
        await expect(bob.question).not.toHaveText(rejected);
        release();

        await expect(alice.question).toHaveText(await bob.question.textContent());
        await expect(alice.question).toBeVisible();
        const [card] = await alice.pickCards(1);
        await expect(alice.answerWith(card)).toBeVisible();
    });
});

test.describe('two blanks', () => {
    test.use({ questions: ['First ______ then ______.', 'Not only ______ but also ______.'] });

    test('cards picked for a rejected card are unpicked', async ({ startGame }) => {
        const { alice, bob } = await startGame();
        const [card] = await alice.pickCards(1);
        await expect(alice.question).toContainText(card);

        await bob.rejectButton.click();
        await expect(alice.rejectButton).toContainText('1 more needed');
        await expect(alice.question).toContainText(card);
        await alice.rejectButton.click();

        await expect(alice.question).toHaveText(/______.*______/);
        const cards = await alice.pickCards(2);
        await expect(alice.answerWith(cards[0])).toHaveText(new RegExp(cards.join('.*')));
    });

    test('cards picked early in a round stay picked when a late reply arrives', async ({ startGame }) => {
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
