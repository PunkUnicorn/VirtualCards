// Tests for the game rules, played by calling them. No server or browser needed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const hashmap = require('../hashmap-2.0.4/hashmap');
const { createRules, countBlanks, threeHOURS, PRIZES, LAST_PRIZE } = require('../server/rules');

const ann = { game: 'friday', playerName: 'ann' };
const bob = { game: 'friday', playerName: 'bob' };
const cat = { game: 'friday', playerName: 'cat' };

// One deck called Test. Cards are not shuffled, so questions come up in this order and Ann, who joins first,
// holds answers 0 to 9
function rulesWith({ questions = Array(5).fill('I like ______.'), answers = 100, clock = { time: 1000 }, shuffle = cards => cards } = {}) {
    const pack = (cards, colour) => {
        const deckInfo = new hashmap.HashMap();
        deckInfo.set(`Test (${colour})`, { startIndex: 0, endIndex: cards.length - 1, tags: '' });
        return { deck: cards, deckInfo };
    };
    const activity = [];
    const rules = createRules({
        allCards: [pack(Array.from({ length: answers }, (_, i) => 'answer ' + i), 'white'), pack(questions, 'black')],
        broadcastChange: ({ lastActivity }, player) => activity.push(player + ' ' + lastActivity),
        shuffle,
        now: () => clock.time
    });
    return { rules, activity };
}

// Ann and Bob, in round 1. `choices` are the creator's, from the lobby
function startGame(options, choices) {
    const game = rulesWith(options);
    game.rules.createGame(ann);
    game.rules.joinGame(ann);
    game.rules.joinGame(bob);
    game.round = game.rules.createRound(ann, 0, 'Test', choices);
    return game;
}

function answerWithFirstCard(rules, player) {
    const { heldCards } = rules.getRound(player);
    return rules.submitAnswer(player, [heldCards[0]]);
}

const scores = rules => rules.getPlayers('friday').activity.map(player => player.score);

test('how many cards a question needs', () => {
    const expected = {
        '______ is a slippery slope that leads to ______.': 2,
        'What is that smell?': 1,
        'Pick two cards.': 2,
        'Make a haiku with three cards.': 3,
        'Tell us everything.': -1, // no number, so any number of cards
        'Play any cards.': -1,
        'Play any two cards.': 2, // a number beats "any"
        'What are the two best cards in your hand?': 2,
        'What are any of the cards in your hand?': -1
    };
    for (const [question, count] of Object.entries(expected)) {
        assert.strictEqual(countBlanks(question), count, question);
    }
});

test('only the creator can start the game, and everyone is dealt ten cards', () => {
    const { rules } = rulesWith();
    rules.createGame(ann);
    rules.joinGame(ann);
    rules.joinGame(bob);

    assert.strictEqual(rules.createRound(bob, 0, 'Test'), null);
    assert.strictEqual(rules.getRound(ann), null);

    assert.strictEqual(rules.createRound(ann, 0, 'Test').roundCount, 1);
    const hands = [ann, bob].flatMap(player => rules.getRound(player).heldCards);
    assert.strictEqual(new Set(hands).size, 20, 'no card is dealt twice');
});

test('a game with no decks chosen does not start', () => {
    const { rules } = rulesWith();
    rules.createGame(ann);
    rules.joinGame(ann);

    assert.strictEqual(rules.createRound(ann, 0, ''), null);
});

test('an answer needs the right number of cards, which are replaced', () => {
    const { rules } = startGame({ questions: ['______ and ______.'] });

    assert.strictEqual(rules.submitAnswer(ann, ['answer 0']), null);
    assert.strictEqual(rules.submitAnswer(ann, ['answer 0', 'answer 1', 'answer 2']), null);

    const round = rules.submitAnswer(ann, ['answer 0', 'answer 1']);
    assert.deepStrictEqual(round.players.submitted, [['answer 0', 'answer 1']]);
    assert.strictEqual(round.heldCards.length, 10);
    assert.ok(!round.heldCards.includes('answer 0') && !round.heldCards.includes('answer 1'));
});

test('an "any number" question takes any number of cards except none', () => {
    const { rules } = startGame({ questions: ['Tell us everything.'] });

    assert.strictEqual(rules.submitAnswer(ann, []), null);
    assert.ok(rules.submitAnswer(ann, ['answer 0', 'answer 1', 'answer 2']));
});

test('voting opens when everyone active has answered', () => {
    const { rules } = startGame();

    assert.strictEqual(answerWithFirstCard(rules, ann).canVoteYet, false);
    assert.strictEqual(answerWithFirstCard(rules, bob).canVoteYet, true);
});

test('a player who is away is not waited for', () => {
    const { rules } = startGame();
    rules.setActive(bob, false);

    assert.strictEqual(answerWithFirstCard(rules, ann).canVoteYet, true);
    rules.submitVote(ann, 0);
    rules.readyForNextRound(ann, 1);
    assert.strictEqual(rules.createRound(ann, 1).roundCount, 2);
});

test('scores count once, when the next round is created', () => {
    const { rules } = startGame();
    rules.submitVote(ann, 1);
    rules.submitVote(bob, 1);

    assert.deepStrictEqual(rules.getRound(ann).scores, [0, 2]);
    assert.deepStrictEqual(scores(rules), [0, 0]);

    rules.readyForNextRound(ann, 1);
    rules.readyForNextRound(bob, 1);
    rules.createRound(ann, 1);
    rules.createRound(bob, 1);
    assert.deepStrictEqual(scores(rules), [0, 2]);
});

test('a vote must be for someone in the game', () => {
    const { rules } = startGame();

    for (const vote of [2, -1, '0', null, 0.5]) assert.strictEqual(rules.submitVote(ann, vote), false, String(vote));
    assert.strictEqual(rules.submitVote(cat, 0), false);
    assert.strictEqual(rules.submitVote(ann, 0), true);
});

