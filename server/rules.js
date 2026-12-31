// The game rules: games, players, dealing, answers, votes, scores and rounds. Nothing here knows about web
// requests or files, so tests can play a game by calling these functions. See tests/rules.test.js.
//
// A player's position in a game's `list` is their id for answers, votes and scores, so never sort the list
// or remove anyone from it.
'use strict';

const hashmap = require('../hashmap-2.0.4/hashmap');
const { WHITE, BLACK, makeUnderscoresTheSame } = require('./decks');

// How many cards answer a question. -1 means any number.
function countBlanks(question) {
    const amounts = ['any', 'one', 'two', 'three', 'four'];
    var count = (question.match(/______/g) || []).length;
    if (count == 0) {
        if (question[question.length-1] == '?') { //allow any number of cards if no blanks and no question mark
            var inYourHand = question.indexOf('in your hand');
            if (inYourHand > -1) {
                var checkBeforeForAmount = question.substr(0, inYourHand); //'in your hand' specifies the number of cards as written quantity

                for (var i=0; i < amounts.length; i++) {
                    var foundAmount = checkBeforeForAmount.indexOf(amounts[i]);
                    if (foundAmount > -1) {
                        count = amounts.indexOf(amounts[i]);
                        if (count == 0) {
                            count = -1; //any
                            //but look for a better option if available
                            continue;
                        }

                        break;
                    }
                }
            } else {
                count = 1;
            }
        } else {
            count = -1
            for (var i=0; i < amounts.length; i++) {
                var foundAmount = question.indexOf(amounts[i]);
                if (foundAmount > -1) {
                    count = amounts.indexOf(amounts[i]);
                    if (count == 0) {
                        count = -1; //any
                        //but look for a better option if available
                        continue;
                    }

                    break;
                }
            }

        }
    }

    return count;
}

// or http://stackoverflow.com/questions/16801687/javascript-random-ordering-with-seed
function shuffleArray(array) { //http://stackoverflow.com/questions/2450954/how-to-randomize-shuffle-a-javascript-array
    var currentIndex = array.length;//, temporaryValue, randomIndex;

    // While there remain elements to shuffle...
    while (0 !== currentIndex) {

        // Pick a remaining element...
        const randomIndex = Math.floor(Math.random() * currentIndex);
        currentIndex -= 1;

        // And swap it with the current element.
        const temporaryValue = array[currentIndex];
        array[currentIndex] = array[randomIndex];
        array[randomIndex] = temporaryValue;
    }

    return array;
}

// A game creator's own cards, tidied up. `cards` is { questions, answers }, each a list of text.
// Returns { questions, answers }, or { problem } saying what the creator has to change.
const MAX_CUSTOM_CARDS = 200; // of each colour
const MAX_CUSTOM_CARD_LENGTH = 200;
const MAX_BLANKS = 10; // a player only holds ten cards, so a question with more could never be answered
function tidyCustomCards(cards) {
    const tidy = lines => {
        const texts = (Array.isArray(lines) ? lines : [])
            .filter(line => typeof line === 'string')
            .map(line => line.replace(/\s+/g, ' ').trim())
            .filter(line => line.length > 0);
        return [...new Set(texts)];
    };
    const answers = tidy(cards && cards.answers);
    // Any run of underscores is a blank, however long it is and whatever is next to it
    const questions = tidy(cards && cards.questions).map(question => question.replace(/_+/g, '______'));

    if (questions.length > MAX_CUSTOM_CARDS || answers.length > MAX_CUSTOM_CARDS) {
        return { problem: `You can add up to ${MAX_CUSTOM_CARDS} questions and ${MAX_CUSTOM_CARDS} answers.` };
    }
    const tooLong = [...questions, ...answers].find(text => text.length > MAX_CUSTOM_CARD_LENGTH);
    if (tooLong) {
        return { problem: `Cards can be up to ${MAX_CUSTOM_CARD_LENGTH} characters. This one is too long: ${tooLong.slice(0, 40)}...` };
    }
    const tooManyBlanks = questions.find(question => countBlanks(question) > MAX_BLANKS);
    if (tooManyBlanks) {
        return { problem: `Questions can have up to ${MAX_BLANKS} blanks. This one has more: ${tooManyBlanks.slice(0, 40)}...` };
    }
    return { questions, answers };
}

function deckIsSelected(cardsObj, selectedDecks, cardIndex) {
    const colours = [" (white)", " (black)"];
    for (const colourIndex in colours) {
        var colour = colours[colourIndex];
        for (const deck in selectedDecks) {
            const key = selectedDecks[deck];
            var thisDeck = cardsObj.deckInfo.get(key + colour);
            if (!thisDeck) continue;
            if (thisDeck.startIndex <= cardIndex && thisDeck.endIndex >= cardIndex) {
                return true;
            }
        }
    }
    return false;
}

/*          _   _    _ _     _ _       _____               _
           | | | |  | | |   (_) |     /  __ \             | |
  __ _  ___| |_| |  | | |__  _| |_ ___| /  \/ __ _ _ __ __| |
 / _` |/ _ \ __| |/\| | '_ \| | __/ _ \ |    / _` | '__/ _` |
| (_| |  __/ |_\  /\  / | | | | ||  __/ \__/\ (_| | | | (_| |
 \__, |\___|\__|\/  \/|_| |_|_|\__\___|\____/\__,_|_|  \__,_|
  __/ |
 |___/
 */

// The next answer card that isn't already in this hand, because a player's cards are told apart by their text.
// Two players can hold the same card, but only once there are not enough to go round
function getWhiteCard(games, gameInfo, hand) {
    var gameObj = games[gameInfo.index];
    var findCard = () => gameObj.whiteCards.findIndex((card, i) => i >= gameObj.whiteCardIndex && !hand.includes(card));

    var position = findCard();
    if (position == -1) {
        reuseWhiteCards(gameObj);
        position = findCard();
    }
    // Swapped with the next card, so that one passed over stays in the pile for somebody else
    var card = gameObj.whiteCards[position];
    gameObj.whiteCards[position] = gameObj.whiteCards[gameObj.whiteCardIndex];
    gameObj.whiteCards[gameObj.whiteCardIndex++] = card;
    return card;
}

