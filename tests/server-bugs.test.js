// Regression tests for bugs in the server. No dependencies: run with
//   node --test tests/server-bugs.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { decoratePage } = require('../server/christmas');
const { APP_FOLDER, get, startServer, signedPlayer } = require('./support/server');

test('/Games lists the games and leaves the server running', async t => {
    const port = await startServer(t);
    await get(port, '/CreateGame?Game=friday&Player=' + signedPlayer('ann'));

    const reply = await get(port, '/Games');

    assert.deepStrictEqual(JSON.parse(reply.body), { games: ['friday'] });
    assert.strictEqual((await get(port, '/GetDeckList')).status, 200);
});

test('files outside the app folder are not served', async t => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'virtualcards-'));
    t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
    const secret = path.join(outside, 'secret.txt');
    fs.writeFileSync(secret, 'top secret');
    const port = await startServer(t);

    const crafted = '/' + path.relative(APP_FOLDER, secret).split(path.sep).join('/');
    assert.ok(crafted.startsWith('/../'), crafted);

    for (const attempt of [crafted, crafted.replace(/\//g, '\\').replace('\\', '/'), '/cards/..' + crafted]) {
        const reply = await get(port, attempt);
        assert.strictEqual(reply.status, 404, attempt);
        assert.ok(!reply.body.includes('top secret'), attempt);
    }
});