test('the next round waits for everyone, and is only created once', () => {
    const { rules } = startGame();
    rules.submitVote(ann, 0);
    rules.submitVote(bob, 0);

    rules.readyForNextRound(ann, 1);
    assert.strictEqual(rules.createRound(ann, 1), null);

    rules.readyForNextRound(bob, 1);
    const round = rules.createRound(ann, 1);
    assert.deepStrictEqual([round.roundCount, round.haveVoted, round.players.submitted], [2, false, []]);

    assert.strictEqual(rules.createRound(bob, 1), null);
    assert.strictEqual(rules.getRound(bob).roundCount, 2);
});

test('a question is replaced when half of the active players reject it, if the creator chose that', () => {
    const { rules } = rulesWith({ questions: ['First ______.', 'Second ______ and ______.', 'Third ______.'] });
    const dan = { game: 'friday', playerName: 'dan' };
    rules.createGame(ann);
    for (const player of [ann, bob, cat, dan]) rules.joinGame(player);
    rules.createRound(ann, 0, 'Test', { rejectNeeds: 'half' });

    // Two of four is half, and rejecting twice counts once
    rules.rejectQuestion(ann, 1);
    const one = rules.rejectQuestion(ann, 1);
    assert.deepStrictEqual(one.rejection, { count: 1, needed: 2, latest: 'ann', allowed: true, haveRejected: true });
    assert.strictEqual(one.question, 'First ______.');

    const swapped = rules.rejectQuestion(bob, 1);
    assert.strictEqual(swapped.question, 'Second ______ and ______.');
    assert.deepStrictEqual([swapped.questionBlankCount, swapped.roundCount], [2, 1]);
    assert.deepStrictEqual(swapped.rejection, { count: 0, needed: 2, latest: null, allowed: true, haveRejected: false });
});

test('the creator chooses how many votes each kind needs, separately', () => {
    const needed = (choices, playerCount) => {
        const { rules } = rulesWith();
        rules.createGame(ann);
        const players = Array.from({ length: playerCount }, (_, i) => ({ game: 'friday', playerName: i ? 'player' + i : 'ann' }));
        players.forEach(player => rules.joinGame(player));
        const { rejection } = rules.createRound(ann, 0, 'Test', choices);
        return [rejection.needed, rules.getPlayers('friday').discardVotes.needed];
    };
    for (const [players, half] of [[1, 1], [2, 1], [3, 2], [4, 2], [5, 3]]) {
        assert.deepStrictEqual(needed(undefined, players), [players, half], players + ' players');
        assert.deepStrictEqual(needed({ rejectNeeds: 'half' }, players), [half, half], players + ' players');
        assert.deepStrictEqual(needed({ discardNeeds: 'everyone' }, players), [players, players], players + ' players');
    }
});

test('a vote that needs everyone waits only for active players', () => {
    const { rules } = startGame({}, { discardNeeds: 'everyone' });
    rules.joinGame(cat);
    rules.setActive(cat, true);
    for (const player of [ann, bob]) {
        rules.voteToDiscard(player, true);
        assert.strictEqual(rules.rejectQuestion(player, 1).questionNumber, 1);
    }
    assert.deepStrictEqual(rules.getPlayers('friday').discardVotes, { players: ['ann', 'bob'], needed: 3, latest: 'bob' });

    rules.setActive(cat, false);
    assert.strictEqual(rules.getRound(ann).questionNumber, 2);
    assert.strictEqual(finishRound(rules, 1, [ann, bob]).isDiscardRound, true);
});

test('rejecting a question gives back the cards already played on it', () => {
    const { rules } = startGame({ questions: ['______ and ______.', 'Next ______.', 'Last ______.'] });
    const { heldCards } = rules.getRound(ann);
    const answered = rules.submitAnswer(ann, ['answer 3', 'answer 1']);
    assert.notDeepStrictEqual(answered.heldCards, heldCards);

    rules.rejectQuestion(ann, 1);
    rules.rejectQuestion(bob, 1);
    const round = rules.getRound(ann);
    assert.deepStrictEqual([round.heldCards, round.haveSubmitted, round.players.submitted], [heldCards, false, []]);
});

test("the creator's own cards can be rejected, drawn as the replacement and given back", () => {
    const { rules } = rulesWith({ questions: [] });
    rules.createGame(ann);
    rules.joinGame(ann);
    rules.joinGame(bob);
    rules.setCustomCards(ann, { questions: ['Our first ______.', 'Our second ______.'], answers: ['our answer'] });

    const round = rules.createRound(ann, 0, 'Test');
    assert.strictEqual(round.question, 'Our first ______.');
    assert.ok(round.heldCards.includes('our answer'));
    assert.ok(!rules.submitAnswer(ann, ['our answer']).heldCards.includes('our answer'));

    rules.rejectQuestion(ann, 1);
    assert.strictEqual(rules.rejectQuestion(bob, 1).question, 'Our second ______.');
    assert.deepStrictEqual(rules.getRound(ann).heldCards, round.heldCards);
});

test('clicks meant for a rejected question do not count for the next one', () => {
    const { rules } = startGame();
    rules.rejectQuestion(ann, 1);
    rules.rejectQuestion(bob, 1);

    assert.strictEqual(rules.rejectQuestion(ann, 1), null);
    assert.strictEqual(rules.submitAnswer(ann, ['answer 0'], 1), null);
    assert.ok(rules.submitAnswer(ann, ['answer 0'], 2));
});

test('a question cannot be rejected once everyone has answered, or if it is the last', () => {
    const { rules } = startGame({ questions: ['One ______.', 'Two ______.'] });
    answerWithFirstCard(rules, ann);
    answerWithFirstCard(rules, bob);
    assert.strictEqual(rules.rejectQuestion(ann, 1), null);

    const last = startGame({ questions: ['Only ______.'] }).rules;
    assert.strictEqual(last.getRound(ann).rejection.allowed, false);
    assert.strictEqual(last.rejectQuestion(ann, 1), null);
});

