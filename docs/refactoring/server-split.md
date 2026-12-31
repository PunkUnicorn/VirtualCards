# Split the server into decks, rules and routes

**Status:** finished. The game rules can be tested by calling functions, and nothing changed for players.

## Where things are now

```
server.js            starts everything: load decks, create the server, listen, purge timer
server/decks.js      reading card files, the deck list, tidying up blanks
server/rules.js      games, players, dealing, answers, votes, scores, rounds
server/routes.js     reading the request, calling the rules, writing the reply, sending files
server/live.js       the /Auto connections and broadcasting
```

`createRules()` returns what a player can do: join, create a round, answer, vote and so on. It is given the decks and the function to call when somebody does something, so `rules.js` knows nothing about requests, files or connections. Tests also give it their own shuffle and clock. `tests/rules.test.js` plays the game this way.

The first tests to run after changing something:

| Changed | Run |
| --- | --- |
| `rules.js` | `node --test tests/rules.test.js` |
| `decks.js` | `node --test tests/decks.test.js` |
| `routes.js` or `live.js` | `node --test tests/replies.test.js tests/server-bugs.test.js` |

## What has to stay the same

The pages depend on these replies, including the odd ones. `tests/replies.test.js` checks them. Unless a row says otherwise, replies are JSON sent as `text/plain` with status 200.

| Route | What to preserve |
| --- | --- |
| `/JoinGame` | If the game does not exist, the reply names a different game (`WTF!!!1`). With an invite link, the lobby relies on that mismatch to know it should create one. |
| `/CreateGame` | Returns the new game. It does not add the creator as a player; the lobby joins separately. If another game has the name, the reply is `{"game":"WTF!!","nameTaken":true}`, and the lobby asks for a different one. A creator who asks again before the first round gets the same game back, so that a failed join can be retried. |
| `/CreateRound` | Returns the round as that player sees it, or plain text if the round cannot be created. If the chosen decks have too few cards, the first one returns only `problem`, with a message for the creator, who can then choose again. After the last question it ends the game, and `finalScores` is set. The game page sends it as a POST and the lobby as a GET, and both must work. The first one also carries the creator's choices, `AllowReject` and `AllowDiscardVote`, which are on unless sent as `false`, `RejectNeeds`, which is `everyone` unless sent as `half`, and `DiscardNeeds`, which is `half` unless sent as `everyone`. |
| `/CustomCards` | How many custom cards were kept, or `problem` with a message for the creator. Empty if the game has started or the player is not its creator; the lobby then carries on. |
| `/UpdateRound`, `/NextRound`, `/SubmitAnswer`, `/RejectQuestion`, `/Discard`, `/Active` | Return the round as that player sees it, from `cloneRound()`. |
| `/UpdateRound` | Returns the plain text `error` if the player or game is unknown, or the first round has not started. The page checks for that exact word. |
| `/SubmitAnswer`, `/RejectQuestion`, `/Discard`, `/VoteToDiscard` | If it is refused, including because the creator turned it off, the reply is empty. |
| `/PlayAgain` | Starts a finished game again for everyone, and returns the new round. Empty if the game is not over, including because somebody else has just clicked. The page then refreshes. |
| `/SubmitVote` | The success reply looks like JSON but is not valid JSON. The page ignores the text. |
| `/Players`, `/VoteToDiscard` | Players, their activity, who wants a discard round and whether this game allows one. `/Players` is empty if the game is unknown. |
| `/GetDeckList` | Sent as `application/json`. |
| `/Auto` | A stream that stays open. Every other route must finish its reply. |
| `/PlayRoundUi` | Sends `VirtualCards.html`. |
| `/`, and anything unmatched | Sends `index.html`, or the matching static file. |
| `/Games`, `/DumpGames`, `/DumpPlayer` | Not used by either page. Ask Matthew whether to keep them. |

## Easy things to break

- **`server.js` always starts the game.** It does not check `require.main === module`, because some hosts load it from a script of their own, and the site would then silently not start. Tests load the files in `server/` instead.
- **Player position is an id.** `submitted` answers, votes and scores all use a player's position in the game's `list`. Never sort it or remove anyone from it.
- **The round has its own copy of the player list.** Someone joining late is in the game's list but not the round's, so nobody waits for them until the next round.
- **Scores are added when the next round is created**, not when votes come in. `updateScore()` must run before the votes are cleared.
- **Only one `/CreateRound` may win.** Every player's page sends it. Comparing `Current` with `roundCount` stops extra rounds being created.
- **Card positions are text.** `createDeck()` stores them from a `for...in` loop, so they are `"12"` and not `12`. Be careful with `===`.
- **Custom cards are numbered after the shared decks.** Read a card with `getCardText()`, not `allCards[...].deck[...]`, or a game's own cards come out as `undefined`. They are kept with the game and never added to `allCards`, which every game shares.
- **Deleted games leave a `null` in `games`** so other positions do not move. Every loop has to skip them.
- **Deck order matters.** Each deck is recorded as a start and end position in one long list, so cards must stay in the order they were loaded.
- **Only listed files can be downloaded.** `doPageFile()` serves only what is in `PUBLIC_FILES` and `PUBLIC_FOLDERS` in `server/routes.js`. `server/` is private without any extra rule. A new page, or a new folder of things a page uses, has to be added.

## Known faults

The split left these as they were, so that nothing changed for players. Each is a separate change.

- Hands still get empty cards if so many people join a game with few answer cards after it starts that there are not enough to go round. The lobby only checks for those there at the start.
- Live updates go to every connected player in every game, and do not say which game they are about.
- A vote is accepted before everyone has answered, and an answer can be changed after it is submitted. Only the page discourages this.
- Card counts come from finding words such as "one" or "two" anywhere in some questions, so "one" inside "everyone" would count.
- A request that repeats `Player=` skips the name checksum, because the two names arrive as a list.