// The pile has run out, so shuffle everything that nobody is holding into a new one. Cards played on this question
// are left out, because rejecting it gives them back. If that leaves nothing, too many players have joined for the
// chosen decks, so shuffle in another copy of every card. findDeckProblem() makes sure that is more than one hand
function reuseWhiteCards(gameObj) {
    var played = [...gameObj.playedCards.values()].flat().map(([card]) => card);
    var held = new Set([...gameObj.heldCards.values().flat(), ...played]);
    var allCards = [...new Set(gameObj.whiteCards)];
    var unused = allCards.filter(card => !held.has(card));
    gameObj.whiteCards = gameObj.whiteCards.concat(shuffleArray(unused.length > 0 ? unused : allCards));
}

/*
            _  ______ _            _    _____               _
           | | | ___ \ |          | |  /  __ \             | |
  __ _  ___| |_| |_/ / | __ _  ___| | _| /  \/ __ _ _ __ __| |
 / _` |/ _ \ __| ___ \ |/ _` |/ __| |/ / |    / _` | '__/ _` |
| (_| |  __/ |_| |_/ / | (_| | (__|   <| \__/\ (_| | | | (_| |
 \__, |\___|\__\____/|_|\__,_|\___|_|\_\\____/\__,_|_|  \__,_|
  __/ |
 |___/
 */

function getBlackCard(games, gameInfo) {
    var retval = games[gameInfo.index].blackCards[ games[gameInfo.index].blackCardIndex++ ];
    return retval;
}

/*          _   _____                     _____          _
           | | |  __ \                   |_   _|        | |
  __ _  ___| |_| |  \/ __ _ _ __ ___   ___ | | _ __   __| | _____  __
 / _` |/ _ \ __| | __ / _` | '_ ` _ \ / _ \| || '_ \ / _` |/ _ \ \/ /
| (_| |  __/ |_| |_\ \ (_| | | | | | |  __/| || | | | (_| |  __/>  <
 \__, |\___|\__|\____/\__,_|_| |_| |_|\___\___/_| |_|\__,_|\___/_/\_\
  __/ |
 |___/       */

function getGameIndex(games, pram) {
    var gameInfo = {};
    gameInfo.index = 0;
    gameInfo.gameExists = false;
    gameInfo.playerInGame = false;
    gameInfo.hasRound = false; // false until the creator starts the first round

    for (; gameInfo.index < games.length; gameInfo.index++) {
        if (games[gameInfo.index] == null) continue;
        if (games[gameInfo.index].game == pram.game) {
            gameInfo.gameExists = true;
            gameInfo.hasRound = (games[gameInfo.index].round != null);
            try {
                if (!games[gameInfo.index].list) continue;
            } catch(err) {
                continue;
            }

            //console.log('players ' + games[gameInfo.index].list.length);

            var playerIndex = games[gameInfo.index].list.indexOf(pram.playerName);
            gameInfo.playerInGame = (playerIndex > -1) ? true : false;
            break;
        }
    }
    return gameInfo;
};

function hasCardsBeenDelt(games, gameInfo, pram) {
    var retval = {};
    retval.cardsDelt = false;
    retval.hasCards = false;
    try {
        retval.cardsDelt = (games[gameInfo.index].heldCards.keys().length > 0);
        retval.hasCards = games[gameInfo.index].heldCards.has(pram.playerName);
    } catch (err) {
        retval.cardsDelt = false ;
    }
    return retval;
};

const TENCARDS = 10;
function dealPlayerCards(games, gameInfo, heldCards, player) {
    var cardArray = [];
    heldCards.set(player, cardArray); // before dealing, so that a reused pile leaves out what has been dealt so far
    for (var i = 0; i < TENCARDS; i++) {
        cardArray.push(getWhiteCard(games, gameInfo, cardArray));
    }
};

function canDoNextRoundCheck(gameObj, roundCount) {
    var retObj = {};
    retObj.waitForPriorRound = false;

    var activeCount = 0;
    var voteCount = 0;
    var readyCount = 0;

    retObj.playerNames = [];
    retObj.isActive = [];
    retObj.votes = [];
    retObj.readyForNextRound = [];

    retObj.checkPriorGame = (roundCount > 0);
    if (retObj.checkPriorGame) {
        for (var player in gameObj.round.players.list) { //gameObj.list) {
            var playerName = gameObj.list[player];
            retObj.playerNames.push(playerName);

            var isActive = isPlayerActive(gameObj, playerName);
            retObj.isActive.push(isActive);
            if (isActive) {
                activeCount++;
                var voted = (gameObj.votes.has(playerName)) ? true : false;
                if (voted) voteCount++;
                retObj.votes.push(voted);
                var ready = ( (gameObj.readyForNextRound.has(playerName)) ? gameObj.readyForNextRound.get(playerName) : false );
                if (ready) readyCount++;
                retObj.readyForNextRound.push( ready );
            } else {
                retObj.votes.push( true );
                retObj.readyForNextRound.push( true );
            }
        }

        retObj.allVoted = (voteCount == activeCount);
        retObj.waitForPriorRound = !retObj.allVoted; //not everyone has yet voted

        var readyCountOk = (readyCount == activeCount);
        retObj.waitForPriorRound = retObj.waitForPriorRound || !readyCountOk;

        retObj.allReady = (retObj.readyForNextRound.indexOf(false) == -1) ;
        retObj.waitForPriorRound = retObj.waitForPriorRound || !retObj.allReady;
    }

    return retObj;
};

function isPlayerActive(gameObj, playerName) {
    var hasThem = gameObj.playerActivity.has(playerName);
    if (hasThem) {
        return gameObj.playerActivity.get(playerName).isActive;
    } else {
        return false;
    }
}

function setPlayerActive(gameObj, playerName, active) {
    var hasThem = gameObj.playerActivity.has(playerName);
    if (hasThem) {
        gameObj.playerActivity.get(playerName).isActive = active;
        return true;
    }
    return false;
}

// How many of the active players have to vote for something. `rule` is the creator's choice for that vote:
// 'half' is at least half of them, and 'everyone' is all of them
function countVotesNeeded(activeCount, rule) {
    return Math.max(1, rule === 'everyone' ? activeCount : Math.ceil(activeCount / 2));
}

// Who wants a discard round, and how many it takes.
// `latest` is the last of them to have voted, or null
function countDiscardVotes(gameObj) {
    var active = gameObj.list.filter(player => isPlayerActive(gameObj, player));
    var votedBy = Array.from(gameObj.discardVotes).filter(player => active.includes(player)); // oldest first
    return {
        players: active.filter(player => gameObj.discardVotes.has(player)),
        needed: countVotesNeeded(active.length, gameObj.discardNeeds),
        latest: votedBy.length > 0 ? votedBy[votedBy.length - 1] : null
    };
}

function haveQuestionsRunOut(gameObj) {
    return gameObj.blackCardIndex >= gameObj.blackCards.length;
}

