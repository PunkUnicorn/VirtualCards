// Starts the game: reads the decks and listens for browsers. The rest is in server/.
'use strict';

const fs = require('fs');
const http = require('http');
const { loadAllDecks } = require('./server/decks');
const { createRules, threeHOURS } = require('./server/rules');
const { createRequestHandler } = require('./server/routes');
const live = require('./server/live');
const { createPresence } = require('./server/presence');

var birdFile = function () {
    fs.readFile('./ChrisDotCom-hrr.txt', 'ascii', function (err, data){
        console.log(data);
        if (err != null) console.log(err);
    });
};

const server_port = process.env.PORT /*Heroku*/ || process.env.OPENSHIFT_NODEJS_PORT || 8080;

const allCards = loadAllDecks();
birdFile();
console.log('http://www.chris.com/ascii/');

// How long someone can be gone before the game stops waiting for them, and how long nothing has to happen before
// those waiting can choose to carry on without someone who is still there
const awayAfter = (Number(process.env.SECONDS_UNTIL_AWAY) || 15) * 1000;
const carryOnAfter = (Number(process.env.SECONDS_UNTIL_CARRY_ON) || 30) * 1000;

const rules = createRules({ allCards, broadcastChange: live.broadcastChange, carryOnAfter });
setInterval(rules.purgeOldGames, threeHOURS);

const presence = createPresence({ awayAfter, onLeft: rules.playerLeft, onSeen: rules.playerSeen });
setInterval(live.askWhoIsThere, awayAfter / 4);
setInterval(presence.check, awayAfter / 20);

// Always starts, rather than checking require.main, because some hosts load this file from a script of their own
console.log('listening on', server_port);
http.createServer(createRequestHandler({ allCards, rules, live, presence })).listen(server_port);
