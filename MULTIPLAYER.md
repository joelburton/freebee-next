# Multiplayer plan

## Topology

One Next.js server holds the canonical game state in module-scope memory;
clients connect over HTTP. Single global "room" — the host's URL *is* the
room. No DB, no auth, no rooms-with-codes; just whoever has the URL.

## Transport

**Server-Sent Events (SSE)** for server→client push, **plain `POST` route
handlers** for client→server actions. SSE because:

- Next.js App Router supports streaming `Response` natively (no custom
  server, no separate ws process).
- It's HTTP, so it tunnels cleanly — important since the host will tunnel
  a port.
- We only need *push* on the shared channel; per-player keystrokes never
  go to the server.

WebSockets would be the "default" answer but adds friction in Next.js
(custom server or separate process). Skip unless we ever need
bidirectional or sub-100ms latency, which a word game doesn't.

## Server state (in memory)

```js
{
  phase: "lobby" | "playing",
  puzzle: null | { letters, center, words, total },     // wordlist removed from broadcast
  found:  [{ word, by: playerId, points, isPangram }],  // append-only
  score:  number,                                        // derived; cached
  players: { [id]: { name, joinedAt } },
  version: number,                                       // bumped on every change
}
```

A **secret server-side dictionary** (the validated word list + scoring
metadata, currently `wordlist`) stays out of any response. This is the
anti-cheat fix: today the client gets the full answer list. Multiplayer
makes that a leak — paste-all attacks. Move all word validation
server-side.

## Endpoints

| Method | Path           | Body                       | Notes                                                                                                                                                |
| ------ | -------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/state`   | —                          | One-shot snapshot (for first paint).                                                                                                                 |
| `GET`  | `/api/events`  | —                          | SSE; pushes `{type, version, …}` on each state change.                                                                                               |
| `POST` | `/api/start`   | `{ name? }`                | Only valid when `phase==="lobby"`. Generates puzzle, sets `phase="playing"`, returns `{playerId}`. Name may be blank.                                |
| `POST` | `/api/join`    | `{ name }`                 | Only valid when `phase==="playing"`. Name required & non-blank. Returns `{playerId}`.                                                                |
| `POST` | `/api/word`    | `{ playerId, word }`       | Server validates, de-dupes against `found`, appends if good. Returns `{result: "added"\|"duplicate"\|"too-short"\|"missing-center"\|"invalid", points?}`. Also broadcasts the new state. |
| `POST` | `/api/reset`   | `{ playerId }`             | New puzzle, clears `found`. (Open question — see below.)                                                                                             |

`POST /api/word` returns its result inline *and* the SSE channel pushes the
updated state. The submitting player uses the inline result for immediate
per-player feedback (the green/yellow/red pill); everyone (including them)
gets the shared `found`/score update via SSE.

## Client UX

**Landing page (`/`):**

- Fetch `/api/state` once.
- If `phase==="lobby"`: form with optional name + **Start**. Submitting
  calls `/api/start`, stores the returned `playerId` in `localStorage`,
  transitions to game view.
- If `phase==="playing"`: form with **required** name + **Join**.
  Submitting calls `/api/join`. Disable the button while name is empty.

**In-game:**

- Subscribe to `/api/events`; reduce events into client state.
- **Per-player local state** (never sent or broadcast): `word` (input),
  `outerLetters` order, `feedback` pill. Each tab owns its own — clicking
  hexes / typing / shuffling / Delete only mutates local state.
- **Shared state** (from server): puzzle letters, found words, total
  score, players.
- "Enter" / form submit → `POST /api/word`. Use the inline response to set
  the local feedback pill; the SSE-driven `found` list updates a moment
  later for everyone (including the submitter).
- WordList shows everyone's finds, optionally annotated with `by` (a small
  initial or color dot — nice-to-have).

**Reconnect:** stash `playerId` + `name` in `localStorage`. On page load,
if both present and `state.players[playerId]` exists, skip the name form.
If the server has restarted (id unknown), prompt again.

## Code shape

```
lib/
  game.js            # unchanged — pure puzzle logic
  room.js            # NEW — in-memory state, mutations, subscriber list
app/api/
  state/route.js     # GET snapshot
  events/route.js    # GET SSE
  start/route.js     # POST
  join/route.js      # POST
  word/route.js      # POST
  reset/route.js     # POST
components/
  Lobby.js           # NEW — name form, Start vs Join
  Game.js            # refactor: own only local state; subscribe to room
  WordList.js        # already alpha-sorted; no change
```

`lib/room.js` is a small event emitter:

```js
let state = initialState();
const subscribers = new Set();
function publish() { state.version++; subscribers.forEach(fn => fn(state)); }
export function subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); }
export function start(name)   { /* ... */ publish(); }
export function join(name)    { /* ... */ publish(); }
export function submit(playerId, word) { /* validate, mutate found+score */ publish(); return result; }
export function snapshot()    { return publicView(state); }   // strips wordlist
```

Node is single-threaded, so all mutations are atomic by definition — no
locks needed.

## Tradeoffs / open questions

- **One game per server** vs **room codes**: start with one. The host runs
  the server for friends; the URL is the room. Adding `/r/[code]` later is
  straightforward.
- **Score attribution**: spec says scoring is shared. Still record `by`
  per word so the WordList can annotate who found what without changing
  the score model.
- **Reset authority**: anyone? Only the starter? Default to *anyone*, with
  a confirmation dialog, since there's no real notion of host. Worth a
  quick decision before implementing.
- **Disconnect handling**: keep the player record around (name still
  attached to past finds). Optional: drop entries idle >N minutes.
- **Dev-mode resets**: `npm run dev` HMR may reload `lib/room.js` and wipe
  state. Acceptable for testing; in production (`npm start`) the module
  persists for the life of the process.
- **Tests**: pure-logic tests stay as-is. Add unit tests for `lib/room.js`
  (start/join transitions, duplicate-submit, missing-center). SSE
  integration test is doable but probably overkill — manual testing two
  browsers is the more useful verification.

## Suggested implementation order

Each step independently testable / visibly working:

1. Move wordlist server-side and update the existing solo flow.
2. Add `lib/room.js` + SSE plumbing.
3. Lobby UI (Start vs Join based on `/api/state`).
4. Wire `Game.js` to the room (shared `found`, local input/feedback).