test('someone who joins during a round can reject its question, and plays the new one', () => {
    const { rules } = startGame({ questions: ['One ______.', 'Two ______.', 'Three ______.'] });
    rules.rejectQuestion(ann, 1);
    answerWithFirstCard(rules, bob);
    rules.joinGame(cat);
    rules.readyForNextRound(cat, 1);
    assert.deepStrictEqual(rules.getRound(cat).rejection, { count: 1, needed: 3, latest: 'ann', allowed: true, haveRejected: false });

    rules.rejectQuestion(bob, 1);
    const round = rules.rejectQuestion(cat, 1);
    assert.deepStrictEqual([round.question, round.roundCount, round.isActive], ['Two ______.', 1, true]);
    assert.deepStrictEqual(round.players.list, ['ann', 'bob', 'cat']);
    assert.deepStrictEqual(round.players.readyForNextRound, [false, false, false]);
    assert.deepStrictEqual(rules.getPlayers('friday').activity.map(player => player.lastActivity),
        ['New card', 'New card', 'New card']);

    // Everyone, including Cat, is now waited for
    answerWithFirstCard(rules, ann);
    assert.strictEqual(answerWithFirstCard(rules, bob).canVoteYet, false);
    assert.strictEqual(answerWithFirstCard(rules, cat).canVoteYet, true);
});

test('a player who goes away no longer counts against a rejection', () => {
    const { rules } = startGame();
    rules.rejectQuestion(ann, 1);
    rules.setActive(bob, false);

    assert.strictEqual(rules.getRound(ann).questionNumber, 2);
});

test('the latest player to reject a question is one who is still playing', () => {
    const { rules } = startGame();
    for (const playerName of ['cat', 'dan', 'eve', 'fay']) rules.joinGame({ game: 'friday', playerName });
    rules.rejectQuestion(bob, 1);
    rules.rejectQuestion(ann, 1);
    assert.strictEqual(rules.getRound(cat).rejection.latest, 'ann');

    rules.setActive(ann, false);
    assert.strictEqual(rules.getRound(cat).rejection.latest, 'bob');
});

test('someone joining late gets a hand, and is waited for from the next round', () => {
    const { rules } = startGame();

    assert.deepStrictEqual(rules.joinGame(cat).list, ['ann', 'bob', 'cat']);
    assert.strictEqual(rules.getRound(cat).heldCards.length, 10);

    for (const player of [ann, bob]) {
        rules.submitVote(player, 0);
        rules.readyForNextRound(player, 1);
    }
    assert.deepStrictEqual(rules.createRound(ann, 1).players.list, ['ann', 'bob', 'cat']);
});

test('everyone is told what each player does', () => {
    const { rules, activity } = startGame();
    answerWithFirstCard(rules, ann);
    rules.submitVote(bob, 0);
    rules.setActive(bob, false);
    rules.joinGame(cat);

    assert.deepStrictEqual(activity,
        ['ann Joined', 'bob Joined', 'ann Answered', 'bob Voted', 'bob Away', 'cat Paws']);
});

test('a name in use cannot be given to another game', () => {
    const clock = { time: 1000 };
    const { rules } = startGame({ clock });
    assert.strictEqual(rules.createGame(ann), null, 'not even by its creator, once it has started');
    assert.strictEqual(rules.createGame(bob), null);
    assert.deepStrictEqual(rules.getGameNames(), ['friday']);
    assert.strictEqual(rules.getRound(ann).roundCount, 1, 'the game in progress carries on');

    clock.time += threeHOURS + 1;
    rules.purgeOldGames();
    assert.ok(rules.createGame(bob), 'the name is free once the old game is removed');
});

test('a creator can go back to a game they have not started', () => {
    const { rules } = rulesWith();
    const game = rules.createGame(ann);
    assert.strictEqual(rules.createGame(ann), game);
    assert.strictEqual(rules.createGame(bob), null);
    assert.deepStrictEqual(rules.getGameNames(), ['friday']);
});

test('a game nobody joined is removed too, so it does not keep its name', () => {
    const clock = { time: 1000 };
    const { rules } = rulesWith({ clock });
    rules.createGame(ann);
    clock.time += threeHOURS + 1;
    rules.purgeOldGames();
    assert.deepStrictEqual(rules.getGameNames(), []);
});

test('games nobody has touched for three hours are removed', () => {
    const clock = { time: 1000 };
    const { rules } = startGame({ clock });
    const saturday = { game: 'saturday', playerName: 'ann' };
    rules.createGame(saturday);

    clock.time += threeHOURS;
    rules.joinGame(saturday);
    rules.purgeOldGames();
    assert.deepStrictEqual(rules.getGameNames(), ['friday', 'saturday'], 'exactly three hours is not long enough');

    clock.time += 1;
    rules.purgeOldGames();
    assert.deepStrictEqual(rules.getGameNames(), ['saturday']);
    assert.strictEqual(rules.getRound(ann), null);
    assert.ok(rules.joinGame(saturday), 'the other game still works');
});

test('an old game can be removed after a newer one already has been', () => {
    const clock = { time: 1000 };
    const { rules } = startGame({ clock });
    const saturday = { game: 'saturday', playerName: 'cat' };
    rules.createGame(saturday);
    rules.joinGame(saturday);

    // Saturday goes quiet while Friday plays on, then Friday goes quiet too
    clock.time += threeHOURS + 1;
    rules.joinGame(ann);
    rules.purgeOldGames();
    assert.deepStrictEqual(rules.getGameNames(), ['friday']);

    clock.time += threeHOURS + 1;
    rules.purgeOldGames();
    assert.deepStrictEqual(rules.getGameNames(), []);
});

// Ann and Bob in round 2, which is a discard round. One of two players is enough votes
function startDiscardRound(options) {
    const game = startGame(options);
    game.rules.voteToDiscard(ann, true);
    finishRound(game.rules, 1, [ann, bob]);
    return game;
}

function finishRound(rules, roundCount, players) {
    for (const player of players) {
        rules.submitVote(player, 0);
        rules.readyForNextRound(player, roundCount);
    }
    return rules.createRound(players[0], roundCount);
}

