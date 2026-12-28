// Tests for reading the decks. No server needed.
const test = require('node:test');
const assert = require('node:assert');
const { WHITE, BLACK, loadAllDecks, getDeckList, makeUnderscoresTheSame } = require('../server/decks');

test('blanks of any length become six underscores', () => {
    const expected = {
        'ah _ hello __  ___ ! _____ ? _______ yes ________ no _________':
            'ah ______ hello ______  ______ ! ______ ? ______ yes ______ no ______',
        'maybe __________ word ___________ up ____________ cmon _____________ yee _____________':
            'maybe ______ word ______ up ______ cmon ______ yee ______',
        '"_ _- the "__" quick "___!" brown"_____: Dance moves that are just sex"_______;':
            '"______ ______- the "______" quick "______!" brown"______: Dance moves that are just sex"______;',
        'jumped "________. over "_________, the "__________? lazy "___________ MORTAL COMBAT!!!.':
            'jumped "______. over "______, the "______? lazy "______ MORTAL COMBAT!!!.',
        'No blanks at all.': 'No blanks at all.'
    };
    for (const [question, tidied] of Object.entries(expected)) {
        assert.strictEqual(makeUnderscoresTheSame(question), tidied);
    }
});

test('every deck in the lobby has cards in it', () => {
    const allCards = loadAllDecks();
    const decks = getDeckList(allCards);

    assert.ok(decks.length > 10);
    for (const { title } of decks) {
        const { startIndex, endIndex } = allCards[WHITE].deckInfo.get(title + ' (white)');
        assert.ok(allCards[WHITE].deck[startIndex], title);
        assert.ok(allCards[WHITE].deck[endIndex], title);
        assert.ok(startIndex <= endIndex, title);
    }
    assert.ok(allCards[BLACK].deck.length > 100);
});
