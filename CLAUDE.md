# VirtualCards

An unofficial Cards Against Humanity fan game, played by several people in their browsers. One Node server holds every game in memory. There is no database, framework, build step or linter, and running the server needs no npm packages.

The game began as "select, then press a button" and was later changed to need as few clicks as possible. **Keep clicks low:** don't add a button or confirmation to normal play without asking Matthew.

## Commands

```
node server.js                              # http://localhost:8080, or set PORT. Restart after editing server.js, server/ or cards/
npm ci                                      # test dependencies only
npx playwright install chromium             # first time only
npm run test:server                         # server tests, a few seconds
node --test tests/rules.test.js             # just the game rules, no server needed
npm test                                    # browser tests, a minute or so
npx playwright test tests/full-round.spec.js   # one browser test file
```

Use Node 20 or later. The README's "node 4.2.3" is out of date. CI runs both test suites on every push.

## Where things are

| File | What it is |
| --- | --- |
| `server.js` | Starts the server. The rest is in `server/` |
| `server/rules.js` | The game rules. No requests or files here, so they can be tested by calling them |
| `server/routes.js` | One function per route (listed in `handleRequest()`), and which files can be downloaded |
| `server/decks.js`, `live.js` | Loading decks; live updates to every page |
| `server/presence.js` | Works out who has left the page |
| `server/christmas.js` | When the Christmas theming shows. Pages mark it as `{{christmas:text}}`, which the server removes the rest of the year |
| `index.html` | The lobby: create, join and start a game |
| `VirtualCards.html` | The game page, served by `/PlayRoundUi`. Most of its logic is in inline scripts |
| `javascripts/cardApi.js`, `cardUi.js` | Request helpers; card selection effects and `escapeHtml()` |
| `javascripts/prizeIcons.js` | The pictures for the final scores' consolation prizes. Font Awesome 6, while the rest of the site uses 4 |
| `cards/*.txt` | The decks, one card per line |
| `tests/*.test.js` | Server tests, using Node's test runner. `rules` and `decks` call the code directly; `replies` and `server-bugs` start a server |
| `tests/*.spec.js` | Browser tests, using Playwright. Helpers are in `tests/support/game.js` |
| `docs/refactoring/` | How the pages and the server were untangled, what must stay the same, and the known faults. Read the relevant one before refactoring |

`hashmap-2.0.4/`, `jQuery.js`, `knockout-3-4-0.js`, `w3.css` and the Font Awesome files are third-party copies. Don't edit them.

## How a round works

1. The creator's first `/CreateRound` builds the decks and deals ten cards each. Later rounds can be created by any player's page.
2. Picking the last card a question needs sends `/SubmitAnswer` straight away. "Any number" questions (`questionBlankCount` of -1) are the exception, and need the Submit button. Clicking a picked card again puts it back.
3. Until everyone has answered, any player can vote to reject the question, which sends `/RejectQuestion`. Once enough of the active players have, the question is replaced, the round number stays the same, and played cards go back to their owners' hands. Anyone who joined during the round counts towards this, and is let into the round when the question changes. `questionNumber` tells the two questions apart, so late clicks are ignored. A message in the black card names the latest player to vote, for those who can still vote, with a button to join in.
4. Clicking an answer sends `/SubmitVote`.
5. After `/NextRound`, every player's page also sends `/CreateRound`. The server acts only on the one that arrives when everyone active is ready. They look like duplicates, but removing them stops the game moving on.
6. Players can vote for a discard round from the player list (`/VoteToDiscard`). If enough of the active players have, the next round is one: `isDiscardRound` is true and no black card is used or can be rejected. Each player sends `/Discard` with any number of cards, or none. Anyone who joins during it takes part. There is no voting and no `/NextRound`: the server starts the next round once everyone active has finished. A message in the gap after the last answer card names the latest player to vote, with a button to join in, then tells everyone when a discard round is next.
7. When the last question has been played, "Next Round" reads "Final scores", and the game ends (`isOver`) instead of starting a round. `finalScores` tells the page to show the winner in place of the cards, with a trophy, and a random prize from `PRIZES` for everyone else. If those run out, the lowest scorers all get `LAST_PRIZE`. Anyone's click on "Play again" sends `/PlayAgain`, which starts again at round 1 for everyone, with the same players, decks, custom cards and options, reshuffled, and scores at 0.

Answer cards are reused when the pile runs out. If players keep joining until every card is held, another copy of the chosen decks is shuffled in, so two players can then hold or play the same card. Nobody holds two of the same. The first `/CreateRound` returns `problem`, which the lobby shows, if the chosen decks have too few cards for the players.