test('the next round is a discard round if half of the active players vote for it', () => {
    const dan = { game: 'friday', playerName: 'dan' };
    const eve = { game: 'friday', playerName: 'eve' };
    const everyone = [ann, bob, cat, dan, eve];
    const start = () => {
        const { rules } = rulesWith();
        rules.createGame(ann);
        everyone.forEach(player => rules.joinGame(player));
        rules.createRound(ann, 0, 'Test');
        return rules;
    };

    const tooFew = start();
    tooFew.voteToDiscard(ann, true);
    assert.deepStrictEqual(tooFew.voteToDiscard(bob, true).discardVotes, { players: ['ann', 'bob'], needed: 3, latest: 'bob' });
    assert.strictEqual(finishRound(tooFew, 1, everyone).isDiscardRound, false);
    assert.strictEqual(tooFew.getPlayers('friday').discardVotes.players.length, 2, 'votes last until there is a discard round');

    // With one player away, two of four is exactly half
    const enough = start();
    enough.voteToDiscard(ann, true);
    enough.voteToDiscard(bob, true);
    assert.strictEqual(enough.setActive(eve, false).isDiscardRound, false, 'this round carries on');
    const round = finishRound(enough, 1, [ann, bob, cat, dan]);
    assert.deepStrictEqual([round.isDiscardRound, round.question, round.roundCount], [true, 'Discard these cards:', 2]);
    assert.deepStrictEqual(enough.getPlayers('friday').discardVotes.players, []);
});

test('the latest discard vote is the last one that still counts', () => {
    const { rules } = startGame();
    const latest = () => rules.getPlayers('friday').discardVotes.latest;
    assert.strictEqual(latest(), null);

    rules.voteToDiscard(bob, true);
    rules.voteToDiscard(ann, true);
    assert.strictEqual(latest(), 'ann', 'in the order they voted, not the order they joined');
    rules.voteToDiscard(ann, false);
    assert.strictEqual(latest(), 'bob');
    rules.voteToDiscard(ann, true);
    rules.setActive(ann, false);
    assert.strictEqual(latest(), 'bob', 'Ann is away');
});

test('a discard vote can be taken back, and does not hide what the player last did', () => {
    const { rules, activity } = startGame();
    answerWithFirstCard(rules, ann);

    assert.strictEqual(rules.voteToDiscard(ann, true).activity[0].lastActivity, 'Answered');
    assert.strictEqual(activity.at(-1), 'ann DiscardVote');
    assert.deepStrictEqual(rules.voteToDiscard(ann, false).discardVotes.players, []);
    assert.strictEqual(rules.voteToDiscard(cat, true), null, 'not in the game');
    assert.strictEqual(finishRound(rules, 1, [ann, bob]).isDiscardRound, false);
});

test('in a discard round players swap any number of cards or none, then a normal round starts', () => {
    const { rules } = startDiscardRound({ questions: ['First ______.', 'Second ______.'] });
    assert.strictEqual(rules.submitAnswer(ann, ['answer 0']), null);
    assert.strictEqual(rules.submitVote(ann, 0), false);
    assert.strictEqual(rules.voteToDiscard(ann, true), null);

    const before = rules.getRound(ann).heldCards;
    const waiting = rules.discard(ann, before.slice(0, 3));
    assert.deepStrictEqual([waiting.roundCount, waiting.haveSubmitted, waiting.haveScores], [2, true, false]);
    assert.deepStrictEqual(waiting.heldCards.slice(3), before.slice(3));
    assert.ok(before.slice(0, 3).every(card => !waiting.heldCards.includes(card)));
    assert.strictEqual(rules.discard(ann, before.slice(3)), null, 'only once');

    const bobsCards = rules.getRound(bob).heldCards;
    const next = rules.discard(bob, []);
    assert.deepStrictEqual([next.roundCount, next.isDiscardRound, next.question], [3, false, 'Second ______.']);
    assert.deepStrictEqual(next.heldCards, bobsCards);
    assert.deepStrictEqual(scores(rules), [2, 0], 'round 1 was only counted once');
    assert.strictEqual(rules.discard(ann, []), null, 'not in a normal round');
});

test('a discard round does not wait for a player who goes away', () => {
    const { rules } = startDiscardRound();
    rules.discard(ann, []);
    assert.strictEqual(rules.setActive(bob, false).roundCount, 3);
});

test('someone who joins during a discard round takes part in it', () => {
    const { rules } = startDiscardRound();
    rules.discard(ann, []);
    rules.joinGame(cat);
    assert.deepStrictEqual(rules.getRound(cat).players.list, ['ann', 'bob', 'cat']);
    assert.strictEqual(rules.discard(bob, []).roundCount, 2, 'Cat has not finished');

    const next = rules.discard(cat, ['answer 0']);
    assert.deepStrictEqual([next.roundCount, next.isActive], [3, true]);
});

test('a discard round with everybody away carries on when somebody comes back', () => {
    const { rules } = startDiscardRound();
    rules.setActive(ann, false);
    assert.strictEqual(rules.setActive(bob, false).roundCount, 2);
    rules.setActive(ann, true);
    assert.strictEqual(rules.discard(ann, []).roundCount, 3);
});

test('there is no discard round after the last question', () => {
    const { rules } = startGame({ questions: ['Only ______.'] });
    assert.strictEqual(rules.getPlayers('friday').allowDiscardVote, false);
    assert.strictEqual(rules.voteToDiscard(ann, true), null);
});