test('files the pages use are still served', async t => {
    const port = await startServer(t);

    // Everything the two pages and their stylesheets link to, so a new link that is not public fails here
    const files = new Set(['index.html', 'VirtualCards.html', 'favicon.ico', 'google6d0acb61f1c327bb.html']);
    for (const page of ['index.html', 'VirtualCards.html', 'stylesheets/font-awesome.min.css']) {
        const source = fs.readFileSync(path.join(APP_FOLDER, page), 'utf8');
        for (const [, attribute, css] of source.matchAll(/(?:\ssrc|<link[^>]*\shref)=["']([^"']+)["']|url\(['"]?([^'")]+)/g)) {
            const link = attribute || css;
            if (/^(https?:|data:|\/\/)/.test(link)) continue;
            files.add(path.posix.join(path.posix.dirname(page), link.replace(/[?#].*/, '')));
        }
    }
    assert.ok(files.size > 20, 'found the links in the pages: ' + [...files]);

    for (const file of files) {
        const reply = await get(port, '/' + file);
        assert.strictEqual(reply.status, 200, file);
        const source = fs.readFileSync(path.join(APP_FOLDER, file), 'utf8');
        const expected = file.endsWith('.html') ? decoratePage(source, new Date()) : source;
        assert.strictEqual(reply.body, expected, file);
    }
});

test('files in the app folder that no page uses are not served', async t => {
    const port = await startServer(t);

    for (const file of ['.git/config', '.gitignore', 'server.js', 'server/rules.js', 'server/routes.js', 'SERVER/rules.js',
        'sounds/../server/rules.js', 'server', 'package.json', 'README.md', 'tests/epic.txt',
        'cards/CaHUkMainBlack.txt', 'sounds/../server.js', 'sounds\\..\\server.js', './server.js', '/server.js']) {
        const reply = await get(port, '/' + file);
        assert.strictEqual(reply.status, 404, file);
        assert.strictEqual(reply.body, '', file);
    }
});

test('environment variables are not logged', async t => {
    let output = '';
    const port = await startServer(t, { env: { MY_SECRET: 'hunter2' }, onOutput: data => output += data });
    await get(port, '/Games');

    assert.match(output, /listening on/);
    assert.ok(!output.includes('hunter2'));
});

// Creates a game that ann has joined, and returns the query that identifies her in it
async function annInGame(port) {
    const query = 'Game=friday&Player=' + signedPlayer('ann');
    await get(port, '/CreateGame?' + query);
    await get(port, '/JoinGame?' + query);
    return query;
}

test('requests before the first round get a reply and leave the server running', async t => {
    const port = await startServer(t);
    const ann = await annInGame(port);
    const bob = 'Game=friday&Player=' + signedPlayer('bob');
    await get(port, '/JoinGame?' + bob);

    const expected = {
        ['/SubmitAnswer?Cards=["x"]&' + ann]: '',
        ['/UpdateRound?' + ann]: 'error',
        ['/NextRound?Current=0&' + ann]: 'error',
        ['/Active?Active=true&' + ann]: 'error',
        ['/CreateRound?Current=0&' + bob]: 'why are you doing that dave', // only ann can start the game
        ['/CreateRound?Current=0&Decks=&' + ann]: 'why are you doing that dave', // no decks selected
        ['/PlayRoundUi?' + ann]: ''
    };
    for (const [request, body] of Object.entries(expected)) {
        const reply = await get(port, request);
        assert.deepStrictEqual([reply.status, reply.body], [200, body], request);
    }
    assert.deepStrictEqual(JSON.parse((await get(port, '/Games')).body), { games: ['friday'] });
});

test('requests without a player get a reply', async t => {
    const port = await startServer(t);
    await annInGame(port);

    for (const request of ['/NextRound', '/NextRound?Game=friday&Player=ann_1', '/Auto', '/Auto?Active=true',
        '/Auto?Active=true&Player=ann_1', '/Auto?Active=false&Player=' + signedPlayer('ann'),
        '/PlayRoundUi', '/PlayRoundUi?Game=nope&Player=' + signedPlayer('ann')]) {
        await assert.doesNotReject(get(port, request), request);
    }
});

test('nonsense answers, votes and addresses leave the game running', async t => {
    const port = await startServer(t);
    const ann = await annInGame(port);
    const deck = JSON.parse((await get(port, '/GetDeckList')).body)[0].title;
    const start = await get(port, '/CreateRound?Current=0&Decks=' + encodeURIComponent(deck) + '&' + ann);
    assert.strictEqual(JSON.parse(start.body).roundCount, 1);

    for (const cards of ['null', '5', '{}', 'nonsense']) {
        await assert.doesNotReject(get(port, '/SubmitAnswer?Cards=' + cards + '&' + ann), cards);
        await assert.doesNotReject(get(port, '/Discard?Cards=' + cards + '&' + ann), cards);
    }
    assert.strictEqual((await get(port, 'http://[/')).status, 500);

    // A vote for a player who does not exist used to crash the next round. Then ann votes for herself.
    for (const vote of ['99', '-1', 'null', '"length"', '0']) await get(port, '/SubmitVote?Vote=' + vote + '&' + ann);
    await get(port, '/NextRound?Current=1&' + ann);
    const next = await get(port, '/CreateRound?Current=1&' + ann);
    assert.strictEqual(JSON.parse(next.body).roundCount, 2);
    assert.strictEqual(JSON.parse((await get(port, '/Players?' + ann)).body).activity[0].score, 1);
});

test('an invalid /Discard gets a reply', async t => {
    const port = await startServer(t);
    const ann = signedPlayer('ann');
    await get(port, '/CreateGame?Game=friday&Player=' + ann);
    await get(port, '/JoinGame?Game=friday&Player=' + ann);

    const invalid = {
        'no game or player': '/Discard',
        'bad player checksum': '/Discard?Game=friday&Player=ann_1&Cards=[]',
        'unknown game': '/Discard?Game=nope&Player=' + ann + '&Cards=[]',
        'player not in the game': '/Discard?Game=friday&Player=' + signedPlayer('bob') + '&Cards=[]',
        'no cards dealt yet': '/Discard?Game=friday&Player=' + ann + '&Cards=[]'
    };
    for (const [why, request] of Object.entries(invalid)) {
        await assert.doesNotReject(get(port, request), why);
    }
});

test('a vote is sent for the player whose answer was picked', () => {
    // Runs the page's own onSubmitVote with just enough of the page faked around it
    const page = fs.readFileSync(path.join(APP_FOLDER, 'VirtualCards.html'), 'utf8');
    const source = page.match(/^( *)function onSubmitVote\([\s\S]*?^\1\};?/m);
    assert.ok(source, 'onSubmitVote not found in VirtualCards.html');

    for (const playerIndex of [0, 9, 10, 11, 123]) {
        const sent = [];
        const sandbox = {
            soundOn: false,
            cardSelection: [],
            currentVoteSelection: '',
            voteInFlight: false,
            cardApi: { sendSomething: (cards, request) => sent.push(request) }
        };
        vm.runInNewContext(source[0], sandbox);
        sandbox.onSubmitVote(String(playerIndex), { o: { isActive: true } }, 'friday', 'ann_1');

        assert.strictEqual(sent.length, 1);
        assert.strictEqual(new URL(sent[0], 'http://localhost').searchParams.get('Vote'), String(playerIndex));
    }
});

// Opens a player's live updates, as each page does
function listen(t, port, player) {
    return new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port, path: '/Auto?Active=true&Player=' + player, agent: false }, res => {
            let received = '';
            res.setEncoding('utf8');
            res.on('data', text => received += text);
            res.on('error', () => {}); // closing it part way through counts as an error
            resolve({ close: () => req.destroy(), received: () => received });
        });
        req.on('error', reject);
        t.after(() => req.destroy());
    });
}

async function assertHears(connection, activity, message) {
    for (let attempt = 0; attempt < 40 && !connection.received().includes(activity); attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(connection.received().includes(activity), message);
}

test('a page still gets live updates when the page before it closes late', async t => {
    const port = await startServer(t);
    const ann = 'Game=friday&Player=' + signedPlayer('ann');
    await get(port, '/CreateGame?' + ann);
    await get(port, '/JoinGame?' + ann);

    // Going from the lobby to the game, the game page can connect before the lobby has disconnected
    const lobby = await listen(t, port, signedPlayer('bob'));
    const gamePage = await listen(t, port, signedPlayer('bob'));
    lobby.close();
    await new Promise(resolve => setTimeout(resolve, 200)); // for the server to notice

    await get(port, '/SubmitVote?Vote=0&' + ann);
    await assertHears(gamePage, 'Voted', 'the game page was not told about the vote');
});

test('every tab a player has open gets live updates', async t => {
    const port = await startServer(t);
    const ann = 'Game=friday&Player=' + signedPlayer('ann');
    await get(port, '/CreateGame?' + ann);
    await get(port, '/JoinGame?' + ann);

    const tabs = [await listen(t, port, signedPlayer('bob')), await listen(t, port, signedPlayer('bob'))];

    await get(port, '/SubmitVote?Vote=0&' + ann);
    await assertHears(tabs[0], 'Voted', 'the first tab was not told about the vote');
    await assertHears(tabs[1], 'Voted', 'the second tab was not told about the vote');
});
