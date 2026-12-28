// The decks: reading the card files, and tidying up the blanks in the questions.
'use strict';

const fs = require('fs');
const hashmap = require('../hashmap-2.0.4/hashmap');

// Positions in the list that loadAllDecks() returns
const WHITE = 0;
const BLACK = 1;

const TheOneWeWant = '______';
function makeUnderscoresTheSame(question) {

    // WIP
    const punctuation = [' ','"','“','”','!','?',':',';','#','.',',','-'];
    const expressionForPunctuation = [' ','"','“','”','\!','\?','\:',';','#','\.',',','-'];
    //var regexp = new RegExp("/[A-Z|a-z]_{7,14}\./g");
    //delete regexp;
    // WIP


     // accomodate the regular expression a little
    //question = question;
    if (question.substr(question.length-1, 1) == '_')
        question += ' ';

    if (question.substr(0, 1) == '_')
        question = ' ' + question

    question = question.replace('“', '"');
    question = question.replace('”', '"');

    question = question.replace(/ _{7,14}\./g, ' '+TheOneWeWant+'.');
    question = question.replace(/ _{7,14}\?/g, ' '+TheOneWeWant+'?');
    question = question.replace(/ _{7,14}\!/g, ' '+TheOneWeWant+ '!');
    question = question.replace(/ _{7,14};/g, ' '+TheOneWeWant+';');
    question = question.replace(/ _{7,14}\:/g, ' '+TheOneWeWant+':');
    question = question.replace(/ _{7,14} /g, ' '+TheOneWeWant+' ');
    question = question.replace(/ _{7,14},/g, ' '+TheOneWeWant+',');
    question = question.replace(/ _{7,14}"/g, ' '+TheOneWeWant+'"');
    question = question.replace(/ _{7,14}-/g, ' '+TheOneWeWant+'-');

    question = question.replace(/"_{7,14}\./g, '"'+TheOneWeWant+'.');
    question = question.replace(/"_{7,14}\?/g, '"'+TheOneWeWant+'?');
    question = question.replace(/"_{7,14}\!/g, '"'+TheOneWeWant+ '!');
    question = question.replace(/"_{7,14};/g, '"'+TheOneWeWant+';');
    question = question.replace(/"_{7,14}\:/g, '"'+TheOneWeWant+':');
    question = question.replace(/"_{7,14} /g, '"'+TheOneWeWant+' ');
    question = question.replace(/"_{7,14},/g, '"'+TheOneWeWant+',');
    question = question.replace(/"_{7,14}"/g, '"'+TheOneWeWant+'"');
    question = question.replace(/"_{7,14}-/g, '"'+TheOneWeWant+'-');

    question = question.replace(/ _{1,5}\./g, ' '+TheOneWeWant+'.');
    question = question.replace(/ _{1,5}\?/g, ' '+TheOneWeWant+'?');
    question = question.replace(/ _{1,5}\!/g, ' '+TheOneWeWant+ '!');
    question = question.replace(/ _{1,5};/g, ' '+TheOneWeWant+';');
    question = question.replace(/ _{1,5}\:/g, ' '+TheOneWeWant+':');
    question = question.replace(/ _{1,5} /g, ' '+TheOneWeWant+' ');
    question = question.replace(/ _{1,5},/g, ' '+TheOneWeWant+',');
    question = question.replace(/ _{1,5}"/g, ' '+TheOneWeWant+'"');
    question = question.replace(/ _{1,5}-/g, ' '+TheOneWeWant+'-');

    question = question.replace(/"_{1,5}\./g, '"'+TheOneWeWant+'.');
    question = question.replace(/"_{1,5}\?/g, '"'+TheOneWeWant+'?');
    question = question.replace(/"_{1,5}\!/g, '"'+TheOneWeWant+ '!');
    question = question.replace(/"_{1,5};/g, '"'+TheOneWeWant+';');
    question = question.replace(/"_{1,5}\:/g, '"'+TheOneWeWant+':');
    question = question.replace(/"_{1,5} /g, '"'+TheOneWeWant+' ');
    question = question.replace(/"_{1,5},/g, '"'+TheOneWeWant+',');
    question = question.replace(/"_{1,5}"/g, '"'+TheOneWeWant+'"');
    question = question.replace(/"_{1,5}-/g, '"'+TheOneWeWant+'-');

    return question.trim();
};


// Hello

//    _                 _______          _
//   | |               | |  _  \        | |
//   | | ___   __ _  __| | | | |___  ___| | __
//   | |/ _ \ / _` |/ _` | | | / _ \/ __| |/ /
//   | | (_) | (_| | (_| | |/ /  __/ (__|   <
//   |_|\___/ \__,_|\__,_|___/ \___|\___|_|\_\

function loadDeckSimple(tags, getIndexVar, file, colour /*'black' 'white' or 'mixed' for unknown*/, startDeckTitle, doAcceptCard, doHasDeckInfo, doSetDeckInfo) {
    var doUnderscoreTest = false;

    var buffer = fs.readFileSync(file, 'utf8');

    const startTrigger = 'Cards Against Humanity:';
    console.log('bytes read:', buffer.length);
    var bigString = buffer.toString();
    var arrayOfLines = bigString.match(/[^\r\n]+/g); //http://stackoverflow.com/questions/5034781/js-regex-to-split-by-line

    var makeDeckInfo = function(tags) {
        return { startIndex:0, endIndex:0, tags:tags };
    };

    var makeDeckTitle = function (deckTitle, colour) {
        var key = deckTitle.trim() + ' (' + colour + ')';
        var count = 0;
        while (doHasDeckInfo(colour, key)) {
            key += ' and another';
            count++;
        }
        return key;
    };

    var deckTitle = makeDeckTitle(startDeckTitle, colour);
    var deckInfo = makeDeckInfo(tags);
    //var cardNo = startCardNo;
    var setStartIndex = true;
    var setEndIndex = false;
    var lastDecentLineNo = 0;
    var isBlackCard = false;
    for (var lineIndex in arrayOfLines) {
        var line = arrayOfLines[lineIndex].trim();
        if (line.length == 0) continue;

        if (line.substr(0, startTrigger.length) === startTrigger) {
            if (setEndIndex) {
                deckInfo.endIndex = lastDecentLineNo;
                console.log('Deck: ' + deckTitle);

                doSetDeckInfo(colour, deckTitle, deckInfo);
                deckInfo = makeDeckInfo(tags);
            }

            var possibleDeckTitle = line
                .substr(startTrigger.length)
                .trim();

            if (possibleDeckTitle.length > 0) {
                deckTitle = makeDeckTitle(possibleDeckTitle, colour);
            } else {
                deckTitle = startDeckTitle;
            }

            setStartIndex = true;
            setEndIndex = true;
        }
        else {
            // underscores test
            isBlackCard = (colour == 'black') || (colour == 'mixed' &&  (line.indexOf('_') > -1 || line.indexOf('?') == line.length-1));
            if (isBlackCard) {
                var testLine = makeUnderscoresTheSame(line);
                //If any underscores after this we failed at making them standard
                var failed = testLine
                        .replace(/______/g, 'XXXXXX')
                        .indexOf('_') > -1 ? true : false;

                if (failed) {
                    console.log('ERROR ERIC:'+testLine);
                }

                line = testLine;
            }

            if (doAcceptCard(isBlackCard, line)) {
                if (setStartIndex) {
                    deckInfo.startIndex = getIndexVar(isBlackCard, false);
                    setStartIndex = false;
                    setEndIndex = true;
                }

                lastDecentLineNo = getIndexVar(isBlackCard, false);
                getIndexVar(isBlackCard, true);
            }
        }
    }

    if (setEndIndex) {
        deckInfo.endIndex = lastDecentLineNo;
        setEndIndex = false;
        doSetDeckInfo(colour, deckTitle, JSON.parse(JSON.stringify(deckInfo)));
    }

    bigString = '';
    arrayOfLines = 0;
}

/*


    //loadDeckSimple(getIndexVar,'./cards/CaHCrabsAdjustHumidityBlack.txt', 'black', 'Crabs Adjust Humidity', addCard, hasDeckInfo, setDeckInfo);
    //loadDeckSimple(getIndexVar,'./cards/CaHCrabsAdjustHumidityWhite.txt', 'white','Crabs Adjust Humidity', addCard, hasDeckInfo, setDeckInfo);
    //loadDeckSimple(getIndexVar,'./cards/CaHHolidaySpecialsMixed.txt', 'mixed', 'Holiday Special', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple(getIndexVar, './cards/CaHExpansionsBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple(getIndexVar, './cards/CaHExpansionsWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple(getIndexVar,'./cards/CaHUkMainBlack.txt', 'black', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple(getIndexVar,'./cards/CaHUkMainWhite.txt', 'white', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple(getIndexVar,'./cards/CaHExpansion90sBlack.txt', 'black', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple(getIndexVar,'./cards/CaHExpansion90sWhite.txt', 'white', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple(getIndexVar, './cards/CaHJamieQBlack.txt', 'black', 'Jamie Q', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple(getIndexVar, './cards/CaHJamieQWhite.txt', 'white', 'Jamie Q', addCard, hasDeckInfo, setDeckInfo);

    // loadDeckSimple(getIndexVar,'./cards/CaHDevOpsAgainstHumanityBlack.txt', 'black', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);
    // loadDeckSimple(getIndexVar,'./cards/CaHDevOpsAgainstHumanityWhite.txt', 'white', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);

 */ 

// The decks to choose from in the lobby
function getDeckList(allCards) {
    //const decklist = allCards[WHITE].deckInfo.keys().concat(allCards[BLACK].deckInfo.keys())
    //    .map(m => m.replace(" (white)", "").replace(" (black)", ""));    
    //const uniqueArray = [...new Set(decklist)];
    //return uniqueArray;

    const deckDetails = allCards[WHITE].deckInfo.keys().map(function( value, index) {
        return {
            selected:true,
            tags: allCards[WHITE].deckInfo.get(value).tags.split(',').join(', '), 
            title:value.replace(" (white)", "")
        };
    });

    return deckDetails;
}

// Reads every deck. Returns the white cards at [WHITE] and the black cards at [BLACK]: `deck` is one long
// list of cards, and `deckInfo` says where in it each deck starts and ends.
function loadAllDecks() {
    const allCards = [ {deck: [], deckInfo: new hashmap.HashMap(/*deckTitle, deckInfo*/)},
                       {deck: [], deckInfo: new hashmap.HashMap(/*deckTitle, deckInfo*/)} ];

    var addCard = function(isBlackCard, card) {
        if (isBlackCard)
            allCards[BLACK].deck.push(card);
        else
            allCards[WHITE].deck.push(card);

        return true;
    }
    var hasDeckInfo = function(colour, deckTitle) {
        switch (colour) {
            case 'black': return allCards[BLACK].deckInfo.has(deckTitle);
            case 'white': return allCards[WHITE].deckInfo.has(deckTitle);

            case 'mixed':
            default:
                return ( allCards[BLACK].deckInfo.has(deckTitle)
                         || allCards[WHITE].deckInfo.has(deckTitle) );
        }
    }
    var setDeckInfo = function(colour, deckTitle, deckInfo) {
        switch (colour) {
            case 'black':
                allCards[BLACK].deckInfo.set(deckTitle, deckInfo);
                break;

            case 'white':
                allCards[WHITE].deckInfo.set(deckTitle, deckInfo);
                break;

            case 'mixed':
            default:
                if (!allCards[BLACK].deckInfo.has(deckTitle))
                    allCards[BLACK].deckInfo.set(deckTitle, deckInfo);

                if (!allCards[WHITE].deckInfo.has(deckTitle))
                    allCards[WHITE].deckInfo.set(deckTitle, deckInfo);

                break;
        }
        return true;
    }

    var startWhiteCardNo = 0;
    var startBlackCardNo = 0;

    var getIndexVar = function(isBlackCard, incrementItToo) {
        if (isBlackCard)
            return (incrementItToo) ? startBlackCardNo++ : startBlackCardNo;
        else
            return (incrementItToo) ? startWhiteCardNo++ : startWhiteCardNo;
    };



// DEBUG
//    loadDeckSimple('expansion,test', getIndexVar,'./cards/testQuestions.txt', 'black', 'Test cards', addCard, hasDeckInfo, setDeckInfo);
//    loadDeckSimple('expansion,test', getIndexVar, './cards/testAnswers.txt', 'white', 'Test cards', addCard, hasDeckInfo, setDeckInfo);
// DEBUG

    /////////loadDeckSimple(getIndexVar, './cards/CaHExpansionsBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    /////////loadDeckSimple(getIndexVar, './cards/CaHExpansionsWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
	
    loadDeckSimple('country,AU', getIndexVar, './cards/CaHAustraliaMainBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('country,AU', getIndexVar, './cards/CaHAustraliaMainWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,crabs', getIndexVar, './cards/CaHCrabsAdjustHumidityBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,crabs', getIndexVar, './cards/CaHCrabsAdjustHumidityWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,devops', getIndexVar, './cards/CaHDevOpsAgainstHumanityBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,devops', getIndexVar, './cards/CaHDevOpsAgainstHumanityWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,90s', getIndexVar,'./cards/CaHExpansion90sBlack.txt', 'black', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,90s', getIndexVar,'./cards/CaHExpansion90sWhite.txt', 'white', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('country,CA', getIndexVar, './cards/CaHExpansionCanadianConversionBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('country,CA', getIndexVar, './cards/CaHExpansionCanadianConversionWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,houseofcards', getIndexVar, './cards/CaHExpansionHouseOfCardsBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,houseofcards', getIndexVar, './cards/CaHExpansionHouseOfCardsWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,pax', getIndexVar, './cards/CaHExpansionOopsBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,pax', getIndexVar, './cards/CaHExpansionOopsWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,pax', getIndexVar, './cards/CaHExpansionPaxVariousBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,pax', getIndexVar, './cards/CaHExpansionPaxVariousWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,reject', getIndexVar, './cards/CaHExpansionRejectPackBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,reject', getIndexVar, './cards/CaHExpansionRejectPackWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
  
    loadDeckSimple('expansion,science', getIndexVar, './cards/CaHExpansionScienceBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,science', getIndexVar, './cards/CaHExpansionScienceWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion', getIndexVar, './cards/CaHExpansionsBlack.txt', 'black', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion', getIndexVar, './cards/CaHExpansionsWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);

    loadDeckSimple('expansion,box', getIndexVar, './cards/CaHExpansionBoxWhite.txt', 'white', 'Expansions', addCard, hasDeckInfo, setDeckInfo);
    
    loadDeckSimple('country,UK', getIndexVar,'./cards/CaHUkMainBlack.txt', 'black', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('country,UK', getIndexVar,'./cards/CaHUkMainWhite.txt', 'white', 'UK/AU Main Deck', addCard, hasDeckInfo, setDeckInfo);
	
    loadDeckSimple('expansion,qanon', getIndexVar, './cards/CaHJamieQBlack.txt', 'black', 'Q-tard', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,qanon', getIndexVar, './cards/CaHJamieQWhite.txt', 'white', 'Q-tard', addCard, hasDeckInfo, setDeckInfo); 

    loadDeckSimple('expansion,2020', getIndexVar, './cards/CaH2020ExpansionBlack.txt', 'black', '2020', addCard, hasDeckInfo, setDeckInfo);
    loadDeckSimple('expansion,2020', getIndexVar, './cards/CaH2020ExpansionWhite.txt', 'white', '2020', addCard, hasDeckInfo, setDeckInfo);

    return allCards;
}

module.exports = { WHITE, BLACK, loadAllDecks, getDeckList, makeUnderscoresTheSame };
