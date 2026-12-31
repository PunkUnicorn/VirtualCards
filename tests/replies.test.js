// Pins down the replies the pages depend on, including the odd ones. See "What has to stay the same" in
// docs/refactoring/server-split.md. If one of these fails, check what the pages do with the reply.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { get, startServer, signedPlayer } = require('./support/server');

const ANN = signedPlayer('ann');
const BOB = signedPlayer('bob');
const CAT = signedPlayer('cat');
const DAVE = 'why are you doing that dave';

const as = player => 'Game=friday&Player=' + player;
const asJson = async reply => JSON.parse((await reply).body);

// A server whose decks hold only this question, and 60 answers each
function startServerAsking(t, question, env = {}) {
    return startServer(t, {
        args: ['-r', path.join(__dirname, 'support/fixture-decks.js')],
        env: { TEST_QUESTIONS: JSON.stringify(Array(10).fill(question)), ...env }
    });
}

// Ann and Bob, in round 1
async function startGame(t, question = 'I like ______.') {
    const port = await startServerAsking(t, question);
    await get(port, '/CreateGame?' + as(ANN));
    await get(port, '/JoinGame?' + as(ANN));
    await get(port, '/JoinGame?' + as(BOB));
    const round = await asJson(get(port, '/CreateRound?Current=0&Decks=CaHUkMain&' + as(ANN)));
    return { port, round };
}

const submit = (port, player, cards) =>
    get(port, '/SubmitAnswer?' + as(player) + '&Cards=' + encodeURIComponent(JSON.stringify(cards)));

test('lobby replies', async t => {
    const port = await startServerAsking(t, 'I like ______.');

    const decks = await get(port, '/GetDeckList');
    assert.strictEqual(decks.type, 'application/json');
    assert.deepStrictEqual(JSON.parse(decks.body).find(deck => deck.title === 'CaHUkMain'),
        { selected: true, tags: 'country, UK', title: 'CaHUkMain' });

    // The lobby creates the game when the reply names a different one
    const missing = await get(port, '/JoinGame?' + as(ANN));
    assert.deepStrictEqual(missing, { status: 200, type: 'text/plain', body: '{"game":"WTF!!!1"}' });
    assert.strictEqual((await get(port, '/JoinGame?Game=friday&Player=ann_1')).body,
        "I'm sorry Dave I can't let you do that");

    const { createdOn, ...created } = await asJson(get(port, '/CreateGame?' + as(ANN)));
    assert.strictEqual(typeof createdOn, 'number');
    assert.deepStrictEqual({ game: created.game, list: created.list, creator: created.creator, roundCount: created.roundCount },
        { game: 'friday', list: [], creator: ANN, roundCount: 0 }); // the creator has not joined yet
    assert.strictEqual((await get(port, '/CreateGame')).body, '{"game":"WTF!!"}');

    // The lobby asks for another name when it sees nameTaken
    assert.strictEqual((await get(port, '/CreateGame?' + as(BOB))).body, '{"game":"WTF!!","nameTaken":true}');

    assert.deepStrictEqual(await asJson(get(port, '/JoinGame?' + as(ANN))),
        { game: 'friday', creator: ANN, list: [ANN], roundCount: 0 });
    assert.deepStrictEqual((await asJson(get(port, '/JoinGame?' + as(BOB)))).list, [ANN, BOB]);
    assert.deepStrictEqual((await asJson(get(port, '/JoinGame?' + as(BOB)))).list, [ANN, BOB]); // joining twice
});

test('/Players lists everyone and what they last did, or nothing for an unknown game', async t => {
    const { port } = await startGame(t);

    const players = await asJson(get(port, '/Players?' + as(ANN)));
    assert.deepStrictEqual([players.game, players.roundCount, players.list], ['friday', 1, [ANN, BOB]]);
    const { lastActivityOn, ...activity } = players.activity[0];
    assert.strictEqual(typeof lastActivityOn, 'number');
    assert.deepStrictEqual(activity, { score: 0, isActive: true, lastActivity: 'Joined' });

    assert.strictEqual((await get(port, '/Players?Game=nope&Player=' + ANN)).body, '');
    assert.strictEqual((await get(port, '/Players')).body, '');
});

