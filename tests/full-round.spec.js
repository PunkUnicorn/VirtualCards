const { test, expect } = require('./support/game');

// Two people meet in the lobby and end up at the same table.
async function startGame(newPlayer) {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');

    const inviteLink = await alice.createGame('Friday night');
    await bob.joinGame(inviteLink);
    await expect(alice.scoreboardRow('Bob')).toBeVisible();

    // Bob is taken to the table by Alice starting the game
    await alice.startButton.click();
    for (const player of [alice, bob]) {
        await expect(player.round).toHaveText('Round 1');
        await expect(player.hand).toHaveCount(10);
        await expect(player.question).toBeVisible();
    }
    await expect(bob.question).toHaveText(await alice.question.textContent());

    return { alice, bob };
}

// The two kinds of question reach the server in different ways, so play a full round of each.
const kinds = [
    {
        name: 'a question with blanks submits itself when the last blank is filled',
        questions: ['First ______ then ______.', 'Not only ______ but also ______.'],
        cardsToPick: 2,
        pressSubmit: false
    },
    {
        name: 'a question that takes any number of cards waits for Submit',
        questions: ['Tell us a story.', 'Make a haiku.'],
        cardsToPick: 3,
        pressSubmit: true
    }
];

for (const { name, questions, cardsToPick, pressSubmit } of kinds) {
    test.describe(name, () => {
        test.use({ questions });

        test('two players finish a round and start the next', async ({ newPlayer }) => {
            const { alice, bob } = await startGame(newPlayer);
            const firstQuestion = await alice.question.textContent();
            expect(questions).toContain(firstQuestion);

            const answer = async player => {
                const cards = await player.pickCards(cardsToPick);
                if (pressSubmit) {
                    await expect(player.question).toContainText(cards[cardsToPick - 1]);
                    await expect(player.answersArea).toBeHidden();
                    await player.submitButton.click();
                }
                return cards;
            };

            // Answering. Alice can't vote until Bob has answered too
            const aliceCards = await answer(alice);
            await expect(alice.status).toHaveText('...waiting for others to answer');
            await expect(alice.answers).toHaveCount(1);
            await expect(alice.voteButtons).toHaveCount(0);

            const bobCards = await answer(bob);
            for (const player of [alice, bob]) {
                await expect(player.answers).toHaveCount(2);
                await expect(player.voteButtons).toHaveCount(2);
                for (const cards of [aliceCards, bobCards]) {
                    // The whole answer is shown, with the cards in the order they were picked
                    await expect(player.answerWith(cards[0])).toHaveText(new RegExp(cards.join('.*')));
                }
            }

            // Voting. The result stays hidden until everyone has voted
            await alice.voteFor(bobCards[0]);
            await expect(alice.voteButtons).toHaveCount(0);
            await expect(alice.nextRoundButton).toBeHidden();
            await bob.voteFor(bobCards[0]);
            for (const player of [alice, bob]) {
                await expect(player.nextRoundButton).toBeVisible();
                await expect(player.answerWith(bobCards[0]).locator('.fa-star')).toHaveCount(2);
                await expect(player.answerWith(aliceCards[0]).locator('.fa-star')).toHaveCount(0);
            }

            // Moving on. The round changes only when both are ready
            await alice.nextRoundButton.click();
            await expect(alice.status).toHaveText('.. waiting for 1 players ..');
            await expect(alice.round).toHaveText('Round 1');
            await bob.nextRoundButton.click();

            for (const [player, played] of [[alice, aliceCards], [bob, bobCards]]) {
                await expect(player.round).toHaveText('Round 2');
                await expect(player.question).toBeVisible();
                await expect(player.question).toHaveText(questions.find(q => q !== firstQuestion));
                await expect(player.score('Alice')).toHaveText('0');
                await expect(player.score('Bob')).toHaveText('2');

                // Played cards were replaced
                await expect(player.hand).toHaveCount(10);
                for (const card of played) {
                    await expect(player.hand.getByText(card, { exact: true })).toHaveCount(0);
                }
            }

            // The new round is playable
            const nextCards = [await answer(alice), await answer(bob)];
            for (const player of [alice, bob]) {
                await expect(player.voteButtons).toHaveCount(2);
                for (const cards of nextCards) {
                    await expect(player.answerWith(cards[0])).toHaveText(new RegExp(cards.join('.*')));
                }
            }
        });
    });
}

test('two players are dealt cards from the real decks', async ({ newPlayer }) => {
    const { alice, bob } = await startGame(newPlayer);

    const cards = [...await alice.hand.allTextContents(), ...await bob.hand.allTextContents()];
    expect(cards.filter(text => text.trim().length > 0)).toHaveLength(20);
});