// Not after the last question, because the game is over then
function canVoteToDiscard(gameObj) {
    return gameObj.allowDiscardVote && !haveQuestionsRunOut(gameObj);
}

function isDiscardRoundNext(gameObj) {
    var votes = countDiscardVotes(gameObj);
    return votes.players.length >= votes.needed && !haveQuestionsRunOut(gameObj);
}

// What everyone who didn't win gets instead of a trophy. Each needs a picture in javascripts/prizeIcons.js
const PRIZES = [
    'heart', 'hippo', 'bomb', 'paperclip', 'mug-hot', 'martini-glass',
    'paper-plane', 'bicycle', 'fish', 'wrench', 'hammer', 'ruler-vertical',
    'bone', 'bugs', 'carrot', 'cheese', 'oil-can', 'pizza-slice'
];
const LAST_PRIZE = 'poo'; // for the lowest scorers, if there are more players than prizes

// The final scores, highest first, or null if the game is not over. A tie has several winners, and everyone else gets
// a different prize until they run out
function getFinalScores(gameObj) {
    if (!gameObj.isOver) return null;
    var scores = gameObj.list
        .map(player => ({ player, score: gameObj.playerActivity.get(player).score }))
        .sort((a, b) => b.score - a.score);
    var winnerCount = scores.filter(({ score }) => score > 0 && score == scores[0].score).length;
    return scores.map(({ player, score }, i) => {
        var isWinner = i < winnerCount;
        return { player, score, isWinner, prize: isWinner ? null : gameObj.prizes[i - winnerCount] || LAST_PRIZE };
    });
}

// Why the chosen decks can't be played, or null if they can. Everyone holds ten cards, and those they play are not
// used again until the next question
function findDeckProblem(gameObj, countCards) {
    if (gameObj.blackCards.length == 0) return 'Those decks have no question cards. Please tick another deck.';

    var players = gameObj.list.length;
    var needed = players * (TENCARDS + Math.max(1, ...gameObj.blackCards.map(countCards)));
    if (gameObj.whiteCards.length >= needed) return null;
    return `Those decks have ${gameObj.whiteCards.length} answer cards, but ${players} player${players == 1 ? ' needs' : 's need'} at least ${needed}. Please tick more decks.`;
}

// The active players in this round. Not anyone who joined since it started
function getActiveInRound(gameObj) {
    return gameObj.round.players.list.filter(player => isPlayerActive(gameObj, player));
}

function hasAnswered(gameObj, playerName) {
    var cards = gameObj.round.players.submitted[gameObj.list.indexOf(playerName)];
    return cards != null && cards.length > 0;
}

// Voting opens when this is true. The answers of anyone who has gone away since are still voted on, but do not
// stand in for the answers of those still playing
function hasEveryoneAnswered(gameObj) {
    return getActiveInRound(gameObj).every(player => hasAnswered(gameObj, player));
}

// What the round is waiting for, and which active players have not done it yet.
// `step` changes whenever the wait is for something else
function getHoldUp(gameObj) {
    var round = gameObj.round;
    var active = getActiveInRound(gameObj);
    var name, isDone;
    if (round.isDiscardRound) {
        name = 'discard';
        isDone = player => round.finishedDiscarding.includes(player);
    } else if (!hasEveryoneAnswered(gameObj)) {
        name = 'answer';
        isDone = player => hasAnswered(gameObj, player);
    } else if (!active.every(player => gameObj.votes.has(player))) {
        name = 'vote';
        isDone = player => gameObj.votes.has(player);
    } else {
        name = 'next';
        isDone = player => gameObj.readyForNextRound.has(player);
    }
    return {
        step: [round.roundCount, round.questionNumber, name].join('-'),
        activeCount: active.length,
        players: active.filter(player => !isDone(player))
    };
}

// The players that this one can choose to carry on without, or none. Only someone who is waiting can choose, and
// only once at least half of the players are, so that the first to finish can't hurry everyone else
function getCanCarryOnWithout(gameObj, playerName) {
    var holdUp = getHoldUp(gameObj);
    if (gameObj.isOver) return [];
    var isWaiting = getActiveInRound(gameObj).includes(playerName) && !holdUp.players.includes(playerName);
    return isWaiting && holdUp.players.length * 2 <= holdUp.activeCount ? holdUp.players : [];
}

// The active players who want a different question, and how many it takes. This includes anyone who joined
// during the round, because they are let into it if the question is replaced.
// `latest` is the last of them to have asked, or null
function countRejections(gameObj) {
    var active = gameObj.list.filter(player => isPlayerActive(gameObj, player));
    var rejectedBy = Array.from(gameObj.rejectedBy).filter(player => active.includes(player)); // oldest first
    return {
        count: rejectedBy.length,
        needed: countVotesNeeded(active.length, gameObj.rejectNeeds),
        latest: rejectedBy.length > 0 ? rejectedBy[rejectedBy.length - 1] : null
    };
}

// A question can be rejected until everyone has answered it, as long as there is another to take its place
function canRejectQuestion(gameObj, playerName) {
    return gameObj.allowReject
        && gameObj.list.includes(playerName)
        && isPlayerActive(gameObj, playerName)
        && !gameObj.round.isDiscardRound
        && !hasEveryoneAnswered(gameObj)
        && gameObj.votes.count() == 0
        && !haveQuestionsRunOut(gameObj);
}

function updateScore(gameObj) {
    var playerScores = [];
    for (var player in gameObj.list) { playerScores.push(0); }

    for (var player in gameObj.list) {
        var otherPlayerName = gameObj.list[player];

        if (gameObj.votes.has( otherPlayerName )) {
            var votedFor = gameObj.votes.get( otherPlayerName );
            playerScores[ votedFor ] += 1;
        }
    }

    for (var i in playerScores) {
        updatePlayerScore(gameObj, gameObj.list[i], playerScores[i]);
    }
}

function updatePlayerScore(gameObj, playerName, score){
    var playerActivity = gameObj.playerActivity.get(playerName);
    playerActivity.score += score;
}

