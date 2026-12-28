// Regression tests for four bugs. No dependencies: run with
//   node --test tests/server-bugs.test.js
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const APP_FOLDER = path.join(__dirname, '..');

function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
}

// Uses http.request rather than fetch, because fetch tidies up '..' before sending it
function get(port, requestPath) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, agent: false }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => body += chunk);
            res.on('end', () => resolve({ status: res.statusCode, body }));
            res.on('error', reject);
        });
        req.setTimeout(2000, () => req.destroy(new Error('no reply to ' + requestPath)));
        req.on('error', reject);
        req.end();
    });
}

// Each test gets its own server, so one that crashes cannot fail the others
async function startServer(t) {
    const port = await freePort();
    const server = spawn(process.execPath, ['server.js'], {
        cwd: APP_FOLDER,
        env: { ...process.env, PORT: String(port) },
        stdio: 'ignore'
    });
    t.after(() => server.kill());

    for (let attempt = 0; attempt < 100; attempt++) {
        try {
            await get(port, '/GetDeckList');
            return port;
        } catch (err) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    throw new Error('server did not start');
}

// Player names carry a checksum that the server verifies (see getPlayerChecksum in server.js)
function signedPlayer(name) {
    let hash = 0;
    for (const character of name) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
    return name + '_' + hash;
}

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

test('files inside the app folder are still served', async t => {
    const port = await startServer(t);

    for (const file of ['README.md', 'cards/CaHUkMainBlack.txt', 'cards/../README.md']) {
        const reply = await get(port, '/' + file);
        assert.strictEqual(reply.status, 200, file);
        assert.strictEqual(reply.body, fs.readFileSync(path.join(APP_FOLDER, file), 'utf8'), file);
    }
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
            $: () => ({ parent: () => ({ attr: () => 'ansNumber' + playerIndex }) }),
            cardApi: { sendSomething: (cards, request) => sent.push(request) }
        };
        vm.runInNewContext(source[0], sandbox);
        sandbox.onSubmitVote(null, { o: { isActive: true } }, 'friday', 'ann_1');

        assert.strictEqual(sent.length, 1);
        assert.strictEqual(new URL(sent[0], 'http://localhost').searchParams.get('Vote'), String(playerIndex));
    }
});