Nobody waits for a player who is away. There are three ways to be away, and they differ in how a player comes back:

- **They left the page.** The server asks every game page "are you there?" and the page answers with `/StillHere`. After 15 seconds without an answer the player is away (`SECONDS_UNTIL_AWAY` changes this). Opening the page again brings them back by itself.
- **Others carried on without them.** Once nothing has happened for 30 seconds (`SECONDS_UNTIL_CARRY_ON`), and at least half of the active players are waiting for the rest, those waiting get a "Carry on without them" button (`/CarryOn`). The player clicks to come back.
- **They paused, or someone used Force** in the player list (`/Active`). The player clicks to come back.

Someone who comes back once others have voted joins in with the next round (`isReturning`), so that nobody has to go back a step. If the player who goes away was the last not ready for the next round, the server starts it.

The creator can turn off rejecting (step 3) and discard votes (step 6) with tick boxes in the lobby, and choose beside each whether it takes half of the active players or all of them (`countVotesNeeded()`). Both are on by default. Rejecting needs all of them by default, and a discard round needs half. The choices are sent with the first `/CreateRound`, and are fixed for the rest of the game.

`/Auto` is a server-sent event stream that says who did what. Pages respond by fetching `/UpdateRound` or `/Players`.

## Rules to keep

- **Drawing never sends requests.** In `VirtualCards.html`, clicks send answers and votes; `drawRound()`, `drawQuestion()` and `drawPlayers()` only draw. Mixing the two used to send answers twice.
- **Escape anything a player can send.** Player names, game names and answers go through `cardUi.escapeHtml()` before going into HTML, or are set with `.text()`.
- **Only listed files can be downloaded.** A new page or asset folder must be added to `PUBLIC_FILES` or `PUBLIC_FOLDERS` in `server/routes.js`, or it returns 404. Never list the repository root, `cards/`, `server/` or `server.js`.
- **Every route must finish its reply**, including for bad input. `/Auto` is the only one that stays open.
- **Keep `server/rules.js` free of requests, replies and files.** Routes read the request and write the reply; rules decide what happens.
- **Don't log environment variables or other secrets.**
- **Keep the "unofficial fan game" notices and page titles, and `google6d0acb61f1c327bb.html`**, which proves to Google who owns the site.
- **Cards are only discarded in a discard round.** Matthew chose this over a button in normal rounds.

## Easy to get wrong

- **A player's position in the game's `list` is their id** for answers, votes and scores. Never sort the list or remove anyone. The page shuffles answers, so don't use the position on screen.
- **Player names carry a checksum**, as `name_hash`. `stringToHash()` is copied in `server/routes.js` and both pages, and all three must agree. To call a route by hand, build the name as `signedPlayer()` does in `tests/support/server.js`.
- **Replies are inconsistent, and the pages rely on it.** Many failures return status 200 with an odd or empty body. The "What has to stay the same" table in `docs/refactoring/server-split.md` lists them.
- **`server.js` must start the game whenever it is loaded.** Don't add a `require.main` check: some hosts load it from a script of their own.
- **Read a card with `getCardText()`** in `server/rules.js`, not from `allCards`. The creator's custom cards belong to one game and are only found that way.
- **A page must close its `/Auto` connection when it is left.** Browsers keep left pages in memory and allow six connections to a site, so leftover ones stop every other request.
- **`games` contains `null`** where old games were purged. Loops must skip them.

## Adding a deck

Add `cards/<Name>Black.txt` (questions) and `cards/<Name>White.txt` (answers), then a `loadDeckSimple()` line for each in `loadAllDecks()` in `server/decks.js`.

- A line starting `Cards Against Humanity:` starts a deck and gives its title. Use the same title in both files: the lobby lists only the white titles, and a title selects the questions and answers that share it.
- Write blanks as underscores. Without any, the number of cards comes from the question's wording, in `countBlanks()`.
- Loaded file names must end in `Black.txt` or `White.txt`, because `tests/support/fixture-decks.js` relies on it.

## Tests

- Add a test that fails before a bug fix and passes after it.
- Browser tests use only what a player can see, through the `Player` class, so the code behind can be rewritten. Keep them that way.
- Each test starts its own server on a free port, and browser tests block the internet. A new CDN file needs a local stand-in in `tests/support/game.js`.

## Deploying

Merging to `master` does not deploy. Matthew presses Sync in the Azure app's Deployment Center. That restarts the server, which ends every game in progress.