test('the game ends after the last question, counting its votes once', () => {
    const { rules, activity } = startGame({ questions: ['One ______.', 'Two ______.'] });
    rules.joinGame(cat);
    assert.deepStrictEqual([rules.getRound(ann).isLastRound, rules.getRound(ann).finalScores], [false, null]);
    assert.strictEqual(finishRound(rules, 1, [ann, bob]).isLastRound, true);

    const expected = [
        { player: 'ann', score: 5, isWinner: true, prize: null },
        { player: 'bob', score: 0, isWinner: false, prize: 'heart' },
        { player: 'cat', score: 0, isWinner: false, prize: 'hippo' }
    ];
    assert.deepStrictEqual(finishRound(rules, 2, [ann, bob, cat]).finalScores, expected);
    assert.strictEqual(activity.at(-1), 'ann GameOver');

    // Every player's page asks for the next round, and nothing else changes the result
    rules.createRound(bob, 2);
    assert.strictEqual(rules.submitVote(bob, 1), false);
    assert.strictEqual(answerWithFirstCard(rules, bob), null);
    rules.setActive(cat, false);
    assert.strictEqual(rules.setActive(cat, true).isReturning, false);
    assert.deepStrictEqual(rules.getRound(cat).finalScores, expected);
    assert.strictEqual(activity.filter(entry => entry.endsWith('GameOver')).length, 1);
});

test('a tie has several winners', () => {
    const { rules } = startGame({ questions: ['Only ______.'] });
    rules.submitVote(ann, 1);
    rules.submitVote(bob, 0);
    [ann, bob].forEach(player => rules.readyForNextRound(player, 1));
    assert.deepStrictEqual(rules.createRound(ann, 1).finalScores.map(entry => entry.isWinner), [true, true]);
});

test('everyone who did not win gets a different random prize, and keeps it', () => {
    const { rules } = startGame({ questions: ['Only ______.'], answers: 300, shuffle: cards => cards.reverse() });
    finishRound(rules, 1, [ann, bob]);
    const prizes = () => rules.getRound(ann).finalScores.map(entry => entry.prize);
    assert.deepStrictEqual(prizes(), [null, PRIZES.at(-1)]);

    // People who join now get one too
    for (let i = 1; i < PRIZES.length; i++) rules.joinGame({ game: 'friday', playerName: 'player' + i });
    assert.strictEqual(prizes()[1], PRIZES.at(-1));
    assert.strictEqual(new Set(prizes().slice(1)).size, PRIZES.length);
});

test('the lowest scorers share the last prize if there are more players than prizes', () => {
    const { rules } = rulesWith({ questions: ['Only ______.'], answers: 500 });
    rules.createGame(ann);
    const players = Array.from({ length: PRIZES.length + 4 }, (_, i) => ({ game: 'friday', playerName: 'player' + i }));
    [ann, ...players].forEach(player => rules.joinGame(player));
    rules.createRound(ann, 0, 'Test');

    // Most votes for the last to join, and one each for the three before, so that prizes don't go in the order they joined
    const last = players.length;
    [ann, ...players].forEach((player, i) => {
        rules.submitVote(player, i < 3 ? last - 1 - i : last);
        rules.readyForNextRound(player, 1);
    });
    const finalScores = rules.createRound(ann, 1).finalScores;

    assert.deepStrictEqual(finalScores.map(entry => entry.prize), [null, ...PRIZES, ...Array(4).fill(LAST_PRIZE)]);
    assert.deepStrictEqual(finalScores.slice(1, 4).map(entry => entry.score), [1, 1, 1]);
    assert.ok(finalScores.slice(-4).every(entry => entry.score == 0));
});

