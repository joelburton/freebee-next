# freebee-next

A Next.js port of the Freebee Spelling Bee clone (originally a Create React
App frontend with a Flask backend).

## Requirements

- Node.js 18.18 or newer
- npm

## Running locally

```sh
npm install
npm run dev
```

Then open http://localhost:3000 and click **Start**.

## Other scripts

```sh
npm run build   # production build
npm start       # serve the production build
npm run lint    # lint
```

## Project layout

```
app/
  page.js            # home page
  layout.js          # root layout
  globals.css        # styles (merged from the old App/index/Letter/Letters CSS)
  api/game/route.js  # GET /api/game — generates a random puzzle (port of game.py)
components/          # React components (GameLoader, Game, Letters, etc.)
data/
  freebee-words.txt  # word list, one word per line (~169k entries)
```

## How the puzzle is generated

`app/api/game/route.js` is a port of the original `game.py`:

1. Pick a random center letter (any lowercase letter except `q`).
2. Sample 6 distinct outer letters from the alphabet minus `k w z x j q` and
   the center.
3. Filter the dictionary to words that contain the center and use only the
   allowed letters.
4. If at least 30 words match, return the puzzle; otherwise retry.

The response shape matches what the original frontend expected:

```json
{
  "letters": "tfdaib",
  "center":  "r",
  "words":   74,
  "total":   262,
  "wordlist": ["abfarad", "..."]
}
```
