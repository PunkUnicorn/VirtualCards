// Dresses the pages up for Christmas, from two days before Christmas until the twelve days are over.
//
// In a page, {{christmas:some text}} becomes "some text" while it is Christmas, and nothing the rest of the year.
'use strict';

// Both dates are included. Christmas Day is the first of the twelve days, which makes 5 January the last.
const FIRST_DAY = { month: 12, day: 23 };
const LAST_DAY = { month: 1, day: 5 };

// Goes by UTC, which is UK time in winter, so everyone in a game sees the same thing wherever the server is
function isChristmas(date) {
    const today = (date.getUTCMonth() + 1) * 100 + date.getUTCDate(); // 23 December is 1223
    return today >= FIRST_DAY.month * 100 + FIRST_DAY.day
        || today <= LAST_DAY.month * 100 + LAST_DAY.day;
}

function decoratePage(html, date) {
    const showing = isChristmas(date);
    return html.replace(/\{\{christmas:(.*?)\}\}/g, (marker, text) => showing ? text : '');
}

module.exports = { isChristmas, decoratePage };
