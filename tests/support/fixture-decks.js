// Preloaded into the server with `node -r`. Swaps the text of every file in cards/ for a small known
// deck, so a test can say what kind of question comes up. The server itself runs unmodified.
//
// TEST_QUESTIONS is a JSON array of black cards.
const fs = require('fs');
const path = require('path');

const questions = JSON.parse(process.env.TEST_QUESTIONS);
const cardsDir = path.resolve(__dirname, '../../cards');
const realReadFileSync = fs.readFileSync;

fs.readFileSync = function (file, ...rest) {
    if (typeof file !== 'string' || path.dirname(path.resolve(file)) !== cardsDir) {
        return realReadFileSync.call(fs, file, ...rest);
    }

    const [, deck, colour] = path.basename(file, '.txt').match(/^(.*?)(Black|White)$/);
    const cards = colour === 'Black'
        ? questions
        : Array.from({ length: 60 }, (_, i) => `${deck} answer ${String(i + 1).padStart(2, '0')}`);

    return [`Cards Against Humanity: ${deck}`, ...cards].join('\n');
};
