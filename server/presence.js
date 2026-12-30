// Works out who has left the page. Each game page answers "are you there?" every few seconds, and a player who has
// not been heard from for a while has left. This covers lost signal, which the server may never be told about, as
// well as closed pages. The wait is long enough to reload the page.
'use strict';

// `awayAfter` is in milliseconds. onLeft and onSeen are called with { game, playerName }
function createPresence({ awayAfter, onLeft, onSeen, now = Date.now }) {
    const lastSeen = new Map(); // { pram, time } for everyone who has not left
    let lastCheck = now();

    const keyOf = pram => JSON.stringify([pram.game, pram.playerName]);

    // Starts the wait, for someone whose page should connect soon or has just disconnected
    function expect(pram) {
        lastSeen.set(keyOf(pram), { pram, time: now() });
    }

    // Their page has connected, or answered
    function seen(pram) {
        expect(pram);
        onSeen(pram);
    }

    // Their page has disconnected. Another of their tabs may still answer
    function disconnected(pram) {
        if (lastSeen.has(keyOf(pram))) expect(pram);
    }

    // To be called often
    function check() {
        const time = now();
        // If this computer has been asleep, nobody could have answered
        const wasAsleep = time - lastCheck > awayAfter / 2;
        lastCheck = time;
        for (const [key, player] of [...lastSeen]) {
            if (wasAsleep) {
                player.time = time;
            } else if (time - player.time >= awayAfter) {
                lastSeen.delete(key);
                onLeft(player.pram);
            }
        }
    }

    return { expect, seen, disconnected, check };
}

module.exports = { createPresence };
