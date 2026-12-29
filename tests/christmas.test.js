// When the Christmas theming shows, and that the pages have none of it the rest of the year
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { isChristmas } = require('../server/christmas');
const { get, startServer } = require('./support/server');

test('Christmas runs from 23 December to the end of 5 January', () => {
    for (const date of ['2026-12-23T00:00:00Z', '2026-12-25T12:00:00Z', '2026-12-31T23:59:59Z',
        '2027-01-01T00:00:00Z', '2027-01-05T23:59:59Z', '2030-12-23T00:00:00Z']) {
        assert.strictEqual(isChristmas(new Date(date)), true, date);
    }
    for (const date of ['2026-12-22T23:59:59Z', '2027-01-06T00:00:00Z', '2027-01-23T12:00:00Z',
        '2027-07-01T12:00:00Z', '2027-11-25T12:00:00Z', '2027-12-05T12:00:00Z']) {
        assert.strictEqual(isChristmas(new Date(date)), false, date);
    }
});

// The lobby and the game page
async function getPages(t, date) {
    const port = await startServer(t, {
        args: ['-r', path.join(__dirname, 'support/fixed-date.js')],
        env: { TEST_DATE: date }
    });
    return [(await get(port, '/')).body, (await get(port, '/VirtualCards.html')).body];
}

test('the pages are decorated at Christmas', async t => {
    for (const page of await getPages(t, '2026-12-25T12:00:00Z')) {
        assert.match(page, /<title>Christmas Cards Against Humanity \(unofficial fan game\)<\/title>/);
        assert.match(page, /content="Christmas Cards Against Humanity \(unofficial fan game\)"/);
        assert.match(page, /<h1 class='w3-center'>Christmas Cards Against Humanity<\/h1>/);
        assert.match(page, /background-image: url\(Christmas\/Top\.jpg\)/);
        assert.doesNotMatch(page, /\{\{/);
    }
});

test('the pages have no sign of Christmas the rest of the year', async t => {
    for (const page of await getPages(t, '2027-07-01T12:00:00Z')) {
        assert.match(page, /<title>Cards Against Humanity \(unofficial fan game\)<\/title>/);
        assert.match(page, /<h1 class='w3-center'>Cards Against Humanity<\/h1>/);
        assert.doesNotMatch(page, /christmas/i);
        assert.doesNotMatch(page, /\{\{/);
    }
});
