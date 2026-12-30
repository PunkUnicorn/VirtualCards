// Tests for working out who has left the page
const test = require('node:test');
const assert = require('node:assert');
const { createPresence } = require('../server/presence');

const ann = { game: 'friday', playerName: 'ann' };

function presenceWith() {
    const clock = { time: 0 };
    const events = [];
    const presence = createPresence({
        awayAfter: 20,
        onLeft: pram => events.push(pram.playerName + ' left ' + pram.game),
        onSeen: pram => events.push(pram.playerName + ' seen'),
        now: () => clock.time
    });
    const wait = units => {
        for (let i = 0; i < units; i++) { clock.time++; presence.check(); }
    };
    return { presence, events, clock, wait };
}

test('someone has left once they have not been heard from for long enough', () => {
    const { presence, events, wait } = presenceWith();
    presence.seen(ann);
    wait(19);
    assert.deepStrictEqual(events, ['ann seen']);
    wait(30);
    assert.deepStrictEqual(events, ['ann seen', 'ann left friday'], 'and only once');
});

test('someone who keeps answering, or reloads the page, has not left', () => {
    const { presence, events, wait } = presenceWith();
    presence.seen(ann);
    wait(15);
    presence.disconnected(ann);
    wait(15);
    presence.seen(ann);
    wait(15);
    assert.ok(!events.includes('ann left friday'));
});

test('someone whose page never connects has left', () => {
    const { presence, events, wait } = presenceWith();
    presence.expect(ann);
    wait(20);
    assert.deepStrictEqual(events, ['ann left friday']);
    presence.disconnected(ann); // a dead connection can close long afterwards
    wait(30);
    assert.strictEqual(events.length, 1);
});

test('nobody has left just because the server was asleep', () => {
    const { presence, events, clock, wait } = presenceWith();
    presence.seen(ann);
    clock.time += 1000;
    presence.check();
    wait(19);
    assert.deepStrictEqual(events, ['ann seen']);
});