test('the round as a player sees it', async t => {
    const { port, round } = await startGame(t);

    const { createdOn, heldCards, ...rest } = round;
    assert.strictEqual(typeof createdOn, 'number');
    assert.strictEqual(heldCards.length, 10);
    assert.deepStrictEqual(rest, {
        isDiscardRound: false,
        question: 'I like ______.',
        questionBlankCount: 1,
        questionNumber: 1,
        rejection: { count: 0, needed: 2, latest: null, allowed: true, haveRejected: false },
        players: { list: [ANN, BOB], submitted: [], voted: [false, false], readyForNextRound: [false, false] },
        game: 'friday',
        roundCount: 1,
        haveSubmitted: false,
        canVoteYet: false,
        haveVoted: false,
        votedFor: null,
        isActive: true,
        isReturning: false,
        holdUp: null,
        haveScores: false,
        scores: [],
        isLastRound: false,
        finalScores: null,
        readyForNextRound: false
    });

    // The game page sends /CreateRound as a POST, and the lobby as a GET
    for (const method of ['GET', 'POST']) {
        const again = await get(port, '/CreateRound?Current=0&' + as(ANN), method);
        assert.strictEqual(again.type, 'text/plain');
        assert.strictEqual(again.body, DAVE, 'round 1 has not been voted on');
    }
    assert.deepStrictEqual(await asJson(get(port, '/UpdateRound?' + as(ANN))), round);
});

test('a full round', async t => {
    const { port, round } = await startGame(t);
    const annsCard = round.heldCards[0];
    const bobsCard = (await asJson(get(port, '/UpdateRound?' + as(BOB)))).heldCards[0];

    assert.strictEqual((await submit(port, ANN, [])).body, '', 'too few cards');
    assert.strictEqual((await submit(port, ANN, ['a', 'b'])).body, '', 'too many cards');

    const answered = await asJson(submit(port, ANN, [annsCard]));
    assert.deepStrictEqual([answered.haveSubmitted, answered.canVoteYet], [true, false]);
    assert.deepStrictEqual(answered.players.submitted, [[annsCard]]);
    assert.strictEqual(answered.heldCards.length, 10);
    assert.ok(!answered.heldCards.includes(annsCard));
    assert.strictEqual((await asJson(submit(port, BOB, [bobsCard]))).canVoteYet, true);

    const vote = await get(port, '/SubmitVote?Vote=1&' + as(ANN));
    assert.deepStrictEqual(vote,
        { status: 200, type: 'text/plain', body: '{ yes: "You voted", boomshanka:"well done" }' });
    assert.strictEqual((await get(port, '/SubmitVote?Vote=9&' + as(ANN))).body, '');
    await get(port, '/SubmitVote?Vote=1&' + as(BOB));

    const voted = await asJson(get(port, '/UpdateRound?' + as(ANN)));
    assert.deepStrictEqual([voted.haveVoted, voted.votedFor, voted.haveScores, voted.scores], [true, 1, true, [0, 2]]);

    assert.strictEqual((await asJson(get(port, '/NextRound?Current=1&' + as(ANN)))).readyForNextRound, false);
    assert.strictEqual((await get(port, '/CreateRound?Current=1&' + as(ANN), 'POST')).body, DAVE); // Bob is not ready
    assert.strictEqual((await asJson(get(port, '/NextRound?Current=1&' + as(BOB)))).readyForNextRound, true);

    // Both pages ask for the next round. Only the first makes one
    assert.strictEqual((await asJson(get(port, '/CreateRound?Current=1&' + as(ANN), 'POST'))).roundCount, 2);
    assert.strictEqual((await get(port, '/CreateRound?Current=1&' + as(BOB), 'POST')).body, DAVE);
    const next = await asJson(get(port, '/UpdateRound?' + as(BOB)));
    assert.deepStrictEqual([next.roundCount, next.haveSubmitted, next.haveVoted], [2, false, false]);
    assert.deepStrictEqual((await asJson(get(port, '/Players?' + as(ANN)))).activity.map(a => a.score), [0, 2]);
});

