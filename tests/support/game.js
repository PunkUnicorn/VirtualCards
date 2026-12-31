const { spawn } = require('child_process');
const net = require('net');
const path = require('path');
const base = require('@playwright/test');

const { expect } = base;
const root = path.resolve(__dirname, '../..');
const tabulatorDist = path.join(root, 'node_modules/tabulator-tables/dist');

function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once('error', reject);
        probe.listen(0, () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

const test = base.test.extend({
    // Black cards to play with. null plays with the real decks in cards/.
    questions: [null, { option: true }],

    // Settings for the server, such as SECONDS_UNTIL_AWAY
    serverEnv: [{}, { option: true }],

    // A private server.js for this test. Resolves to its URL.
    serverUrl: async ({ questions, serverEnv }, use, testInfo) => {
        const port = await freePort();
        const url = `http://localhost:${port}`;
        const args = questions ? ['-r', path.join(__dirname, 'fixture-decks.js'), 'server.js'] : ['server.js'];

        const env = { PATH: process.env.PATH, PORT: String(port), ...serverEnv };
        if (questions) env.TEST_QUESTIONS = JSON.stringify(questions);

        const server = spawn(process.execPath, args, { cwd: root, env });
        let log = '';
        let running = true;
        server.stdout.on('data', data => { log += data; });
        server.stderr.on('data', data => { log += data; });
        const exited = new Promise(resolve => server.once('exit', () => { running = false; resolve(); }));

        try {
            await expect(async () => {
                if (running) expect((await fetch(url)).ok).toBe(true);
            }).toPass({ timeout: 15000 });
            expect(running, `server.js did not start:\n${log.slice(-3000)}`).toBe(true);

            await use(url);

            expect(running, `server.js crashed during the test:\n${log.slice(-3000)}`).toBe(true);
        } finally {
            server.kill();
            await exited;
            if (testInfo.status !== testInfo.expectedStatus) {
                await testInfo.attach('server.log', { body: log, contentType: 'text/plain' });
            }
        }
    },

    // Opens a separate browser session for each player: `const alice = await newPlayer('Alice')`.
    newPlayer: async ({ browser, serverUrl }, use) => {
        const contexts = [];

        await use(async name => {
            const context = await browser.newContext();
            contexts.push(context);

            // Keep the test off the internet. The lobby needs Tabulator from a CDN, so serve that from
            // node_modules, and drop everything else that isn't our server.
            await context.route(url => url.origin !== serverUrl, route => {
                const tabulator = route.request().url().match(/\/tabulator-tables@4\.8\.2\/dist\/(.+)$/);
                return tabulator
                    ? route.fulfill({ path: path.join(tabulatorDist, tabulator[1]) })
                    : route.abort();
            });

            return new Player(name, await context.newPage(), serverUrl);
        });

        for (const context of contexts) await context.close();
    },

    // Two people meet in the lobby and end up at the same table.
    startGame: async ({ newPlayer }, use) => {
        await use(async () => {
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
        });
    }
});

// What a person can do and see. Uses only the visible page, so the scripts behind it can be rewritten
// without touching the tests.
class Player {
    constructor(name, page, serverUrl) {
        this.name = name;
        this.page = page;
        this.serverUrl = serverUrl;

        // Lobby
        this.startButton = page.getByRole('button', { name: 'Start game' });
        this.rejectNeeds = page.getByLabel('Votes needed to reject question cards');
        this.discardNeeds = page.getByLabel('Votes needed to discard answer cards');

        // Game table
        this.round = page.locator('#txtRoundNumber');
        this.hand = page.locator('#CardHolder .card');
        this.question = page.locator('#txtQuestion');
        this.submitButton = page.locator('#divQuestionArea .submit-answer-btn');
        this.answersArea = page.locator('#divAnswersArea');
        this.answers = page.locator('#txtAnswers li');
        this.voteButtons = page.locator('#txtAnswers').getByRole('button', { name: 'press to select' });
        this.nextRoundButton = page.locator('#btnNextRound');
        this.rejectButton = page.locator('#btnReject');
        this.rejectNotice = page.locator('#rejectNotice');
        this.rejectTooButton = page.getByRole('button', { name: 'Reject it too' });
        this.waitingMessage = page.locator('#txtPleaseWaitForNextRound');
        this.discardVoteButton = page.locator('#btnDiscardVote');
        this.discardNotice = page.locator('#discardNotice');
        this.discardTooButton = page.getByRole('button', { name: 'Vote to discard too' });
        this.finishDiscardButton = page.locator('#divQuestionArea .finish-discard-btn');
        this.carryOnNotice = page.locator('#carryOnNotice');
        this.carryOnButton = page.getByRole('button', { name: 'Carry on without them' });
        this.gameOver = page.locator('#gameOver');
        this.finalScores = page.locator('#txtFinalScores tr');
        this.playAgainButton = page.getByRole('button', { name: 'Play again' });
        this.returnButton = page.locator('#notPlayingConfirm');
        this.status = page.locator('#txtNextRoundBlame');
    }

    async createGame(game) {
        await this.page.goto(this.serverUrl);
        await this.page.locator('#pn').fill(this.name);
        await this.page.locator('#gn').fill(game);
        await this.page.getByRole('button', { name: 'Create game' }).click();
        await expect(this.startButton).toBeVisible();
        return this.page.locator('#creatorInviteLink').inputValue();
    }

    async joinGame(inviteLink) {
        await this.page.goto(inviteLink);
        await this.page.locator('#pn').fill(this.name);
        await this.page.getByRole('button', { name: 'Join game' }).click();
    }

    // The row for a player in the scoreboard, which calls the person looking at it "You".
    scoreboardRow(name) {
        const label = name === this.name ? 'You' : name;
        return this.page.locator('#txtBlame tr').filter({
            has: this.page.locator('.blame-name').getByText(label, { exact: true })
        });
    }

    score(name) {
        return this.scoreboardRow(name).locator('td').nth(3);
    }

    // Clicks the first `count` cards in the hand and returns their text.
    async pickCards(count) {
        const picked = (await this.hand.allTextContents()).slice(0, count);
        for (const text of picked) {
            await this.hand.getByText(text, { exact: true }).click();
        }
        return picked;
    }

    answerWith(cardText) {
        return this.answers.filter({ hasText: cardText });
    }

    async voteFor(cardText) {
        await this.answerWith(cardText).getByRole('button', { name: 'press to select' }).click();
    }
}

// Collects the requests a player's page sends to `path`.
function requestsTo(player, path) {
    const sent = [];
    player.page.on('request', request => {
        if (new URL(request.url()).pathname === path) sent.push(request.url());
    });
    return sent;
}

// Holds requests to `path` until the returned function is called.
async function hold(player, path) {
    let release;
    const released = new Promise(resolve => { release = resolve; });
    await player.page.route(url => url.pathname === path, async route => {
        await released;
        await route.continue();
    });
    return release;
}

module.exports = { test, expect, requestsTo, hold };
