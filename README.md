# Meatbag Chess Extended

A self-hosted chess server forked from [knrdl/meatbagchess](https://github.com/knrdl/meatbagchess).

The original human-vs-human experience and UUID game links are retained. This fork is being extended with durable game storage, computer opponents, and FEN/PGN tools.

## Current development status

- [x] SQLite persistence for game state and move history
- [x] Restore saved games after a server/container restart
- [x] Keep games available after both players disconnect
- [x] Human vs Stockfish (server-side UCI player)
- [ ] Bot vs Bot
- [ ] FEN and PGN import/export
- [ ] Sound mute and volume controls

## Persistent storage

The server uses Node.js 24's built-in `node:sqlite` module; no native SQLite npm addon is required.

## Stockfish computer opponent

The image builds Stockfish 19 from its upstream source and includes the matching source tree and GPL-3.0 license under `/usr/share/stockfish/source` and `/usr/share/licenses/stockfish/COPYING`. The x86-64 build uses the generic SSE2 baseline, so it does not require AVX2 and is suitable for older Intel CPUs such as the Celeron J3455 in the DS918+. ARM64 builds use the ARMv8 baseline.

The engine runs server-side, with one search at a time, one engine thread, a 16 MB hash, a bounded queue and a short per-move time budget. Players can choose easy, normal or hard strength when starting a computer game. Set `STOCKFISH_PATH` to override the engine executable path.

The database defaults to `/data/games.sqlite`. Mount `/data` to a persistent host directory or Docker named volume. Do not store the database only in the container's writable layer.

## Synology Container Manager

Build the image from this repository and use a persistent bind mount. Example production Compose configuration:

```yaml
services:
  meatbagchess:
    build: .
    container_name: meatbagchess-extended
    restart: unless-stopped
    ports:
      - "8000:8000"
    environment:
      DB_PATH: /data/games.sqlite
    volumes:
      - ./data:/data
    cpus: 2
    mem_limit: 750m
```

Keep the existing reverse-proxy hostname and WebSocket forwarding to port 8000. Test this fork on a separate hostname/port before replacing an existing production container.

## Development

The existing `compose.yml` is the development setup. For local server development, ensure the database path points to a writable persistent directory. In the client directory, run `npm run format` to apply the project's Prettier and Stylelint formatting.

GitHub Actions runs Dockerfile lint, client checks, and server lint/tests on pushes to `main` and `feature/extended-platform`, and on pull requests targeting `main`.

## Upstream

This project retains the upstream MIT license and attribution. See [LICENSE](./LICENSE).
