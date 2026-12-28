# Later work: split the server into decks, rules and routes

**Status:** not started. **Risk:** medium.
**Do last:** after the full-round test exists, the server crash and file leak fix ([PR 5](https://github.com/PunkUnicorn/VirtualCards/pull/5)) is merged, and preferably after the [game page work](game-page-drawing-and-submitting.md).

These notes describe commit `86450a2` (December 2026), before the crash and file leak fix. That fix changes `server.js`, so check these notes against the code before starting. Code is referred to by function name because line numbers will move.

## The problem

`server.js` is about 1,850 lines holding card loading, game rules, web routes and live updates. Many rules are written inside `handleRequest()`, so they cannot be tested without starting a server and playing through it. Loading the file also reads every deck and starts listening straight away.

The aim is that **the game rules can be tested by calling functions, and nothing changes for players.** This is a move, not a rewrite: `node server.js` still starts the game, and every route and reply stays the same.

## Suggested layout

```
server.js            starts everything: load decks, create the server, listen, purge timer
server/decks.js      reading card files, deck list, tidying up blanks
server/rules.js      games, players, dealing, answers, votes, scores, rounds
server/routes.js     reading the request, calling the rules, writing the reply
server/live.js       the /Auto connections and broadcasting
```

| New file | What moves there |
| --- | --- |
| `decks.js` | `allCards`, `loadDeckSimple()`, `loadAllDecks()`, `getDeckList()`, `makeUnderscoresTheSame()`, `afterLoadDumpDecks()` |
| `rules.js` | `getGameIndex()`, `createDeck()`, `getWhiteCard()`, `getBlackCard()`, `dealPlayerCards()`, `replaceCards()`, `hasCardsBeenDelt()`, `canDoNextRoundCheck()`, `cloneRound()`, `updateScore()`, `updatePlayerScore()`, `isPlayerActive()`, `setPlayerActive()`, `updateActivity()`, `purgeOldGames()`, and the rules now written inside `handleRequest()` |
| `routes.js` | `handleRequest()`, `preamble()`, `getGame()`, `getPlayer()`, `getCards()`, `getVote()`, `getCurrent()`, `getActive()`, `doPageFile()` |
| `live.js` | `openConnections`, `addClientConnection()`, `takeClientConnection()`, `removeResFromConnections()`, `broadcastChange()` |

`stringToHash()` and `getPlayerChecksum()` are only used to check player names, so they can go with the routes. Both pages have their own copy of `stringToHash()`, and all three must give the same result. `String.prototype.hashCode` is unused.

### Rules currently hidden inside routes

- **Joining** (`doJoinGame`): dealing a hand to someone who joins late.
- **Creating a round** (`doCreateRound`): who may create it, scoring the previous round, picking the question, clearing votes, first deal.
- **How many cards a question needs** (`phaseThreeRoundWeGoAgain`): this depends only on the question text, so it is the easiest rule to extract and test.
- **Submitting an answer** (`doSubmitAnswerChecks` and the code after it).
- **Discarding, voting and being ready for the next round.**

## What has to stay the same

The pages depend on these replies, including the odd ones. Unless a row says otherwise, replies are JSON sent as `text/plain` with status 200.

| Route | What to preserve |
| --- | --- |
| `/JoinGame` | If the game does not exist, the reply names a different game (`WTF!!!1`). The lobby relies on that mismatch to know it should create one. |
| `/CreateGame` | Returns the new game. It does not add the creator as a player; the lobby joins separately. |
| `/CreateRound` | Returns the round as that player sees it, or plain text if the round cannot be created. The game page sends it as a POST and the lobby as a GET, and both must work. |
| `/UpdateRound`, `/NextRound`, `/SubmitAnswer`, `/Discard`, `/Active` | Return the round as that player sees it, from `cloneRound()`. |
| `/UpdateRound` | Returns the plain text `error` if the player or game is unknown, or the first round has not started. The page checks for that exact word. |
| `/SubmitAnswer` | A rejected answer gets an empty reply. |
| `/SubmitVote` | The success reply looks like JSON but is not valid JSON. The page ignores the text. |
| `/Players` | Players and their activity. Empty if the game is unknown. |
| `/GetDeckList` | Sent as `application/json`. |
| `/Auto` | A stream that stays open. Every other route must finish its reply. |
| `/PlayRoundUi` | Sends `VirtualCards.html`. |
| `/`, and anything unmatched | Sends `index.html`, or the matching static file. |
| `/Games`, `/DumpGames`, `/DumpPlayer` | Not used by either page. Ask Matthew whether to keep them. |

## Easy things to break

- **Accidental globals.** Several functions assign to variables that were never declared: `arrayOfLines`, `retObj` in `canDoNextRoundCheck()`, `playerActivity` in `updateActivity()` and `updatePlayerScore()`, and `i` and `char` in `stringToHash()`. This works in today's plain scripts but fails under `'use strict'` or `import`/`export`. Declare them first, and use `require`.
- **Shared variables in `handleRequest()`.** Its `var` declarations belong to the whole function, not to one `case`. For example `/JoinGame` assigns `pram`, which is declared under a different route. Give each route its own function and variables.
- **Player position is an id.** `submitted` answers, votes and scores all use a player's position in the game's `list`. Never sort it or remove anyone from it.
- **The round has its own copy of the player list.** Someone joining late is in the game's list but not the round's, so nobody waits for them until the next round.
- **Scores are added when the next round is created**, not when votes come in. `updateScore()` must run before the votes are cleared.
- **Only one `/CreateRound` may win.** Every player's page sends it. Comparing `Current` with `roundCount` stops extra rounds being created.
- **Card positions are text.** `createDeck()` stores them from a `for...in` loop, so they are `"12"` and not `12`. Be careful with `===`.
- **Deleted games leave a `null` in `games`** so other positions do not move. Every loop has to skip them.
- **Deck order matters.** Each deck is recorded as a start and end position in one long list, so cards must stay in the order they were loaded.
- **Rules trigger live updates.** `updateActivity()` calls `broadcastChange()` directly. Pass that function in, so that tests can supply an empty one.
- **Randomness and time.** Let tests supply the shuffle and the current time, so results are repeatable.
- **Only listed files can be downloaded.** `doPageFile()` serves only what is in `PUBLIC_FILES` and `PUBLIC_FOLDERS` in `server.js`. `server/` is private without any extra rule. A new page, or a new folder of things a page uses, has to be added.
- **Node versions disagree.** `package.json` asks for Node 20, but the Azure pipelines and GitHub workflows build with Node 10. Node's built-in test runner needs 18 or later, so line these up before running tests in the build.

## Known faults to leave for separate changes

Fixing these during the move would make it hard to tell whether the move itself broke something.

- Running out of cards is not handled. The code has two placeholder comments, `HAVE RUN OUT OF CARDS`. Hands get empty cards, and when no question is left the next round is never created.
- Live updates go to every connected player in every game, and do not say which game they are about.
- Live connections are stored by player name alone, so a second tab, or a player with the same name in another game, gets no updates.
- A vote is accepted before everyone has answered, and an answer can be changed after it is submitted. Only the page discourages this.
- Card counts come from finding words such as "one" or "two" anywhere in some questions, so "one" inside "everyone" would count.
- `purgeOldGames()` never removes a game that was created but not joined.

## Suggested steps

Make each step its own pull request, and run the full-round test after each.

1. **Pin down current behaviour.** Record the replies for the routes above, including the odd ones, as tests.
2. **Make the code safe to move.** Declare the accidental globals. Only start the server when the file is run directly (`require.main === module`).
3. **Move the decks.** They depend on nothing else. Turn `TEST_makeUnderscoresTheSame()`, which currently prints its results at every start, into a proper test.
4. **Move the live updates**, and pass `broadcastChange()` into the rules.
5. **Move the rules one at a time**, starting with how many cards a question needs, then scoring, `canDoNextRoundCheck()`, `cloneRound()`, dealing, and round creation. Add tests as each one moves.
6. **Move the routes**, one function per route, leaving `server.js` as the start-up file.

Avoid adding a web framework, replacing the bundled `hashmap`, or changing how games are stored as part of this work. Each is a separate decision.

## Done when

- [ ] The rules can be tested without starting a server or opening a port.
- [ ] `rules.js` does not use `req`, `res`, `http` or `fs`.
- [ ] `node server.js` still starts the game, with no new packages needed.
- [ ] The recorded replies from step 1 are unchanged.
- [ ] The full-round test passes, and a round has been played by hand with a late joiner.
- [ ] Files in `server/` cannot be downloaded from the running site.
