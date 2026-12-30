# Later work: untangle drawing from submitting in the game page

**Status:** finished. The game page (steps 1, 2, 3 and 6) and the lobby (step 4) are both done. Step 5 is not needed: Matthew chose to leave discarding as it is (option B).

In the game page now, `cardSelect()` sends an answer and `onVoteClick()` sends a vote. `updateRoundSuccessFunc()` stores a refresh and starts any further requests, and `drawRound()`, `drawQuestion()` and `drawPlayers()` only draw. `tests/one-request.spec.js` checks that each answer or vote is sent once.

In the lobby now, `joinOrCreate()` and `onClickStart()` in `index.html` list their requests from top to bottom, and each request has its own request object, through `cardApi.get()`. `tests/lobby.spec.js` checks the order, and that someone joining while the game is being started does not leave everyone in the lobby, which the shared request object used to allow.

The rest of this document is the original plan, so "How it works today" and the lists after it describe the pages before those changes.

These notes describe commit `86450a2` (December 2026). Code is referred to by function name because line numbers will move. Behaviour marked *(checked)* was seen by playing a two-player round in a browser; the rest comes from reading the code.

## The problem

The game page began as "select cards, then press Submit" and "select an answer, then press Vote". To save clicks, automatic submitting was later attached to the inside of the old select-and-draw code. The result is that a function whose job is to draw the question also sends the player's answer.

The aim is that **a player's action sends the answer or vote, and drawing only draws.** Players should notice no difference, apart from the discard decision below.

## Where things are

| File | What matters here |
| --- | --- |
| `VirtualCards.html` | The game page. Nearly all the logic is in its inline scripts. |
| `javascripts/cardUi.js` | Card selection effects, and `onCardSelect()`, which calls back into the page. |
| `javascripts/cardApi.js` | The two request helpers, `sendSomething()` and `joinOrCreateThing()`. |
| `javascripts/dragDrop.js` | Drag-and-drop, which no longer works. |
| `index.html` | The lobby, including `joinOrCreate()`. |

## How it works today

### Answering

1. A click on a card runs `cardSelect()`, then `cardUi.onCardSelect()`, then the `negociateSelection` callback, which updates the global `cardSelection`.
2. That callback schedules `refreshQuestionText()`.
3. `refreshQuestionText()` draws the question with the chosen cards in the blanks. If the number of cards equals `questionBlankCount`, it also calls `onSubmitAnswer()`.
4. `onSubmitAnswer()` sends `/SubmitAnswer`, then calls `onClickResetSelection()` and `getRefreshed()`.

`refreshQuestionText()` has two other callers, and neither is a player choosing a card:

- `updateRoundSuccessFunc()`, on every refresh where the player has not submitted yet.
- `onClickResetSelection()`, which runs for the Reset button and also after a successful answer, vote or discard. It is safe only because it empties `cardSelection` first.

**This causes a real duplicate request.** If a refresh arrives while `/SubmitAnswer` is still in flight, the page sends the same answer again *(checked, by delaying the request)*. It is harmless today because both requests carry the same cards, but the server does accept a second, different answer and replaces the first with it *(checked)*.

### Voting

`onVoteClick()` marks the choice with a gavel, shows the old Vote button, and calls `onSubmitVote()` 100 ms later. `onSubmitVote()` then works out the vote by looking for the gavel on the page.

