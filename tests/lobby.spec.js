const { test, expect, requestsTo, hold } = require('./support/game');

// Creating, joining and starting a game each take several requests. They have to go out in order, and
// none may be lost when something else happens in the lobby at the same time.

test.use({ questions: ['Why ______?', 'Who is ______?'] });

const GAME = 'Friday night';

async function expectAtTheTable(...players) {
    for (const player of players) await expect(player.round).toHaveText('Round 1');
}

test('the lobby calls you "You" and everyone else by name', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    await bob.joinGame(await alice.createGame(GAME));

    for (const player of [alice, bob]) {
        await expect(player.page.locator('.blame-name')).toHaveCount(2);
        await expect(player.scoreboardRow('Alice')).toBeVisible();
        await expect(player.scoreboardRow('Bob')).toBeVisible();
    }
});

test('a double click creates one game', async ({ newPlayer, serverUrl }) => {
    const alice = await newPlayer('Alice');
    const sent = requestsTo(alice, '/CreateGame');
    await alice.page.goto(serverUrl);
    await alice.page.locator('#pn').fill('Alice');
    await alice.page.locator('#gn').fill(GAME);
    await alice.page.getByRole('button', { name: 'Create game' })
        .evaluate(button => { button.click(); button.click(); });

    await expect(alice.scoreboardRow('Alice')).toBeVisible();
    expect(sent).toHaveLength(1);
});

test('a game that could not be created can be created again', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    await alice.page.route(url => url.pathname === '/CreateGame', route => route.abort(), { times: 1 });

    const failed = alice.page.waitForEvent('requestfailed', request => request.url().includes('/CreateGame'));
    const created = alice.createGame(GAME);
    await failed;
    await alice.page.getByRole('button', { name: 'Create game' }).click();
    await created;
    await expect(alice.scoreboardRow('Alice')).toBeVisible();
});

test('waiting players are not called in until there is a round', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    await bob.joinGame(await alice.createGame(GAME));
    await expect(alice.scoreboardRow('Bob')).toBeVisible();

    const creating = requestsTo(alice, '/CreateRound');
    const calling = requestsTo(alice, '/NextRound');
    const release = await hold(alice, '/CreateRound');
    await alice.startButton.click();
    await expect.poll(() => creating.length).toBe(1);
    await alice.page.waitForTimeout(300);
    expect(calling).toHaveLength(0);

    release();
    await expectAtTheTable(alice, bob);
});

test('someone joining while the game is being started does not stop it', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    const inviteLink = await alice.createGame(GAME);
    await expect(alice.page.locator('.blame-name')).toHaveCount(1);

    const sent = requestsTo(alice, '/CreateRound');
    const release = await hold(alice, '/CreateRound');
    await alice.startButton.click();
    await expect.poll(() => sent.length).toBe(1);

    // Bob joining makes Alice's page fetch the list of players
    const refreshed = alice.page.waitForResponse(response => new URL(response.url()).pathname === '/Players');
    await bob.joinGame(inviteLink);
    await refreshed;

    release();
    await expectAtTheTable(alice, bob);
});

test('someone who joins after the start goes straight to the table', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    const inviteLink = await alice.createGame(GAME);
    await alice.startButton.click();
    await expectAtTheTable(alice);

    await bob.joinGame(inviteLink);
    await expectAtTheTable(bob);
});

test('someone still connecting when the game starts is taken to the table', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    const inviteLink = await alice.createGame(GAME);

    // Bob has joined, but can't be called in until his live updates connect
    const connecting = requestsTo(bob, '/Auto');
    const release = await hold(bob, '/Auto');
    await bob.joinGame(inviteLink);
    await expect.poll(() => connecting.length).toBe(1);
    await expect(bob.scoreboardRow('Alice')).toBeVisible();
    await alice.startButton.click();
    await expectAtTheTable(alice);

    release();
    await expectAtTheTable(bob);
});

test('a new game cannot use the name of one in progress', async ({ newPlayer, serverUrl }) => {
    const alice = await newPlayer('Alice');
    await alice.createGame(GAME);
    await alice.startButton.click();
    await expectAtTheTable(alice);

    await alice.page.goto(serverUrl);
    await alice.page.locator('#pn').fill('Alice');
    await alice.page.locator('#gn').fill(GAME);
    await alice.page.getByRole('button', { name: 'Create game' }).click();
    await expect(alice.page.getByRole('alert')).toContainText('already a game called ' + GAME);
    await expect(alice.startButton).toBeHidden();

    // Another name works, and the warning goes away
    await alice.page.locator('#gn').fill('Saturday night');
    await expect(alice.page.getByRole('alert')).toBeHidden();
    await alice.page.getByRole('button', { name: 'Create game' }).click();
    await alice.startButton.click();
    await expectAtTheTable(alice);
});

test('someone who meant the game in progress can join it from the warning', async ({ newPlayer, serverUrl }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    await alice.createGame(GAME);
    await alice.startButton.click();
    await expectAtTheTable(alice);

    await bob.page.goto(serverUrl);
    await bob.page.locator('#pn').fill('Bob');
    await bob.page.locator('#gn').fill(GAME);
    await bob.page.getByRole('button', { name: 'Create game' }).click();
    await bob.page.getByRole('link', { name: 'join that one' }).click();
    await bob.page.getByRole('button', { name: 'Join game' }).click();
    await expectAtTheTable(bob);
});

test('a game that was created but could not be joined can be tried again', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    await alice.page.route(url => url.pathname === '/JoinGame', route => route.abort(), { times: 1 });

    const failed = alice.page.waitForEvent('requestfailed', request => request.url().includes('/JoinGame'));
    const created = alice.createGame(GAME);
    await failed;
    await alice.page.getByRole('button', { name: 'Create game' }).click();
    await created;
    await expect(alice.scoreboardRow('Alice')).toBeVisible();
});

test('everyone hears the starting whistle before the table opens', async ({ newPlayer }) => {
    const alice = await newPlayer('Alice');
    const bob = await newPlayer('Bob');
    for (const player of [alice, bob]) {
        await player.page.addInitScript(() => addEventListener('pagehide', () => {
            sessionStorage.secondsHeard = document.getElementById('sndWhistle').currentTime;
        }));
    }

    const inviteLink = await alice.createGame('Friday night');
    await bob.joinGame(inviteLink);
    await expect(alice.scoreboardRow('Bob')).toBeVisible();
    await alice.startButton.click();

    for (const player of [alice, bob]) {
        await expect(player.hand).toHaveCount(10);
        // The chime is over after 0.7 seconds. Allows for the browser starting it a little late
        expect(Number(await player.page.evaluate(() => sessionStorage.secondsHeard))).toBeGreaterThan(0.6);
    }
});