const threeHOURS = 10800000;
function purgeOldGames(games, now) {
    //console.log('purging old games ', Date.now());
    // delete games that haven't had activity for pfffft... 3 hours (give them time to have  second breakfast and watch an episode of Game of Thrones)
    var deleteGames = [];
    for (var game in games) {
        if (games[game] == null) continue;
        console.log('purging old games, looking at ', games[game].game);
        var mostRecent = games[game].createdOn; // for a game that nobody joined
        var keys = games[game].playerActivity.keys();
        for (var activity in keys) {
            var act = games[game].playerActivity.get(keys[activity]);
            if (act.lastActivityOn > mostRecent) {
                mostRecent = act.lastActivityOn
                //console.log('purging old games, looking at ', games[game].game);
            }
        }

        var testDate = now - threeHOURS;
        if (mostRecent > 0 && mostRecent < testDate) {
            deleteGames.push(games[game]);
            console.log('purging old games, going to delete ', games[game].game);
        }
    }

    for (var del in deleteGames) {
        var gameObj = deleteGames[del];
        console.log('purging old games, deleting ', gameObj.game);

        delete gameObj.votes;
        delete gameObj.readyForNextRound;
        delete gameObj.playerActivity;
        if (gameObj.heldCards != null) delete gameObj.heldCards;
        var nullMe = games.indexOf(gameObj);
        games[nullMe] = null;
        console.log('purging old games, deleted!');
    }
}

// What the creator can choose in the lobby: whether players can reject questions and vote for a discard round,
// and how many have to agree. See countVotesNeeded()
const DEFAULT_OPTIONS = { allowReject: true, rejectNeeds: 'everyone', allowDiscardVote: true, discardNeeds: 'half' };

