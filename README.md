# Bingo (two players)
Needs Node 22.13 or newer.

## Develop
    cd server && npm install && npm start
    cd client && npm install && npm run dev
Open the Vite URL in two tabs. Tests: `cd server && npm test`.

## Production (one server)
    cd client && npm install && npm run build
    cd ../server && npm install --omit=dev && npm start
Set variables in your shell or host (see .env.example; the file is not loaded automatically).
For a separately hosted client, set VITE_SERVER_URL at build time and CLIENT_ORIGIN on the server.

## HTTPS and WebSockets
Point your domain at the server and run Caddy: `caddy reverse_proxy --from your.domain --to localhost:3001`.
Self-hosting needs your own machine or VPS and domain. Free hosting tiers may sleep or erase the SQLite file.

## Backup
    sqlite3 bingo.db ".backup backup.db"

## Rules as built
A player wins the moment their accepted action gives them five lines, including the caller's own call.
Rooms are stored as JSON in one SQLite table and purged on startup after 24 hours.