test('/VoteToDiscard and /Discard', async t => {
    const { port, round } = await startGame(t);
    const discard = (player, cards) =>
        get(port, '/Discard?' + as(player) + '&Cards=' + encodeURIComponent(JSON.stringify(cards)));

    assert.strictEqual((await discard(ANN, [])).body, '', 'refused in a normal round');
    assert.strictEqual((await get(port, '/VoteToDiscard?Vote=true&' + as(CAT))).body, '');
    assert.strictEqual((await get(port, '/VoteToDiscard')).body, '');

    // The same reply as /Players
    const voted = await asJson(get(port, '/VoteToDiscard?Vote=true&' + as(ANN)));
    assert.deepStrictEqual([voted.list, voted.discardVotes], [[ANN, BOB], { players: [ANN], needed: 1, latest: ANN }]);

    for (const player of [ANN, BOB]) {
        await get(port, '/SubmitVote?Vote=0&' + as(player));
        await get(port, '/NextRound?Current=1&' + as(player));
    }
    assert.strictEqual((await asJson(get(port, '/CreateRound?Current=1&' + as(ANN), 'POST'))).isDiscardRound, true);

    const after = await asJson(discard(ANN, round.heldCards.slice(0, 2)));
    assert.deepStrictEqual([after.roundCount, after.haveSubmitted], [2, true]);
    assert.deepStrictEqual(after.heldCards.slice(2), round.heldCards.slice(2));
    assert.strictEqual((await asJson(discard(BOB, []))).roundCount, 3);
});

test('/RejectQuestion swaps the question when both players want to', async t => {
    const { port } = await startGame(t);
    const reject = (player, question) => get(port, '/RejectQuestion?' + as(player) + '&Question=' + question);

    assert.strictEqual((await asJson(reject(ANN, 1))).questionNumber, 1);
    const swapped = await asJson(reject(BOB, 1));
    assert.deepStrictEqual([swapped.questionNumber, swapped.roundCount], [2, 1]);

    // Too late, about nothing, or from nobody in the game
    assert.deepStrictEqual(await reject(ANN, 1), { status: 200, type: undefined, body: '' });
    assert.strictEqual((await get(port, '/RejectQuestion?' + as(ANN))).body, '');
    assert.strictEqual((await reject(CAT, 2)).body, '');
    assert.strictEqual((await get(port, '/RejectQuestion')).body, '');
    assert.strictEqual((await get(port, '/SubmitAnswer?Question=1&Cards=["a"]&' + as(ANN))).body, '');
});

test('/Active stops a player being waited for', async t => {
    const { port, round } = await startGame(t);

    const away = await asJson(get(port, '/Active?Active=false&' + as(BOB)));
    assert.deepStrictEqual([away.isActive, away.players.readyForNextRound], [false, [false, true]]);
    assert.strictEqual((await asJson(submit(port, ANN, [round.heldCards[0]]))).canVoteYet, true);
    assert.strictEqual((await asJson(get(port, '/Active?Active=1&' + as(BOB)))).isActive, true);
});

test('someone joining late gets a hand, and nobody waits for them this round', async t => {
    const { port } = await startGame(t);

    assert.deepStrictEqual((await asJson(get(port, '/JoinGame?' + as(CAT)))).list, [ANN, BOB, CAT]);

    const round = await asJson(get(port, '/UpdateRound?' + as(CAT)));
    assert.strictEqual(round.heldCards.length, 10);
    assert.deepStrictEqual(round.players.list, [ANN, BOB]);
});

test('unknown games and players', async t => {
    const { port } = await startGame(t);
    const nowhere = 'Game=nope&Player=' + ANN;

    for (const route of ['/UpdateRound', '/NextRound', '/Active', '/PlayRoundUi']) {
        assert.strictEqual((await get(port, route + '?' + nowhere)).body, 'error', route); // exact word
        assert.strictEqual((await get(port, route + '?' + as(CAT))).body, 'error', route);
        assert.strictEqual((await get(port, route)).body, '', route);
    }
    assert.strictEqual((await get(port, '/CreateRound?Current=0&' + nowhere)).body, DAVE);
    assert.strictEqual((await get(port, '/CreateRound')).body, '');
    assert.strictEqual((await submit(port, CAT, ['x'])).body, '');
    assert.strictEqual((await get(port, '/SubmitVote?Vote=0&' + as(CAT))).body, '');
});

test('/PlayRoundUi and / send the pages', async t => {
    const { port } = await startGame(t);

    const table = await get(port, '/PlayRoundUi?' + as(ANN));
    assert.strictEqual(table.type, 'text/html');
    assert.strictEqual(table.body, (await get(port, '/VirtualCards.html')).body);
    assert.strictEqual((await get(port, '/')).body, (await get(port, '/index.html')).body);
});

test('/DumpGames and /DumpPlayer', async t => {
    const { port } = await startGame(t);

    assert.strictEqual((await get(port, '/DumpGames')).body, '"friday"');
    assert.strictEqual((await get(port, '/DumpGames?Game=friday')).body,
        'friday, rounds:1, players:' + JSON.stringify([ANN, BOB]));
    assert.strictEqual((await get(port, '/DumpPlayer?Player=' + ANN)).body, '["friday"]');
    assert.strictEqual((await get(port, '/DumpPlayer')).body, '');
});

