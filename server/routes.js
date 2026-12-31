// The routes: reading each request, calling the rules, and writing the reply. The pages depend on these replies,
// including the odd ones, so tests/replies.test.js pins them down.
'use strict';

const fs = require('fs');
const path = require('path');
const url = require('url');
const { getDeckList } = require('./decks');
const { decoratePage } = require('./christmas');

//             _   _____
//            | | |  __ \
//   __ _  ___| |_| |  \/ __ _ _ __ ___   ___
//  / _` |/ _ \ __| | __ / _` | '_ ` _ \ / _ \
// | (_| |  __/ |_| |_\ \ (_| | | | | | |  __/
//  \__, |\___|\__|\____/\__,_|_| |_| |_|\___|
//   __/ |
//  |___/

function getGame(reqObj) {
    var name = '';
    try {
        name = reqObj.query.Game;
        console.log('@' + name);
    }
    catch(err) {
        console.log('errr... ' + err);
    }

    return (typeof name == 'undefined') ? '' : name;

};

// Convert to 32bit integer
// Both pages have their own copy, and all three must give the same result
function stringToHash(string) {
    var hash = 0;

    if (string.length == 0) return hash;

    for (var i = 0; i < string.length; i++) {
        var char = string.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return hash;
}

function getPlayerChecksum(name) {
    return stringToHash(name);
}

/*          _  ______ _
           | | | ___ \ |
  __ _  ___| |_| |_/ / | __ _ _   _  ___ _ __
 / _` |/ _ \ __|  __/| |/ _` | | | |/ _ \ '__|
| (_| |  __/ |_| |   | | (_| | |_| |  __/ |
 \__, |\___|\__\_|   |_|\__,_|\__, |\___|_|
  __/ |                        __/ |
 |___/                        |___/
  */
function getPlayer(reqObj) {
    var player = '';
    try {
        player = reqObj.query.Player;
        if (!player) return '';
        console.log('@' + player);
        var playerCheck = player.split('_');
        if (playerCheck.length !== 2) {
            reqObj.isOk = false;
            console.log('er wut....... ');
            return '';
        }
        var checkSum = getPlayerChecksum(playerCheck[0]);
        if (checkSum != playerCheck[1]) {
            reqObj.isOk = false;
            console.log('er wut.. ');
            return '';
        }    
    }
    catch(err) {
        reqObj.isOk = false;
        console.log('er....... ' + err);
    }
    


    return (typeof player == 'undefined') ? '' : player;
};


function getCards(reqObj) {
    var cards = [];
    try {
        //console.log('CARDS:', reqObj.query.Cards);
        //console.log(', ', reqObj.query.Cards);//decodeURIComponent();

        cards = JSON.parse( reqObj.query.Cards);//decodeURIComponent();
        console.log('@' + JSON.stringify(cards));
    }
    catch(err) {
        console.log('erererr... ' + err);
    }
    return Array.isArray(cards) ? cards : [];
};

function getVote(reqObj) {
    var vote = -1;
    try {
        vote = JSON.parse( reqObj.query.Vote );
        console.log('@' + JSON.stringify(vote));
    }
    catch(err) {
        console.log('eeeeer...... ' + err);
    }
    return vote;
}

function getCurrent(reqObj) {
    var current = 0;
    try {
        current = JSON.parse( reqObj.query.Current );
        console.log('@' + JSON.stringify(current));
    }
    catch(err) {
        console.log('rrrrreeeeer...... ' + err);
    }
    return current;
}

// The round's questionNumber, or undefined if it was not sent
function getQuestion(reqObj) {
    return reqObj.query.Question === undefined ? undefined : Number(reqObj.query.Question);
}

// The names of the players to carry on without
function getWithout(reqObj) {
    try {
        var names = JSON.parse(reqObj.query.Without);
        return Array.isArray(names) ? names : [];
    } catch (err) {
        return [];
    }
}

function getActive(reqObj, defaultValue) {
    var active = defaultValue;
    try {
        active = JSON.parse( reqObj.query.Active );
        console.log('@' + JSON.stringify(active));
        if (active === 1) active = true;
        if (active === 0) active = false;
    }
    catch(err) {
        console.log('rrffreeer...... ' + err);
    }
    return active;
}

                                // _     _
                               // | |   | |
 // _ __  _ __ ___  __ _ _ __ ___ | |__ | | ___
// | '_ \| '__/ _ \/ _` | '_ ` _ \| '_ \| |/ _ \
// | |_) | | |  __/ (_| | | | | | | |_) | |  __/
// | .__/|_|  \___|\__,_|_| |_| |_|_.__/|_|\___|
// | |
// |_|

// Who is asking, and about which game. Not isOk if either is missing or the player's checksum is wrong
function preamble(reqObj) {
    var ret = {};
    ret.isOk = true;
    if (reqObj.query == null) ret.isOk = false;

    ret.game = getGame(reqObj);
    if (ret.game == '') ret.isOk = false;

    ret.playerName = getPlayer(reqObj);
    if (ret.playerName == '') ret.isOk = false;

    return ret;
};

// Everything a browser may download. Any other file is private, so a new page, or a new folder of
// things a page uses, has to be added here. Files are looked up in the current directory.
const PUBLIC_FILES = [
    'index.html',
    'VirtualCards.html',
    'favicon.ico',
    '231PagesView.PNG',
    '234PagesView4.PNG',
    'google6d0acb61f1c327bb.html' // proves to Google who owns the site
];
const PUBLIC_FOLDERS = ['Christmas', 'fonts', 'javascripts', 'sounds', 'stylesheets'];

function isPublicFile(file) {
    var relative = path.relative(path.resolve('.'), path.resolve(file));
    return PUBLIC_FILES.includes(relative) || PUBLIC_FOLDERS.includes(relative.split(path.sep)[0]);
}

function doPageFile(file, reqObj, res) {
    if (!isPublicFile(file)) {
        res.writeHead(404);
        res.end();
        return;
    }

    try {
        var isHtml = file.toLowerCase().substr(-4) == 'html';
        var isCSS = file.toLowerCase().substr(-3) == 'css';

        console.log(file);
        setTimeout( function() {
            fs.readFile(file, function (err, data){
                try {
                    if (err != null) console.log('error: ' + err);
                    if (isHtml) {
                        res.writeHead(200, {"Content-Type": "text/html"});
                        data = decoratePage(data.toString(), new Date());
                    } else if (isCSS) {
                        res.writeHead(200, {"Content-Type": "text/css"});
                    }
                    res.write(data);
                } catch (err) {
                    console.log('readFile error:', err);
                }
                res.end();
            });
        }, 0);
    } catch (err) {
        console.log(err.message);
    }
}

// Most replies are JSON labelled as plain text
function sendText(res, text) {
    res.writeHead(200, {"Content-Type": "text/plain"});
    res.end(text);
}

function sendJson(res, value) {
    sendText(res, JSON.stringify(value));
}

/*
 _                     _ _     ______                           _
| |                   | | |    | ___ \                         | |
| |__   __ _ _ __   __| | | ___| |_/ /___  __ _ _   _  ___  ___| |_
| '_ \ / _` | '_ \ / _` | |/ _ \    // _ \/ _` | | | |/ _ \/ __| __|
| | | | (_| | | | | (_| | |  __/ |\ \  __/ (_| | |_| |  __/\__ \ |_
|_| |_|\__,_|_| |_|\__,_|_|\___\_| \_\___|\__, |\__,_|\___||___/\__|
                                             | |
                                             |_|
 */

// Calls onBody with the text sent with a request, or null if there is too much of it
const MAX_BODY_BYTES = 512 * 1024;
function readBody(req, onBody) {
    var chunks = [];
    var size = 0;
    req.on('data', function(chunk) {
        size += chunk.length;
        if (size <= MAX_BODY_BYTES) chunks.push(chunk);
        else chunks = [];
    });
    req.on('end', function() {
        onBody(size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString('utf8') : null);
    });
}

// Returns the function that answers every request. `rules` comes from createRules(), and `live` is live.js
function createRequestHandler({ allCards, rules, live, presence }) {
    function getDecks(res) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(getDeckList(allCards)));
    }

    function joinGame(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return sendText(res, "I'm sorry Dave I can't let you do that");

        var joined = rules.joinGame(pram);
        if (joined && rules.hasStarted(pram)) presence.expect(pram); // in case they never open the game page
        // For an invite, the lobby creates the game if the reply names a different one
        sendJson(res, joined || { game: 'WTF!!!1' });
    }

    // The only reply that stays open
    function auto(reqObj, res) {
        var isOn = getActive(reqObj, false);
        var playerName = getPlayer(reqObj);
        if (playerName.length == 0) return res.end();

        if (isOn) {
            // Only the game page says which game. Someone in the lobby is not playing
            var pram = preamble(reqObj);
            var isPlaying = pram.isOk && rules.isInGame(pram);
            live.addClientConnection(playerName, res, reqObj.req, () => { if (isPlaying) presence.disconnected(pram); });
            if (isPlaying) presence.seen(pram);
        } else {
            live.takeClientConnection(playerName, res, reqObj.req);
            res.end();
        }
    }

    function createGame(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return sendJson(res, { game: 'WTF!!' });

        sendJson(res, rules.createGame(pram) || { game: 'WTF!!', nameTaken: true });
    }

    // The creator's own cards, sent as JSON in the body because they are too long for a URL.
    // The lobby shows `problem` if there is one, and otherwise starts the game
    function customCards(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return res.end();

        readBody(reqObj.req, function(body) {
            if (body === null) return sendJson(res, { problem: 'That is too many cards. Please remove some.' });

            var cards;
            try {
                cards = JSON.parse(body);
            } catch (err) {
                return res.end();
            }
            var result = rules.setCustomCards(pram, cards);
            if (!result) return res.end();
            sendJson(res, result.problem
                ? { problem: result.problem }
                : { questions: result.questions.length, answers: result.answers.length });
        });
    }

    function createRound(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return res.end();

        // The creator's choices in the lobby. Votes are on unless turned off
        var options = {
            allowReject: reqObj.query.AllowReject !== 'false',
            rejectNeeds: reqObj.query.RejectNeeds === 'half' ? 'half' : 'everyone',
            allowDiscardVote: reqObj.query.AllowDiscardVote !== 'false',
            discardNeeds: reqObj.query.DiscardNeeds === 'everyone' ? 'everyone' : 'half'
        };
        var hadStarted = rules.hasStarted(pram);
        var round = rules.createRound(pram, getCurrent(reqObj), reqObj.query.Decks, options);
        if (round && !round.problem && !hadStarted) {
            // Someone may have left while in the lobby
            for (const playerName of rules.findGame(pram.game).list) presence.expect({ game: pram.game, playerName });
        }
        if (round) sendJson(res, round);
        else sendText(res, 'why are you doing that dave');
    }

    function playRoundUi(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return res.end();
        if (!rules.isInGame(pram)) return res.end('error');
        if (!rules.hasStarted(pram)) return res.end();

        doPageFile('VirtualCards.html', reqObj, res);
    }

    function submitAnswer(reqObj, res) {
        var pram = preamble(reqObj);
        var round = pram.isOk && rules.submitAnswer(pram, getCards(reqObj), getQuestion(reqObj));
        if (round) sendJson(res, round);
        else res.end();
    }

    function rejectQuestion(reqObj, res) {
        var pram = preamble(reqObj);
        var round = pram.isOk && rules.rejectQuestion(pram, getQuestion(reqObj));
        if (round) sendJson(res, round);
        else res.end();
    }

    function discard(reqObj, res) {
        var pram = preamble(reqObj);
        var round = pram.isOk && rules.discard(pram, getCards(reqObj));
        if (round) sendJson(res, round);
        else res.end();
    }

    function voteToDiscard(reqObj, res) {
        var pram = preamble(reqObj);
        var players = pram.isOk && rules.voteToDiscard(pram, getVote(reqObj) === true);
        if (players) sendJson(res, players);
        else res.end();
    }

    function submitVote(reqObj, res) {
        var pram = preamble(reqObj);
        if (pram.isOk && rules.submitVote(pram, getVote(reqObj))) {
            sendText(res, '{ yes: "You voted", boomshanka:"well done" }');
        } else {
            res.end();
        }
    }

    function updateRound(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return res.end();

        var round = rules.getRound(pram);
        if (round) sendJson(res, round);
        else res.end('error'); // the page checks for this exact word
    }

    function nextRound(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return res.end();

        var round = rules.readyForNextRound(pram, getCurrent(reqObj));
        if (round) sendJson(res, round);
        else res.end('error');
    }

    function playAgain(reqObj, res) {
        var pram = preamble(reqObj);
        var round = pram.isOk && rules.playAgain(pram);
        if (round) sendJson(res, round);
        else res.end();
    }

    function active(reqObj, res) {
        var pram = preamble(reqObj);
        if (!pram.isOk) return res.end();

        var round = rules.setActive(pram, getActive(reqObj, false));
        if (round) sendJson(res, round);
        else res.end('error');
    }

    // The game page's answer to live.askWhoIsThere()
    function stillHere(reqObj, res) {
        var pram = preamble(reqObj);
        if (pram.isOk && rules.isInGame(pram)) presence.seen(pram);
        res.end();
    }

    function carryOn(reqObj, res) {
        var pram = preamble(reqObj);
        var round = pram.isOk && rules.carryOnWithout(pram, reqObj.query.Step, getWithout(reqObj));
        if (round) sendJson(res, round);
        else res.end();
    }

    function players(reqObj, res) {
        var name = preamble(reqObj).game;
        if (name == '') return res.end();

        var found = rules.getPlayers(name);
        if (found) sendJson(res, found);
        else sendText(res, '');
    }

    function gameNames(reqObj, res) {
        sendJson(res, { games: rules.getGameNames() });
    }

    function dumpGames(reqObj, res) {
        var name = getGame(reqObj);
        if (name == '') return sendText(res, rules.getGameNames().map(game => JSON.stringify(game)).join(''));

        var game = rules.findGame(name);
        sendText(res, game ? game.game + ', rounds:' + game.roundCount + ', players:' + JSON.stringify(game.list) : '');
    }

    function dumpPlayer(reqObj, res) {
        var playerName = getPlayer(reqObj);
        sendText(res, playerName == '' ? '' : JSON.stringify(rules.getGameNames(playerName)));
    }

    function handleRequest(req, res) {
        var reqObj = url.parse(req.url, true);
        reqObj.req = req;

        console.log(' ---------------------------------> ' + reqObj.pathname);
        switch (reqObj.pathname) {
            case '/':             return doPageFile('index.html', reqObj, res);
            case '/GetDeckList':  return getDecks(res);
            case '/JoinGame':     return joinGame(reqObj, res);
            case '/Auto':         return auto(reqObj, res);
            case '/CreateGame':   return createGame(reqObj, res);
            case '/CustomCards':  return customCards(reqObj, res);
            case '/CreateRound':  return createRound(reqObj, res);
            case '/PlayRoundUi':  return playRoundUi(reqObj, res);
            case '/SubmitAnswer': return submitAnswer(reqObj, res);
            case '/RejectQuestion': return rejectQuestion(reqObj, res);
            case '/Discard':      return discard(reqObj, res);
            case '/VoteToDiscard': return voteToDiscard(reqObj, res);
            case '/SubmitVote':   return submitVote(reqObj, res);
            case '/UpdateRound':  return updateRound(reqObj, res);
            case '/NextRound':    return nextRound(reqObj, res);
            case '/PlayAgain':    return playAgain(reqObj, res);
            case '/Games':        return gameNames(reqObj, res);
            case '/Players':      return players(reqObj, res);
            case '/Active':       return active(reqObj, res);
            case '/StillHere':    return stillHere(reqObj, res);
            case '/CarryOn':      return carryOn(reqObj, res);
            case '/DumpGames':    return dumpGames(reqObj, res);
            case '/DumpPlayer':   return dumpPlayer(reqObj, res);
            default:              return doPageFile('.' + reqObj.pathname, reqObj, res);
        }
    }

    // An error while answering one request must not stop the server, because that ends everyone's game
    return function handleRequestSafely(req, res) {
        try {
            handleRequest(req, res);
        } catch (err) {
            console.log('request failed:', err);
            if (!res.headersSent) res.writeHead(500);
            res.end();
        }
    };
}

module.exports = { createRequestHandler };