test('every prize has a picture', () => {
    const page = {};
    const script = fs.readFileSync(path.join(__dirname, '../javascripts/prizeIcons.js'), 'utf8');
    vm.runInNewContext(script, page);
    assert.deepStrictEqual(Object.keys(page.prizeIcons), [...PRIZES, LAST_PRIZE]);
    for (const prize of [...PRIZES, LAST_PRIZE]) assert.match(page.makePrizeHtml(prize), /<path d="M/);
});

test('the game ends if the player who goes away was the last not ready', () => {
    const { rules } = startGame({ questions: ['Only ______.'] });
    [ann, bob].forEach(player => rules.submitVote(player, 0));
    rules.readyForNextRound(ann, 1);
    assert.strictEqual(rules.setActive(bob, false).finalScores[0].score, 2);
});

test('playing again keeps the players, decks, custom cards and options, and starts everything else afresh', () => {
    let shuffles = 0;
    const { rules, activity } = rulesWith({ questions: ['One ______.'], shuffle: cards => { shuffles++; return cards; } });
    rules.createGame(ann);
    [ann, bob].forEach(player => rules.joinGame(player));
    rules.setCustomCards(ann, { answers: ['a caravan'] });
    rules.createRound(ann, 0, 'Test', { allowReject: false, discardNeeds: 'everyone' });
    assert.strictEqual(rules.playAgain(ann), null, 'the game is not over');

    answerWithFirstCard(rules, ann);
    finishRound(rules, 1, [ann, bob]);
    rules.joinGame(cat);
    rules.setActive(bob, false);
    const shufflesBefore = shuffles;

    const round = rules.playAgain(bob);
    assert.ok(shuffles > shufflesBefore);
    assert.deepStrictEqual([round.roundCount, round.question, round.finalScores, round.isActive], [1, 'One ______.', null, true]);
    assert.deepStrictEqual([round.haveSubmitted, round.haveVoted, round.players.list], [false, false, ['ann', 'bob', 'cat']]);
    assert.deepStrictEqual(scores(rules), [0, 0, 0]);
    assert.strictEqual(activity.at(-1), 'bob New game');
    const { allowReject, discardNeeds, selectedDecks } = rules.findGame('friday');
    assert.deepStrictEqual([allowReject, discardNeeds, selectedDecks], [false, 'everyone', ['Test']]);

    const hands = [ann, bob, cat].flatMap(player => rules.getRound(player).heldCards);
    assert.strictEqual(new Set(hands).size, 30);
    assert.ok(hands.includes('a caravan'));
    assert.strictEqual(rules.playAgain(ann), null, 'somebody else has just clicked');
});

test('a game does not start without enough cards, and the creator can choose again', () => {
    const start = (options, custom = {}) => {
        const { rules } = rulesWith(options);
        rules.createGame(ann);
        [ann, bob].forEach(player => rules.joinGame(player));
        rules.setCustomCards(ann, custom);
        return { rules, round: rules.createRound(ann, 0, 'Test') };
    };
    // Ten to hold, and as many as a question takes to play
    const questions = ['One ______.', '______ and ______.'];
    const { rules, round } = start({ questions, answers: 23 });
    assert.match(round.problem, /23 answer cards, but 2 players need at least 24/);
    assert.strictEqual(rules.hasStarted(ann), false);
    assert.strictEqual(rules.findGame('friday').selectedDecks, null);

    assert.strictEqual(start({ questions, answers: 24 }).round.roundCount, 1);
    assert.strictEqual(start({ questions, answers: 23 }, { answers: ['a caravan'] }).round.roundCount, 1);
    assert.match(start({ questions: [] }).round.problem, /no question cards/);
});

test('cards nobody holds are used again when the pile runs out', () => {
    const { rules } = startDiscardRound({ answers: 32 });
    rules.discard(ann, rules.getRound(ann).heldCards); // uses 30
    rules.discard(bob, rules.getRound(bob).heldCards); // needs 10 more

    const hands = [ann, bob].flatMap(player => rules.getRound(player).heldCards);
    assert.ok(hands.every(card => typeof card === 'string'), 'no empty cards');
    assert.strictEqual(new Set(hands).size, 20, 'nobody holds the same card');
});

// Ann and Bob start with only just enough answers, then more join than there are cards for
function startCrowdedGame({ latecomers, ...options }) {
    const { rules } = startGame({ answers: 22, ...options });
    const late = Array.from({ length: latecomers }, (_, i) => ({ game: 'friday', playerName: 'late' + i }));
    late.forEach(player => rules.joinGame(player));
    return { rules, players: [ann, bob, ...late] };
}

function checkHands(rules, players) {
    for (const player of players) {
        const { heldCards } = rules.getRound(player);
        assert.ok(heldCards.every(card => typeof card === 'string'), player.playerName + ' has no empty cards');
        assert.strictEqual(new Set(heldCards).size, 10, player.playerName + ' has ten different cards');
    }
}

test('more copies of the cards are shuffled in when too many players join', () => {
    // 80 cards from a deck of 22, so a second copy is not enough either
    const { rules, players } = startCrowdedGame({ latecomers: 6 });
    checkHands(rules, players);
});

test('nobody is dealt a second copy while there are cards that nobody holds', () => {
    const { rules, players } = startCrowdedGame({ latecomers: 1, answers: 30 });
    const hands = players.flatMap(player => rules.getRound(player).heldCards);
    assert.strictEqual(new Set(hands).size, 30);
});

test('nobody ends up with two of the same card after playing, discarding or a rejected question', () => {
    // Shuffled, and repeated, because which copies turn up is random
    for (let i = 0; i < 50; i++) {
        const { rules, players } = startCrowdedGame({ latecomers: 3, answers: 24, questions: ['______ and ______.', 'Two ______.', 'Three ______.'] });
        const before = rules.getRound(ann).heldCards;
        rules.submitAnswer(ann, before.slice(0, 2));
        checkHands(rules, players);

        players.forEach(player => rules.setActive(player, true));
        players.forEach(player => rules.rejectQuestion(player, 1));
        assert.strictEqual(rules.getRound(ann).question, 'Two ______.');
        assert.deepStrictEqual(rules.getRound(ann).heldCards, before, 'Ann gets her cards back');

        players.forEach(player => rules.voteToDiscard(player, true));
        players.forEach(player => answerWithFirstCard(rules, player));
        finishRound(rules, 1, players);
        assert.strictEqual(rules.getRound(ann).isDiscardRound, true);
        players.forEach(player => rules.discard(player, rules.getRound(player).heldCards));
        checkHands(rules, players);
    }
});

test('playing again after too many joined deals everyone a full hand', () => {
    const { rules, players } = startCrowdedGame({ latecomers: 3, questions: ['One ______.'] });
    finishRound(rules, 1, [ann, bob]);
    assert.strictEqual(rules.playAgain(ann).roundCount, 1);
    checkHands(rules, players);
});

test('two players can play the same card, and the vote goes to the one voted for', () => {
    const { rules, players } = startCrowdedGame({ latecomers: 1 });
    const cat = players[2];
    finishRound(rules, 1, [ann, bob]);
    rules.setActive(cat, true);

    const shared = rules.getRound(cat).heldCards.find(card => rules.getRound(ann).heldCards.includes(card));
    assert.ok(shared, 'Ann and the latecomer hold the same card');
    const before = scores(rules);
    rules.submitAnswer(ann, [shared]);
    rules.submitAnswer(cat, [shared]);
    const round = answerWithFirstCard(rules, bob);
    assert.deepStrictEqual([round.players.submitted[0], round.players.submitted[2]], [[shared], [shared]]);
    assert.strictEqual(round.canVoteYet, true);

    players.forEach(player => rules.submitVote(player, 2));
    players.forEach(player => rules.readyForNextRound(player, 2));
    rules.createRound(ann, 2);
    assert.deepStrictEqual(scores(rules).map((score, i) => score - before[i]), [0, 0, 3]);
});

// Ann's game with her own cards, in round 1 with Bob
function startGameWithCustomCards(cards, options) {
    const { rules } = rulesWith(options);
    rules.createGame(ann);
    rules.joinGame(ann);
    rules.joinGame(bob);
    rules.setCustomCards(ann, cards);
    return { rules, round: rules.createRound(ann, 0, 'Test') };
}

test('custom cards are played like any others', () => {
    const { rules, round } = startGameWithCustomCards({ questions: ['Dave hates ___ and ____.'], answers: ['a caravan'] });

    assert.strictEqual(round.question, 'Dave hates ______ and ______.');
    assert.strictEqual(round.questionBlankCount, 2);
    assert.deepStrictEqual(round.heldCards.slice(0, 2), ['a caravan', 'answer 0']);

    const answered = rules.submitAnswer(ann, ['a caravan', 'answer 0']);
    assert.deepStrictEqual(answered.players.submitted, [['a caravan', 'answer 0']]);
    assert.strictEqual(answered.heldCards.length, 10);
    assert.ok(!answered.heldCards.includes('a caravan'), 'a played card is replaced');
});

test('custom cards come up early and no card is lost or repeated', () => {
    const custom = Array.from({ length: 5 }, (_, i) => 'custom ' + i);
    const { rules } = rulesWith({ shuffle: cards => cards.reverse(), answers: 100 });
    rules.createGame(ann);
    rules.joinGame(ann);
    rules.joinGame(bob);
    rules.setCustomCards(ann, { questions: custom, answers: custom });
    rules.createRound(ann, 0, 'Test');
    const pile = rules.findGame('friday');

    // Two hands of ten are dealt first, so five answers are spread through twenty cards
    const isCustom = deckSize => card => Number(card) >= deckSize;
    assert.strictEqual(pile.whiteCards.slice(0, 20).filter(isCustom(100)).length, 5);
    assert.strictEqual(new Set(pile.whiteCards).size, 105);
    assert.strictEqual(pile.whiteCards.length, 105);
    assert.strictEqual(new Set(pile.blackCards).size, 10);
});

test('custom cards stay in the game they were added to', () => {
    const { rules } = startGameWithCustomCards({ answers: ['a caravan'] });
    const saturday = { game: 'saturday', playerName: 'ann' };
    rules.createGame(saturday);
    rules.joinGame(saturday);

    assert.ok(!rules.createRound(saturday, 0, 'Test').heldCards.includes('a caravan'));
});

test('only the creator can add custom cards, and only before the game starts', () => {
    const { rules } = rulesWith();
    const cards = { answers: ['a caravan'] };
    assert.strictEqual(rules.setCustomCards(ann, cards), null, 'no such game');
    rules.createGame(ann);
    rules.joinGame(ann);
    rules.joinGame(bob);

    assert.strictEqual(rules.setCustomCards(bob, cards), null);
    assert.deepStrictEqual(rules.setCustomCards(ann, cards), { questions: [], answers: ['a caravan'] });
    assert.deepStrictEqual(rules.setCustomCards(ann, {}), { questions: [], answers: [] }, 'replaces the ones before');
    assert.ok(!rules.createRound(ann, 0, 'Test').heldCards.includes('a caravan'));
    assert.strictEqual(rules.setCustomCards(ann, cards), null);
});

test('custom cards are tidied, and refused if they could not be played', () => {
    const { rules } = rulesWith();
    rules.createGame(ann);

    assert.deepStrictEqual(rules.setCustomCards(ann, {
        questions: ["(_) is Dave's _______________"],
        answers: ['  a \n caravan ', '', '   ', 'a caravan', 7, null, 'crisps\r']
    }), { questions: ["(______) is Dave's ______"], answers: ['a caravan', 'crisps'] });
    for (const nonsense of [null, 7, 'text', [], { questions: 'text', answers: {} }]) {
        assert.deepStrictEqual(rules.setCustomCards(ann, nonsense), { questions: [], answers: [] });
    }

    const numbered = length => Array.from({ length }, (_, i) => 'card ' + i);
    assert.ok(!rules.setCustomCards(ann, { answers: numbered(200) }).problem);
    assert.match(rules.setCustomCards(ann, { answers: numbered(201) }).problem, /up to 200/);
    assert.match(rules.setCustomCards(ann, { answers: ['x'.repeat(201)] }).problem, /too long/);
    assert.match(rules.setCustomCards(ann, { questions: ['_ '.repeat(11)] }).problem, /up to 10 blanks/);
});

test('a question cannot be rejected in a discard round, or lose its votes to one', () => {
    const { rules } = startDiscardRound();
    const round = rules.getRound(ann);
    assert.deepStrictEqual([round.rejection.allowed, round.questionNumber], [false, null]);
    assert.strictEqual(rules.rejectQuestion(ann, null), null);

    rules.discard(ann, []);
    const next = rules.discard(bob, []);
    assert.strictEqual(next.rejection.allowed, true);
    rules.rejectQuestion(ann, next.questionNumber);
    assert.strictEqual(rules.rejectQuestion(bob, next.questionNumber).roundCount, 3);
});

test('a card given back when its question is rejected is not also dealt from a reused pile', () => {
    // 20 held and 2 spare, so Ann's answer takes the last cards and Bob's needs the pile again
    const { rules } = startGame({ answers: 22, questions: ['Tell us everything.', 'Two ______.'] });
    rules.submitAnswer(ann, ['answer 0', 'answer 1']);
    answerWithFirstCard(rules, bob);
    assert.ok(!rules.getRound(bob).heldCards.includes('answer 0'), 'Ann may still get this back');
});

test('the creator can turn off rejecting questions and voting to discard, separately', () => {
    const start = options => {
        const { rules } = rulesWith();
        rules.createGame(ann);
        [ann, bob].forEach(player => rules.joinGame(player));
        // Only the creator's choice counts, even if someone else asks for the first round
        rules.createRound(bob, 0, 'Test', { allowReject: false, allowDiscardVote: false });
        const round = rules.createRound(ann, 0, 'Test', options);
        rules.createRound(bob, 0, 'Test', { allowReject: false, allowDiscardVote: false });
        return {
            rejectShown: round.rejection.allowed,
            rejectWorks: rules.rejectQuestion(ann, round.questionNumber) !== null,
            voteShown: rules.getPlayers('friday').allowDiscardVote,
            voteWorks: rules.voteToDiscard(ann, true) !== null,
            discardRoundNext: finishRound(rules, 1, [ann, bob]).isDiscardRound
        };
    };
    const expected = (reject, vote) =>
        ({ rejectShown: reject, rejectWorks: reject, voteShown: vote, voteWorks: vote, discardRoundNext: vote });

    assert.deepStrictEqual(start(), expected(true, true));
    assert.deepStrictEqual(start({ allowReject: false }), expected(false, true));
    assert.deepStrictEqual(start({ allowDiscardVote: false }), expected(true, false));
    assert.deepStrictEqual(start({ allowReject: false, allowDiscardVote: false }), expected(false, false));
});

// Ann, Bob and Cat, in round 2
function startGameOfThree(options) {
    const game = startGame(options);
    game.rules.joinGame(cat);
    finishRound(game.rules, 1, [ann, bob]);
    return game;
}

test('someone leaving after they answered does not open voting before everyone else has answered', () => {
    const { rules } = startGameOfThree();
    answerWithFirstCard(rules, ann);
    answerWithFirstCard(rules, bob);
    rules.playerLeft(ann);
    assert.strictEqual(rules.getRound(bob).canVoteYet, false);
    assert.strictEqual(answerWithFirstCard(rules, cat).canVoteYet, true);
});

test('the next round starts when the only player not ready for it goes away', () => {
    const { rules } = startGameOfThree();
    for (const player of [ann, bob, cat]) answerWithFirstCard(rules, player);
    for (const player of [ann, bob, cat]) rules.submitVote(player, 0);
    for (const player of [ann, bob]) rules.readyForNextRound(player, 2);
    assert.strictEqual(rules.createRound(ann, 2), null);

    rules.setActive(cat, false);
    assert.strictEqual(rules.getRound(ann).roundCount, 3);
});

test('opening the page again brings back only those who are away because they left it', () => {
    const { rules, activity } = startGameOfThree();
    rules.playerLeft(ann);
    rules.setActive(bob, false);
    assert.deepStrictEqual([ann, bob].map(player => rules.getRound(player).isActive), [false, false]);

    rules.playerSeen(ann);
    rules.playerSeen(bob);
    assert.deepStrictEqual([ann, bob].map(player => rules.getRound(player).isActive), [true, false]);
    assert.strictEqual(activity.at(-1), 'ann Back');

    // Someone who chose to be away and then leaves still has to choose to come back
    rules.playerLeft(bob);
    rules.playerSeen(bob);
    assert.strictEqual(rules.getRound(bob).isActive, false);
});

test('someone who comes back before any votes can still answer', () => {
    const { rules } = startGameOfThree();
    rules.playerLeft(cat);
    answerWithFirstCard(rules, ann);
    assert.strictEqual(answerWithFirstCard(rules, bob).canVoteYet, true);

    rules.playerSeen(cat);
    assert.strictEqual(rules.getRound(ann).canVoteYet, false);
    assert.strictEqual(answerWithFirstCard(rules, cat).canVoteYet, true);
});

test('someone who comes back after the votes began joins in with the next round', () => {
    const { rules } = startGameOfThree();
    rules.playerLeft(cat);
    for (const player of [ann, bob]) answerWithFirstCard(rules, player);
    rules.submitVote(ann, 1);
    rules.playerSeen(cat);
    const cats = rules.getRound(cat);
    assert.deepStrictEqual([cats.isActive, cats.isReturning], [false, true]);
    assert.strictEqual(rules.getRound(bob).canVoteYet, true, 'voting carries on');

    rules.submitVote(bob, 0);
    assert.strictEqual(rules.setActive(cat, true).isReturning, true, 'asking makes no difference');
    assert.strictEqual(rules.getRound(ann).haveScores, true, 'the scores stay');

    for (const player of [ann, bob]) rules.readyForNextRound(player, 2);
    rules.createRound(ann, 2);
    const next = rules.getRound(cat);
    assert.deepStrictEqual([next.roundCount, next.isActive, next.isReturning], [3, true, false]);
});

test('someone waiting to join in plays now if everybody else leaves', () => {
    const { rules } = startGameOfThree();
    rules.playerLeft(cat);
    for (const player of [ann, bob]) answerWithFirstCard(rules, player);
    rules.submitVote(ann, 1);
    rules.playerSeen(cat);
    rules.playerLeft(ann);
    rules.playerLeft(bob);
    assert.strictEqual(rules.getRound(cat).isActive, true);
});

test('those waiting can carry on without a player, once at least half of them are waiting', () => {
    const clock = { time: 1000 };
    const { rules } = startGameOfThree({ clock });
    const holdUp = player => rules.getRound(player).holdUp;
    answerWithFirstCard(rules, ann);
    assert.strictEqual(holdUp(ann), null, 'two of the three are still choosing');

    clock.time += 5000;
    answerWithFirstCard(rules, bob);
    const { step, ...rest } = holdUp(ann);
    assert.deepStrictEqual(rest, { players: ['cat'], showIn: 30000 });
    assert.strictEqual(holdUp(cat), null, 'it is Cat they are waiting for');
    clock.time += 30000;
    assert.strictEqual(holdUp(bob).showIn, 0);

    assert.strictEqual(rules.carryOnWithout(cat, step, ['cat']), null);
    assert.strictEqual(rules.carryOnWithout(ann, 'an earlier step', ['cat']), null);
    assert.strictEqual(rules.carryOnWithout(ann, step, ['bob']), null, 'Bob has answered');
    assert.strictEqual(rules.carryOnWithout(ann, step, ['bob', 'cat']).canVoteYet, true);
    assert.deepStrictEqual([bob, cat].map(player => rules.getRound(player).isActive), [true, false]);

    // Cat's page is still open, so answering for it does not bring them back
    rules.playerSeen(cat);
    assert.strictEqual(rules.getRound(cat).isActive, false);
});

test('those waiting can carry on without someone at each stage of a round', () => {
    const { rules } = startGameOfThree();
    const waitingFor = () => (rules.getRound(ann).holdUp || { players: [] }).players;
    for (const player of [ann, bob, cat]) answerWithFirstCard(rules, player);
    assert.deepStrictEqual(waitingFor(), []);
    for (const player of [ann, bob]) rules.submitVote(player, 0);
    assert.deepStrictEqual(waitingFor(), ['cat']);
    rules.submitVote(cat, 0);
    assert.deepStrictEqual(waitingFor(), []);
    for (const player of [ann, bob]) rules.readyForNextRound(player, 2);
    assert.deepStrictEqual(waitingFor(), ['cat']);
    assert.strictEqual(rules.carryOnWithout(ann, rules.getRound(ann).holdUp.step, ['cat']).roundCount, 3);
});
