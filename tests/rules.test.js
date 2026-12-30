// Tests for the game rules, played by calling them. No server or browser needed.
const test = require('node:test');
const assert = require('node:assert');
const hashmap = require('../hashmap-2.0.4/hashmap');
const { createRules, countBlanks, threeHOURS } = require('../server/rules');

const ann = { game: 'friday', playerName: 'ann' };
const bob = { game: 'friday', playerName: 'bob' };
const cat = { game: 'friday', playerName: 'cat' };

// One deck called Test. Cards are not shuffled, so questions come up in this order and Ann, who joins first,
// holds answers 0 to 9
function rulesWith({ questions = Array(5).fill('I like ______.'), answers = 100, clock = { time: 1000 } } = {}) {
    const pack = (cards, colour) => {
        const deckInfo = new hashmap.HashMap();
        deckInfo.set(`Test (${colour})`, { startIndex: 0, endIndex: cards.length - 1, tags: '' });
        return { deck: cards, deckInfo };
    };
    const activity = [];
    const rules = createRules({
        allCards: [pack(Array.from({ length: answers }, (_, i) => 'answer ' + i), 'white'), pack(questions, 'black')],
        broadcastChange: ({ lastActivity }, player) => activity.push(player + ' ' + lastActivity),
        shuffle: cards => cards,
        now: () => clock.time
    });
    return { rules, activity };
}

// Ann and Bob, in round 1
function startGame(options) {
    const game = rulesWith(options);
    game.rules.createGame(ann);
    game.rules.joinGame(ann);
    game.rules.joinGame(bob);
    game.round = game.rules.createRound(ann, 0, 'Test');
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

test('a question is replaced when more than half of the active players reject it', () => {
    const { rules } = rulesWith({ questions: ['First ______.', 'Second ______ and ______.', 'Third ______.'] });
    const dan = { game: 'friday', playerName: 'dan' };
    rules.createGame(ann);
    for (const player of [ann, bob, cat, dan]) rules.joinGame(player);
    rules.createRound(ann, 0, 'Test');

    // Two of four is not more than half, and rejecting twice counts once
    rules.rejectQuestion(ann, 1);
    rules.rejectQuestion(ann, 1);
    const half = rules.rejectQuestion(bob, 1);
    assert.deepStrictEqual(half.rejection, { count: 2, needed: 3, allowed: true, haveRejected: true });
    assert.strictEqual(half.question, 'First ______.');

    const swapped = rules.rejectQuestion(cat, 1);
    assert.strictEqual(swapped.question, 'Second ______ and ______.');
    assert.deepStrictEqual([swapped.questionBlankCount, swapped.roundCount], [2, 1]);
    assert.deepStrictEqual(swapped.rejection, { count: 0, needed: 3, allowed: true, haveRejected: false });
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
    rules.joinGame(cat);
    assert.strictEqual(rules.rejectQuestion(cat, 1), null, 'cat is waiting for the next round');

    answerWithFirstCard(rules, ann);
    answerWithFirstCard(rules, bob);
    assert.strictEqual(rules.rejectQuestion(ann, 1), null);

    const last = startGame({ questions: ['Only ______.'] }).rules;
    assert.strictEqual(last.getRound(ann).rejection.allowed, false);
    assert.strictEqual(last.rejectQuestion(ann, 1), null);
});

test('a player who goes away no longer counts against a rejection', () => {
    const { rules } = startGame();
    rules.rejectQuestion(ann, 1);
    rules.setActive(bob, false);

    assert.strictEqual(rules.getRound(ann).questionNumber, 2);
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
