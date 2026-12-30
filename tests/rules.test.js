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
    assert.deepStrictEqual(rules.getRound(cat).rejection, { count: 1, needed: 2, allowed: true, haveRejected: false });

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