test('/Auto stays open and says who did what', async t => {
    const { port } = await startGame(t);

    const stream = await new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port, path: '/Auto?Active=true&' + as(ANN), agent: false }, resolve);
        req.on('error', reject);
        t.after(() => req.destroy());
    });
    assert.strictEqual(stream.headers['content-type'], 'text/event-stream');

    let received = '';
    stream.setEncoding('utf8');
    const event = new Promise(resolve => stream.on('data', text => {
        received += text;
        if (/data:.*\n\n/.test(received)) resolve();
    }));
    await get(port, '/SubmitVote?Vote=0&' + as(BOB));
    await event;

    assert.match(received, /^\nid:1\ndata:/);
    const { lastActivityOn, ...data } = JSON.parse(received.match(/data:(.*)\n\n/)[1]);
    assert.deepStrictEqual(data, { score: 0, isActive: true, lastActivity: 'Voted', player: BOB });
});

test('/CustomCards replies, including to bad input', async t => {
    const port = await startServerAsking(t, 'I like ______.');
    await get(port, '/CreateGame?' + as(ANN));
    await get(port, '/JoinGame?' + as(ANN));
    const send = (player, body) => get(port, '/CustomCards?' + as(player), 'POST', body);
    const cards = JSON.stringify({ questions: ['Dave?'], answers: ['café ☕', 'crisps'] });

    assert.strictEqual((await send(ANN, cards)).body, '{"questions":1,"answers":2}');
    assert.match(JSON.parse((await send(ANN, JSON.stringify({ answers: ['x'.repeat(201)] }))).body).problem, /too long/);
    assert.match(JSON.parse((await send(ANN, 'x'.repeat(600 * 1024))).body).problem, /too many/);
    for (const [player, body] of [[ANN, ''], [ANN, '{'], [BOB, cards], ['ann_1', cards]]) {
        assert.deepStrictEqual(await send(player, body), { status: 200, type: undefined, body: '' });
    }

    // The refused ones left the first cards alone
    const round = await asJson(get(port, '/CreateRound?Current=0&Decks=CaHUkMain&' + as(ANN)));
    assert.ok(round.heldCards.includes('café ☕') && round.heldCards.includes('crisps'), String(round.heldCards));
    assert.strictEqual((await send(ANN, cards)).body, '');
});

test('a page that asks for live updates has to keep answering, or its player is away', async t => {
    const port = await startServerAsking(t, 'I like ______.', { SECONDS_UNTIL_AWAY: '1' });
    for (const route of ['/CreateGame', '/JoinGame']) await get(port, route + '?' + as(ANN));
    await get(port, '/JoinGame?' + as(BOB)); // Bob never opens the game page
    await get(port, '/CreateRound?Current=0&Decks=CaHUkMain&' + as(ANN));

    // Like a page that has lost its signal: still connected as far as the server can tell
    const req = http.get({ host: '127.0.0.1', port, path: '/Auto?Active=true&' + as(ANN), agent: false }, res => res.resume());
    req.on('error', () => {});
    t.after(() => req.destroy());

    const isActive = async () => (await asJson(get(port, '/Players?' + as(ANN)))).activity.map(player => player.isActive);
    for (let i = 0; i < 10; i++) {
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.strictEqual((await get(port, '/StillHere?' + as(ANN))).body, '');
    }
    assert.deepStrictEqual(await isActive(), [true, false]);

    await new Promise(resolve => setTimeout(resolve, 1500));
    assert.deepStrictEqual(await isActive(), [false, false]);
    await get(port, '/StillHere?' + as(ANN));
    assert.deepStrictEqual(await isActive(), [true, false]);
});

test('/StillHere and /CarryOn reply to bad input', async t => {
    const { port } = await startGame(t);
    for (const request of ['/StillHere', '/StillHere?' + as(CAT), '/CarryOn', '/CarryOn?' + as(ANN), '/CarryOn?' + as(CAT),
        '/CarryOn?Step=1-1-answer&Without=nonsense&' + as(ANN), '/CarryOn?Step=1-1-answer&Without=[null]&' + as(ANN)]) {
        assert.deepStrictEqual(await get(port, request), { status: 200, type: undefined, body: '' }, request);
    }
});