- Clicking the same answer twice within 100 ms removes the gavel, so both delayed calls throw an error and no vote is sent *(checked)*. The player has to click again.
- In the commit described here, votes for the 11th player onwards go to the wrong person. [PR 5](https://github.com/PunkUnicorn/VirtualCards/pull/5) fixes this, so it is not part of this work. Check that it has been merged before starting.

### Refreshing

`getRefreshed()` resets the controls, sends `/UpdateRound`, and hands the reply to `updateRoundSuccessFunc()`. That function stores the new state, compares it with the previous state, draws nearly everything, and starts more requests:

- If the round number changed it calls `getRefreshed()` again, so loading the page fetches the round twice *(checked)*.
- It calls `allocateBlame()`, which both fetches `/Players` and draws the players table.

Refreshes come from page load, the Refresh buttons, the player's own actions, and messages about other players over `/Auto` (`onMessage()`, after 200 ms).

### Starting a game in the lobby

`joinOrCreate()` in `index.html` sends `/JoinGame`. If the reply does not name the game, it sends `/CreateGame`, then `/JoinGame` again with the same callback *(checked)*. `onClickStart()` then sends `/CreateRound`, then `/NextRound` with `Current=0`, then opens the game page.

- These requests share one global `xmlhttp`, so starting one can cancel another that is still running.
- That `/NextRound` is what tells waiting players to leave the lobby. It must come **after** `/CreateRound`, or they arrive before there is a round.
- Inside the `isAutoStart` block, the branch for the creator can never run, because the block already excludes the creator.
- `setViewModelActivity()` declares its callback's parameters in a different order from how `joinOrCreateThing()` passes them. One visible effect is that the lobby never shows "You" beside the player's own name *(checked)*.

## Decision: how should discarding work?

**Decided: B, leave it as it is.** Later replaced by a discard round that players vote for, described in `CLAUDE.md`. The Reset and Discard buttons have gone, and `onClickResetSelection()` is now `clearCardSelection()`.

On a one-blank question, picking a card submits it at once, so the player has no chance to discard. Across all decks that is 480 of 589 questions. Discarding only works on a question needing two or more cards before the last one is picked, or on an "any number" question.

| Option | Clicks to answer | Notes |
| --- | --- | --- |
| **A. A "Discard cards" mode** (suggested) | Unchanged | The button is always visible before answering. In the mode, clicks only mark cards, and a second button confirms. |
| B. Leave it as it is | Unchanged | No work, but discarding stays unavailable on most questions. |
| C. Bring back Submit on one-blank questions | One more | Works against the aim of fewer clicks. |

Steps 1 to 4 below do not depend on this answer.

## Suggested steps

Make each step its own small pull request, and play a round after each.

1. **Submit answers from the click.** Move the "enough cards picked" check out of `refreshQuestionText()` and into the card-click path. Add an "answer in flight" flag so a second click or a refresh cannot send it again, and clear the flag if the request fails. `sendSomething()` has no failure callback today, so it needs one.
2. **Submit votes from the click.** Have `onVoteClick()` pass the chosen player's number straight to `onSubmitVote()`, taken from a data attribute instead of the element id. This removes the 100 ms delay and the double-click fault above. [PR 5](https://github.com/PunkUnicorn/VirtualCards/pull/5) adds a test, in `tests/server-bugs.test.js`, that runs `onSubmitVote()` on its own and expects it to read the element id, so update that test in the same change.
3. **Separate fetching from drawing.** Split `updateRoundSuccessFunc()` into storing the state, deciding what changed, and drawing. Split `allocateBlame()` into fetching and drawing.
4. **Flatten the lobby.** Rewrite `joinOrCreate()` and `onClickStart()` as a straight sequence of steps, with a separate request object for each call. Keep the order of requests.
5. **Build the discard behaviour** that was chosen above.
6. **Remove leftovers**, using the list below.

### What can go, and what must stay

| Item | Verdict |
| --- | --- |
| Submit buttons (`.submit-answer-btn`) | **Keep one.** "Any number" questions (`questionBlankCount` of -1) never submit by themselves, so this is the only way to answer them. One question in the current decks needs it: "The NSA wants to talk to me about an email I sent containing these key phrases:". |
| Vote button (`#MainVoteBtn`) | Can go after step 2. `onVoteClick()` scrolls to it and counts gavel icons including the one on it, and `updateRoundSuccessFunc()` can show it, so change those together. |
| Reset button | Keep while questions can need several cards. |
| Drag-and-drop | Can go: `dragDrop.js`, its script tags in **both** pages, `dragStart()`, and the drag attributes in `makeCardHtml()`. `allowDrop()` returns before allowing the drop, so nothing can be dropped. |
| `isAutoStart` in `cardSelect()` and `refreshQuestionText()` | Can go. It is never used. |
| `cardUi.js` script tag in `index.html` | Can go. The lobby does not call it. |

## Easy things to break

- **`freezeSelect`.** `cardSelect()` sets it, then returns early if the player is away or has submitted, leaving it set. Only `getRefreshed()` clears it. If refreshes become less frequent, cards could stay unclickable.
- **Two things called `cardSelection`.** There is a global, and many functions have a parameter of the same name. `onClickResetSelection()` replaces the global with a new array, so a parameter can still hold the old cards.
- **A half-finished selection must survive a refresh.** On a two-blank question, another player's activity can refresh the page after one card is picked. The card has to stay selected.
- **`keepVote`.** It decides whether a refresh keeps the current vote selection.
- **Starting the next round.** After `/NextRound`, every player's page also sends `/CreateRound`. The server ignores all but the one that arrives when everybody is ready. Removing the apparent duplicates would stop the game moving on.
- **Player numbers.** Answers and votes use a player's position in the list. The page shuffles the display order, so never use the position on screen.

## Done when

- [ ] No drawing function sends a request, directly or through something it calls.
- [ ] Each answer or vote sends exactly one submit request, even if a refresh arrives while it is in flight.
- [ ] The full-round test passes.
- [ ] A round has been played by hand on each of: one blank, two blanks, and the "any number" question.
- [ ] Also checked by hand: refreshing with one of two cards picked, joining part-way through a game, going away and coming back, and turning automatic refresh off.
- [ ] Discarding works as decided above.
