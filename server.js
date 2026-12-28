// Starts the game: reads the decks and listens for browsers. The rest is in server/.
'use strict';

const fs = require('fs');
const http = require('http');
const { loadAllDecks } = require('./server/decks');
const { createRules, threeHOURS } = require('./server/rules');
const { createRequestHandler } = require('./server/routes');
const live = require('./server/live');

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

const rules = createRules({ allCards, broadcastChange: live.broadcastChange });
setInterval(rules.purgeOldGames, threeHOURS);

// Always starts, rather than checking require.main, because some hosts load this file from a script of their own
console.log('listening on', server_port);
http.createServer(createRequestHandler({ allCards, rules, live })).listen(server_port);