// The rules for one set of decks and the games being played with them. Tests can pass their own `shuffle` and
// `now` to get the same result every time.
//
//   allCards         from loadAllDecks()
//   broadcastChange  called with (playerActivity, playerName) whenever a player does something
//   carryOnAfter     how long, in milliseconds, nothing has to happen before those waiting can carry on without
//                    the players they are waiting for
//
// In the functions returned, `pram` is { game, playerName }. The ones that return the round return it as that
// player sees it, or null if they can't do that.
function createRules({ allCards, broadcastChange, carryOnAfter = 30 * 1000, shuffle = shuffleArray, now = Date.now }) {
    const games = []; // null where an old game was purged, so that other positions do not move

    // A game's own cards are numbered from where the shared decks end, and are never added to the shared decks
    function getCardText(gameObj, colour, cardIndex) {
        const deck = allCards[colour].deck;
        return cardIndex < deck.length ? deck[cardIndex] : gameObj.customCards[colour][cardIndex - deck.length];
    }

    // Shuffles the custom cards into the top of the pile, making up about a quarter of it until they run out.
    // Spread through the whole pile, most would never be seen. `atLeast` is the fewest cards to spread them through.
    function shuffleInCustomCards(gameObj, colour, pile, atLeast) {
        const custom = gameObj.customCards[colour].map((text, i) => String(allCards[colour].deck.length + i));
        if (custom.length == 0) return pile;

        const others = Math.max(custom.length * 3, atLeast - custom.length);
        return shuffle([...custom, ...pile.slice(0, others)]).concat(pile.slice(others));
    }

    // Returns the [old, new] cards that were swapped
    function replaceCards(games, gameInfo, pram, cards) {
        var heldCards = games[gameInfo.index].heldCards;
        var heldCardsIndexes = heldCards.get(pram.playerName);

        var removeIndexes = [];
        for (var cardIndex in heldCardsIndexes) {
            var cardDesc = getCardText(games[gameInfo.index], WHITE, heldCardsIndexes[cardIndex]);
            var removeIndex = cards.indexOf(cardDesc);
            if (removeIndex > -1) removeIndexes.push( heldCardsIndexes[cardIndex] );
        }

        var removeIndexesIndexes = []; //yo dawg
        for (var spentIndex in removeIndexes) {
            for (var index in heldCardsIndexes) {
                if (heldCardsIndexes[index] == removeIndexes[spentIndex]) {
                    removeIndexesIndexes.push(index);
                    break;
                }
            }
        }

        var swaps = [];
        for (var removeThisIndexFromHeldCards in removeIndexesIndexes) {
            //console.log('remove this index from heldCardsIndexes' + removeIndexesIndexes[removeThisIndexFromHeldCards]);
            var newCard = getWhiteCard(games, gameInfo, heldCardsIndexes);
            var [oldCard] = heldCardsIndexes.splice(removeIndexesIndexes[removeThisIndexFromHeldCards], 1, newCard);
            swaps.push([oldCard, newCard]);
        }
        return swaps;
    };

    // Puts back the cards played on a question that was rejected. The cards drawn to replace them go to the
    // bottom of the pack.
    function returnPlayedCards(gameObj) {
        gameObj.playedCards.forEach(function(swaps, playerName) {
            var hand = gameObj.heldCards.get(playerName);
            for (const [played, drawn] of swaps.reverse()) {
                var position = hand.indexOf(drawn);
                if (position == -1) continue; // discarded since
                hand[position] = played;
                gameObj.whiteCards.push(drawn);
            }
        });
        gameObj.playedCards.clear();
    }

    function drawQuestion(games, gameInfo) {
        var gameObj = games[gameInfo.index];
        var round = gameObj.round;
        round.question = makeUnderscoresTheSame(getCardText(gameObj, BLACK, getBlackCard(games, gameInfo)));
        round.questionBlankCount = countBlanks(round.question);
        round.questionNumber = gameObj.blackCardIndex; // tells a rejected question from its replacement
        round.players.submitted = [];
        gameObj.rejectedBy = new Set();
        gameObj.playedCards = new Map(); // what replaceCards() returned for each player who has answered
    }

    // A discard round's stand-in for a question
    function askForDiscards(gameObj) {
        var round = gameObj.round;
        round.question = 'Discard these cards:';
        round.questionBlankCount = -1;
        round.questionNumber = null;
        round.finishedDiscarding = []; // names of the players who have
        gameObj.rejectedBy = new Set();
        gameObj.playedCards = new Map();
        gameObj.discardVotes.clear();
    }

    // The round carries on with a new question, once enough players have rejected this one
    function replaceRejectedQuestion(games, gameInfo) {
        var gameObj = games[gameInfo.index];
        var rejections = countRejections(gameObj);
        if (rejections.count < rejections.needed) return;

        returnPlayedCards(gameObj);
        // Nobody has answered the new question, so anyone waiting for the next round can join in now
        gameObj.round.players.list = gameObj.list.slice();
        gameObj.readyForNextRound.clear(); // the page lets them click Next Round while they wait
        drawQuestion(games, gameInfo);

        // What players did to the old question would look as if it were about this one
        for (const player of gameObj.list) {
            if (!isPlayerActive(gameObj, player)) continue;
            var activity = gameObj.playerActivity.get(player);
            activity.lastActivity = 'New card';
            activity.lastActivityOn = now();
        }
    }

    function createDeck(games, gameInfo, decks) {
        console.log('creating deck');

        if (!decks)
            decks = "";

        if (!games[gameInfo.index].selectedDecks || games[gameInfo.index].selectedDecks.length == 0)
            games[gameInfo.index].selectedDecks = decks.split(',').map(m => m.trim());

        const selectedDecksArray = games[gameInfo.index].selectedDecks;
        games[gameInfo.index].blackCards = [];
        games[gameInfo.index].blackCardIndex = 0;
        for (var cardIndex in allCards[BLACK].deck) { 
            if (deckIsSelected(allCards[BLACK], selectedDecksArray, cardIndex))
                games[gameInfo.index].blackCards.push(cardIndex);
        }

        games[gameInfo.index].whiteCards = [];
        games[gameInfo.index].whiteCardIndex = 0;
        for (var cardIndex in allCards[WHITE].deck) { 
            if (deckIsSelected(allCards[WHITE], selectedDecksArray, cardIndex))
                games[gameInfo.index].whiteCards.push(cardIndex);
        }

        games[gameInfo.index].blackCards = shuffle(games[gameInfo.index].blackCards);
        games[gameInfo.index].whiteCards = shuffle(games[gameInfo.index].whiteCards);

        // Everyone's first hand is dealt from the top, so spread custom answers through all of the hands
        const gameObj = games[gameInfo.index];
        gameObj.blackCards = shuffleInCustomCards(gameObj, BLACK, gameObj.blackCards, 0);
        gameObj.whiteCards = shuffleInCustomCards(gameObj, WHITE, gameObj.whiteCards, gameObj.list.length * TENCARDS);
    };

    // For the "Carry on without them" button. `showIn` is how many milliseconds to wait before showing it
    function describeHoldUp(gameObj, playerName) {
        var players = getCanCarryOnWithout(gameObj, playerName);
        if (players.length == 0) return null;
        var times = gameObj.round.players.list.map(player => gameObj.playerActivity.get(player).lastActivityOn);
        var lastChange = Math.max(gameObj.round.createdOn, ...times);
        return { step: getHoldUp(gameObj).step, players, showIn: Math.max(0, lastChange + carryOnAfter - now()) };
    }

    function cloneRound(games, gameInfo, pram) {
        var cloneOfRound = JSON.parse( JSON.stringify(games[gameInfo.index].round) );
        var check = canDoNextRoundCheck(games[gameInfo.index], games[gameInfo.index].roundCount);

        cloneOfRound.heldCards = [];

        var heldCardsSource = games[gameInfo.index].heldCards;
        var cards = heldCardsSource.get(pram.playerName);

        var encodedCards = [];
        for (var cardIndex in cards) {
            encodedCards.push(getCardText(games[gameInfo.index], WHITE, cards[cardIndex]));
        }
        cloneOfRound.heldCards = encodedCards;


        var playerIndex =  cloneOfRound.players.list.indexOf(pram.playerName);
        var playerName = games[gameInfo.index].list[playerIndex];

        cloneOfRound.haveSubmitted = false;
        try {
            cloneOfRound.haveSubmitted = (cloneOfRound.players.submitted[playerIndex].length > 0);
        } catch (err) { cloneOfRound.haveSubmitted = false; }

        if (cloneOfRound.isDiscardRound) cloneOfRound.haveSubmitted = cloneOfRound.finishedDiscarding.includes(pram.playerName);

        cloneOfRound.canVoteYet = hasEveryoneAnswered(games[gameInfo.index]);

        cloneOfRound.rejection = countRejections(games[gameInfo.index]);
        cloneOfRound.rejection.allowed = canRejectQuestion(games[gameInfo.index], pram.playerName);
        cloneOfRound.rejection.haveRejected = games[gameInfo.index].rejectedBy.has(pram.playerName);

        cloneOfRound.isReturning = games[gameInfo.index].returning.has(pram.playerName);
        cloneOfRound.holdUp = describeHoldUp(games[gameInfo.index], pram.playerName);

        cloneOfRound.haveVoted = false;
        cloneOfRound.haveVoted = games[gameInfo.index].votes.has( playerName );
        if (cloneOfRound.haveVoted) {
            cloneOfRound.votedFor = games[gameInfo.index].votes.get( playerName );
        } else {
            cloneOfRound.votedFor = null;
        }

        var voteCount = 0;

        cloneOfRound.players.voted = [];
        for (var player in cloneOfRound.players.list) { cloneOfRound.players.voted.push(false); }

        cloneOfRound.players.readyForNextRound = [];
        for (var player in cloneOfRound.players.list) { cloneOfRound.players.readyForNextRound.push(false); }

        var playerScores = [];
        for (var player in cloneOfRound.players.list) { playerScores.push(0); }

        var playerCount = 0;

        //var encodedList = [];
        cloneOfRound.isActive = isPlayerActive(games[gameInfo.index], playerName);
        for (var player in cloneOfRound.players.list) {
            var otherPlayerName = cloneOfRound.players.list[player];
            //encodedList.push(encodeURIComponent( cloneOfRound.players.list[player]) );
            if (games[gameInfo.index].votes.has( otherPlayerName )) {
                var votedFor = games[gameInfo.index].votes.get( otherPlayerName );
                cloneOfRound.players.voted[player] = true;
                playerScores[ votedFor ] += 1;
                voteCount++;
            } else {
                cloneOfRound.players.voted[player] = false;
            }

            if (isPlayerActive(games[gameInfo.index], cloneOfRound.players.list[player])) {
                playerCount++;
                if (games[gameInfo.index].readyForNextRound.has( otherPlayerName )) {
                    cloneOfRound.players.readyForNextRound[player] = games[gameInfo.index].readyForNextRound.get( otherPlayerName );
                } else {
                    cloneOfRound.players.readyForNextRound[player] = false;
                }
            } else {
                cloneOfRound.players.readyForNextRound[player] = true; //they're "ready" because they're not playing (i.e. don't wait for them)
            }
        }

        var readyForNextRoundCount = 0;
        for (var ready in cloneOfRound.players.readyForNextRound) {
            if (cloneOfRound.players.readyForNextRound[ready]) {
                readyForNextRoundCount++;
            }
        }
        cloneOfRound.haveScores = false;
        cloneOfRound.isLastRound = !cloneOfRound.isDiscardRound && haveQuestionsRunOut(games[gameInfo.index]);
        cloneOfRound.finalScores = getFinalScores(games[gameInfo.index]);

        if (check.allVoted && !cloneOfRound.isDiscardRound) {
            cloneOfRound.scores = playerScores;
            cloneOfRound.haveScores = true;
        } else {
            cloneOfRound.scores = [];
        }

        cloneOfRound.readyForNextRound = false;
        if (cloneOfRound.haveScores) {
            if (cloneOfRound.players.readyForNextRound.indexOf(false) == -1) {
                cloneOfRound.readyForNextRound = true;
            }
        }

        //cloneOfRound.list = encodedList;
        return cloneOfRound;
    };

    function updateActivity(gameObj, playerName, lastActivity){
        var hasThem = gameObj.playerActivity.has(playerName);
        var playerActivity;
        if (hasThem) {
            playerActivity = gameObj.playerActivity.get(playerName);
        } else {
            playerActivity = {};
            playerActivity.score = 0;
            playerActivity.isActive = true;
        }
        playerActivity.lastActivityOn = now();
        playerActivity.lastActivity = lastActivity;
        if (!hasThem) gameObj.playerActivity.set(playerName, playerActivity);
        broadcastChange(playerActivity, playerName);
    }

    function isInGame(pram) {
        return getGameIndex(games, pram).playerInGame;
    }

    // Whether the first round has been created
    function hasStarted(pram) {
        return getGameIndex(games, pram).hasRound;
    }

    // The game this player is in, once its first round has started
    function findRound(pram) {
        var gameInfo = getGameIndex(games, pram);
        return (gameInfo.gameExists && gameInfo.playerInGame && gameInfo.hasRound) ? gameInfo : null;
    }

    // Returns the game, or null if there is no such game
    function joinGame(pram) {
        var gameInfo = getGameIndex(games, pram);
        if (!gameInfo.gameExists) return null;
        var gameObj = games[gameInfo.index];

        // if joining the game after its started
        var cardState = hasCardsBeenDelt(games, gameInfo, pram);
        var playerLateToJoin = (cardState.cardsDelt && !cardState.hasCards);
        if (playerLateToJoin) {
            dealPlayerCards(games, gameInfo, gameObj.heldCards, pram.playerName);
            setPlayerActive(gameObj, pram.playerName, false);
        }

        if (!gameInfo.playerInGame) {
            gameObj.list.push(pram.playerName);
            // Nobody has to wait to join a discard round, because it has no answers or votes to miss
            if (gameObj.round && gameObj.round.isDiscardRound) gameObj.round.players.list.push(pram.playerName);
        }

        updateActivity(gameObj, pram.playerName, playerLateToJoin ? 'Paws' : 'Joined');

        return {
            game: gameObj.game,
            creator: gameObj.creator,
            list: gameObj.list,
            roundCount: gameObj.roundCount
        };
    }

    // Does not add the creator as a player. They join separately. Returns null if another game has the name.
    // A creator who asks again before starting gets the same game, because joining it may have failed
    function createGame(pram) {
        var existing = findGame(pram.game);
        if (existing) {
            var isTheirs = existing.creator === pram.playerName && existing.roundCount == 0;
            return isTheirs ? existing : null;
        }

        var gameObj = {};
        gameObj.game = pram.game;
        gameObj.list = [];
        gameObj.creator = pram.playerName;
        gameObj.createdOn = now();
        gameObj.roundCount = 0;
        gameObj.isOver = false; // true once the questions run out, until somebody plays again
        gameObj.heldCards = null;
        gameObj.customCards = { [WHITE]: [], [BLACK]: [] };
        // The creator can change these when starting the game
        Object.assign(gameObj, DEFAULT_OPTIONS);
        gameObj.votes = new hashmap.HashMap();
        gameObj.readyForNextRound = new hashmap.HashMap();
        gameObj.playerActivity = new hashmap.HashMap();
        gameObj.discardVotes = new Set(); // names of the players who want a discard round
        // Players who are away. The rest of those away chose to be, or somebody chose for them, and come back with a click
        gameObj.leftPage = new Set(); // away because they left the page, so opening it again brings them back
        gameObj.returning = new Set(); // back, but too late for this round, so they join in with the next one
        games.push(gameObj);
        return gameObj;
    }

    // Sets the creator's own cards for this game, replacing any set before. Returns the tidied cards, or
    // { problem }, or null if this player can't set them or the game has started
    function setCustomCards(pram, cards) {
        var gameInfo = getGameIndex(games, pram);
        if (!gameInfo.gameExists) return null;
        var gameObj = games[gameInfo.index];
        if (pram.playerName !== gameObj.creator || gameObj.roundCount > 0) return null;

        const tidied = tidyCustomCards(cards);
        if (!tidied.problem) gameObj.customCards = { [WHITE]: tidied.answers, [BLACK]: tidied.questions };
        return tidied;
    }

    // Every player's page asks for each new round. `current` is the round they are on, so only the first to ask
    // once everyone is ready creates one. `decks` is the chosen deck titles, separated by commas, and `options`
    // has any of DEFAULT_OPTIONS that the creator changed. Both only matter for the first round, which returns
    // { problem } if there are not enough cards to play with.
    function createRound(pram, current, decks, options) {
        var gameInfo = getGameIndex(games, pram);
        if (!gameInfo.gameExists) return null;
        var gameObj = games[gameInfo.index];

        if (canDoNextRoundCheck(gameObj, gameObj.roundCount).waitForPriorRound) return null;

        var initGame = (gameObj.roundCount == 0);
        // Only the creator can make the first round
        var mayCreate = !initGame || pram.playerName === gameObj.creator;

        // Any tom, dick or harry can make subsequent rounds as long as the round hasn't been created already
        if (mayCreate && current == gameObj.roundCount) {
            if (initGame) {
                console.log('Decks:', decks);
                createDeck(games, gameInfo, decks);
                const haveNoCards = gameObj.blackCards.length == 0 && gameObj.whiteCards.length == 0;
                const problem = findDeckProblem(gameObj, card => countBlanks(makeUnderscoresTheSame(getCardText(gameObj, BLACK, card))));
                if (problem) {
                    gameObj.selectedDecks = null; // so that the creator can choose again
                    return haveNoCards ? null : { problem };
                }
                Object.assign(gameObj, DEFAULT_OPTIONS, options);
            }
            var hasStartedRound = startRound(games, gameInfo, initGame);
            if (initGame && hasStartedRound) dealFirstCards(games, gameInfo);
        }

        return gameObj.round ? cloneRound(games, gameInfo, pram) : null;
    }

    // The last question has been played. Its votes are counted now, because there is no next round to do it
    function endGame(gameObj) {
        if (gameObj.isOver) return; // every player's page asks for the next round
        updateScore(gameObj);
        gameObj.isOver = true;
        gameObj.prizes = shuffle(PRIZES.slice()); // now, so that every page shows the same ones
        bringBackReturning(gameObj);
        // Tells every page to show the final scores. Not kept as anyone's last activity
        broadcastChange({ ...gameObj.playerActivity.get(gameObj.list[0]), lastActivity: 'GameOver' }, gameObj.list[0]);
    }

    // Starts again with the same players, decks and options, but reshuffled and with no scores. One click does it for
    // everyone. Returns null if the game is not over, perhaps because somebody else has just clicked
    function playAgain(pram) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];
        if (!gameObj.isOver) return null;

        gameObj.isOver = false;
        gameObj.roundCount = 0;
        gameObj.discardVotes.clear();
        for (const player of gameObj.list) {
            var activity = gameObj.playerActivity.get(player);
            activity.score = 0;
            activity.lastActivity = 'New game';
            activity.lastActivityOn = now();
        }
        gameObj.leftPage.delete(pram.playerName);
        setPlayerActive(gameObj, pram.playerName, true);

        createDeck(games, gameInfo);
        startRound(games, gameInfo, true);
        dealFirstCards(games, gameInfo);
        updateActivity(gameObj, pram.playerName, 'New game');
        return cloneRound(games, gameInfo, pram);
    }

    // Returns false if there are no questions left
    function startRound(games, gameInfo, initGame) {
        console.log('allocating round info');

        var gameObj = games[gameInfo.index];
        var isDiscardRound = !initGame && isDiscardRoundNext(gameObj);
        if (haveQuestionsRunOut(gameObj)) {
            // HAVE RUN OUT OF CARDS!!!!!
            if (!initGame) endGame(gameObj);
            return false;
        }

        //update scores from previous round, before its votes are cleared
        if (!initGame) updateScore(gameObj);

        var roundObj = {};
        roundObj.isDiscardRound = isDiscardRound;
        roundObj.players = { list:[], submitted:[], voted :[], readyForNextRound: [] };
        // A copy, so that nobody waits for someone who joins during the round
        roundObj.players.list = JSON.parse( JSON.stringify(gameObj.list) );
        roundObj.game = gameObj.game; //(this is the game name)
        roundObj.createdOn = now();
        roundObj.roundCount = ( ++gameObj.roundCount );

        gameObj.votes.clear();
        gameObj.readyForNextRound.clear();
        gameObj.round = roundObj;
        bringBackReturning(gameObj);
        if (isDiscardRound) askForDiscards(gameObj);
        else drawQuestion(games, gameInfo);
        return true;
    }

    function dealFirstCards(games, gameInfo) {
        console.log('dealing first cards');
        var gameObj = games[gameInfo.index];
        gameObj.heldCards = new hashmap.HashMap();
        for (const player of gameObj.round.players.list) {
            dealPlayerCards(games, gameInfo, gameObj.heldCards, player);
        }
    }

    function getRound(pram) {
        var gameInfo = findRound(pram);
        return gameInfo && cloneRound(games, gameInfo, pram);
    }

    // `questionNumber` is the question being answered, so that an answer sent just as that question is rejected
    // is not used for the next one. Not checked if left out.
    function submitAnswer(pram, cardsSubmitted, questionNumber) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];
        if (gameObj.round.isDiscardRound || gameObj.isOver) return null;
        if (questionNumber !== undefined && questionNumber !== gameObj.round.questionNumber) return null;

        var blankCount = gameObj.round.questionBlankCount;
        var rightCardsSubmitted = (cardsSubmitted.length == blankCount);
        var anyCardsAllowed = (blankCount == -1 && cardsSubmitted.length > 0);
        if (!rightCardsSubmitted && !anyCardsAllowed) return null;

        var submitted = gameObj.round.players.submitted;
        updateActivity(gameObj, pram.playerName, 'Answered');

        submitted[gameObj.list.indexOf(pram.playerName)] = JSON.parse( JSON.stringify(cardsSubmitted) );
        var swaps = replaceCards(games, gameInfo, pram, cardsSubmitted);
        gameObj.playedCards.set(pram.playerName, (gameObj.playedCards.get(pram.playerName) || []).concat(swaps));
        return cloneRound(games, gameInfo, pram);
    }

    // Asks for a different question. `questionNumber` is the one being rejected, so that a late click does not
    // count against its replacement.
    function rejectQuestion(pram, questionNumber) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];
        if (questionNumber !== gameObj.round.questionNumber) return null;
        if (!canRejectQuestion(gameObj, pram.playerName)) return null;

        gameObj.rejectedBy.add(pram.playerName);
        updateActivity(gameObj, pram.playerName, 'Rejected');
        replaceRejectedQuestion(games, gameInfo);
        return cloneRound(games, gameInfo, pram);
    }

    // Finishes this player's discard round. `cards` can be empty, to keep every card
    function discard(pram, cards) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];
        var round = gameObj.round;
        if (!round.isDiscardRound || !round.players.list.includes(pram.playerName)) return null;
        if (round.finishedDiscarding.includes(pram.playerName)) return null;

        replaceCards(games, gameInfo, pram, cards);
        round.finishedDiscarding.push(pram.playerName);
        endDiscardRound(games, gameInfo);
        updateActivity(gameObj, pram.playerName, 'Discarded');
        return cloneRound(games, gameInfo, pram);
    }

    // A discard round has no votes and no Next Round button. The next round starts once everyone active has finished
    function endDiscardRound(games, gameInfo) {
        var gameObj = games[gameInfo.index];
        if (!gameObj.round.isDiscardRound) return;

        var active = getActiveInRound(gameObj);
        if (active.length == 0) return; // carries on when somebody comes back
        if (active.every(player => gameObj.round.finishedDiscarding.includes(player))) startRound(games, gameInfo, false);
    }

    // Asks for the next round to be a discard round, or takes that back. Returns the same as getPlayers()
    function voteToDiscard(pram, wanted) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];
        if (!canVoteToDiscard(gameObj)) return null;
        if (gameObj.round.isDiscardRound || !isPlayerActive(gameObj, pram.playerName)) return null;

        if (wanted) gameObj.discardVotes.add(pram.playerName);
        else gameObj.discardVotes.delete(pram.playerName);

        // Not kept as the player's last activity, which others use to see who they are waiting for
        broadcastChange({ ...gameObj.playerActivity.get(pram.playerName), lastActivity: 'DiscardVote' }, pram.playerName);
        return getPlayers(pram.game);
    }

    // `vote` is the position in the game's list of the player being voted for. Returns whether it counted
    function submitVote(pram, vote) {
        var gameInfo = getGameIndex(games, pram);
        if (!gameInfo.gameExists || !gameInfo.playerInGame) return false;
        var gameObj = games[gameInfo.index];
        if (gameObj.isOver || gameObj.round && gameObj.round.isDiscardRound) return false;
        if (!Number.isInteger(vote) || !(vote in gameObj.list)) return false;

        gameObj.votes.set(pram.playerName.toString(), vote);
        updateActivity(gameObj, pram.playerName, 'Voted');
        return true;
    }

    // Says that this player is ready for the round after `current`
    function readyForNextRound(pram, current) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];

        // if the game round is already created don't worry about it
        // hint: Next Round is clicked by all three players and the last of the three triggers the
        // CreateRound. The other two still click Next Round but this is from the previous round

        if (current == gameObj.roundCount) {
            gameObj.readyForNextRound.set(pram.playerName.toString(), true);
            updateActivity(gameObj, pram.playerName, 'Next');
        } else if (current == 0) {
            updateActivity(gameObj, pram.playerName, 'Next');
        }

        return cloneRound(games, gameInfo, pram);
    }

    function bringBackReturning(gameObj) {
        gameObj.returning.forEach(player => setPlayerActive(gameObj, player, true));
        gameObj.returning.clear();
    }

    // Whether everyone else would have to go back a step for this player, who is away: from voting to answering
    // when somebody has already voted, or from the scores to voting
    function isTooLateForRound(gameObj, playerName) {
        var active = getActiveInRound(gameObj);
        if (gameObj.isOver || gameObj.round.isDiscardRound || active.length == 0) return false;
        if (!gameObj.round.players.list.includes(playerName)) return false; // nobody waits for them anyway
        if (!hasAnswered(gameObj, playerName)) return gameObj.votes.count() > 0;
        return !gameObj.votes.has(playerName) && active.every(player => gameObj.votes.has(player));
    }

    function comeBack(gameObj, playerName) {
        gameObj.leftPage.delete(playerName);
        if (!isPlayerActive(gameObj, playerName)) {
            if (isTooLateForRound(gameObj, playerName)) gameObj.returning.add(playerName);
            else setPlayerActive(gameObj, playerName, true);
        }
        updateActivity(gameObj, playerName, 'Back');
    }

    // Stops waiting for these players, and carries on with whatever was only waiting for them
    function goAway(games, gameInfo, players) {
        var gameObj = games[gameInfo.index];
        for (const player of players) {
            gameObj.returning.delete(player);
            setPlayerActive(gameObj, player, false);
        }
        // With nobody left to finish the round, there is nothing for those who are back to wait for
        if (getActiveInRound(gameObj).length == 0) bringBackReturning(gameObj);

        if (gameObj.round.isDiscardRound) endDiscardRound(games, gameInfo);
        else startRoundIfReady(games, gameInfo);
        for (const player of players) updateActivity(gameObj, player, 'Away');
        // With fewer to count, those who have rejected the question may now be enough
        if (gameObj.list.some(player => canRejectQuestion(gameObj, player))) replaceRejectedQuestion(games, gameInfo);
    }

    // Usually the last player to press Next Round starts it, but they may be the one who has gone
    function startRoundIfReady(games, gameInfo) {
        var gameObj = games[gameInfo.index];
        if (getActiveInRound(gameObj).length == 0) return;
        if (!canDoNextRoundCheck(gameObj, gameObj.roundCount).waitForPriorRound) startRound(games, gameInfo, false);
    }

    // Their page has closed, or stopped answering
    function playerLeft(pram) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return;
        var gameObj = games[gameInfo.index];
        var isBack = gameObj.returning.has(pram.playerName);
        if (!isBack && !isPlayerActive(gameObj, pram.playerName)) return; // away already

        gameObj.leftPage.add(pram.playerName);
        goAway(games, gameInfo, [pram.playerName]);
    }

    // Their page is open. Only brings back those who are away because it was not
    function playerSeen(pram) {
        var gameInfo = findRound(pram);
        if (gameInfo && games[gameInfo.index].leftPage.has(pram.playerName)) comeBack(games[gameInfo.index], pram.playerName);
    }

    // Stops waiting for `players`, those of them who are still holding everyone up. `step` is what the player asking
    // was waiting for, so that a late click does nothing
    function carryOnWithout(pram, step, players) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];
        if (step !== getHoldUp(gameObj).step) return null;

        var without = getCanCarryOnWithout(gameObj, pram.playerName).filter(player => players.includes(player));
        if (without.length == 0) return null;
        goAway(games, gameInfo, without);
        return cloneRound(games, gameInfo, pram);
    }

    // Nobody waits for a player who is not active
    function setActive(pram, active) {
        var gameInfo = findRound(pram);
        if (!gameInfo) return null;
        var gameObj = games[gameInfo.index];

        if (active) comeBack(gameObj, pram.playerName);
        else goAway(games, gameInfo, [pram.playerName]);
        return cloneRound(games, gameInfo, pram);
    }

    // The game with this name, or undefined
    function findGame(name) {
        return games.find(gameObj => gameObj != null && gameObj.game == name);
    }

    // Everyone in a game and what they last did, or null if there is no such game
    function getPlayers(name) {
        var gameObj = findGame(name);
        if (!gameObj) return null;

        var list = gameObj.list.filter(player => gameObj.playerActivity.has(player));
        return {
            activity: list.map(player => gameObj.playerActivity.get(player)),
            list: list,
            discardVotes: countDiscardVotes(gameObj),
            allowDiscardVote: gameObj.roundCount == 0 ? gameObj.allowDiscardVote : canVoteToDiscard(gameObj),
            game: name,
            roundCount: gameObj.roundCount
        };
    }

    // The names of every game, or of the games that one player is in
    function getGameNames(playerName) {
        return games
            .filter(gameObj => gameObj != null && (playerName === undefined || gameObj.list.indexOf(playerName) > -1))
            .map(gameObj => gameObj.game);
    }

    return {
        joinGame, createGame, setCustomCards, createRound, getRound, submitAnswer, rejectQuestion, discard, voteToDiscard, submitVote, readyForNextRound, playAgain,
        setActive, playerLeft, playerSeen, carryOnWithout, isInGame, hasStarted, findGame, getPlayers, getGameNames,
        purgeOldGames: () => purgeOldGames(games, now())
    };
}

module.exports = { createRules, countBlanks, threeHOURS, PRIZES, LAST_PRIZE };
