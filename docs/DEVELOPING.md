# Developing Kingdom Party

To make a game of your own, start with the [game guide](GAME_SDK.md). [PROTOCOL.md](PROTOCOL.md) describes the messages between devices and the server, and [THEME.md](THEME.md) the look, the characters and the sounds.

## Build and test

You need Node 24.18 or later. One command installs, lints, type-checks, tests and builds everything, then tries it in a real browser. The first run downloads a test browser.

```sh
node tools/verify/verify.mjs
```

For the shorter `pnpm` commands, run `npm install --global pnpm@12.30.1` once.

| Command       | What it does                                      |
| ------------- | ------------------------------------------------- |
| `pnpm verify` | Same as the command above                         |
| `pnpm test`   | Tests only                                        |
| `pnpm format` | Fix formatting                                    |
| `pnpm kp`     | Make, run and pack games                          |
| `pnpm e2e`    | Browser tests only; run `pnpm build` first        |
| `pnpm start`  | Build the pages and run the server without Docker |

## Server settings

| Variable     | Default                                         | Purpose                         |
| ------------ | ----------------------------------------------- | ------------------------------- |
| `PORT`       | `8080`                                          | Port to listen on               |
| `DATA_DIR`   | `data` in this folder; `/data` in the container | Where the party is saved        |
| `PUBLIC_URL` | None                                            | The address in the QR code      |
| `GAMES_DIR`  | `installed-games`; `/games` in the container    | Where added games are read from |

## How it fits together

The server owns all state. A device sends moves and receives a finished view, so a phone never holds a secret it should not show.

```mermaid
flowchart TB
  HD[Host display: public view, session controls] <--> GW
  CD[Clean display: public view only] <--> GW
  PP[Player phone: private view, moves] <--> GW
  LP[Lead phone: private view, moves, session controls] <--> GW
  subgraph Container
    GW[Gateway: one WebSocket per device, capability checks]
    PA[Party: seats, characters, points, snapshots]
    RT[Game runtime: one game's rules, timers, dice]
    VB[View builder: one view per viewer]
    GW <--> PA
    GW --> RT
    RT --> PA
    RT --> VB
    VB --> GW
  end
  PA <--> DB[("/data volume: SQLite")]
  GF["/games volume: drop-in games"] --> RT
```

| Folder             | Contents                                                                       |
| ------------------ | ------------------------------------------------------------------------------ |
| `packages/engine`  | Runs a game’s rules. No network, clock or disk                                 |
| `packages/sdk`     | What games are written with: `defineGame`, types, React hooks and test helpers |
| `packages/server`  | Connections, the party, saving and loading games                               |
| `packages/ui`      | Shared components, colors, characters, scenes and sounds                       |
| `packages/web`     | The host, player and display pages                                             |
| `packages/harness` | Bots, simulated phones and the `pnpm kp` commands                              |
| `games/`           | The games, each a package of its own                                           |
| `tools/`           | Checks, lint rules and the art builder                                         |

Dependencies point one way: games import only `sdk` and `ui`. A lint rule fails the build if a game imports `server` or `engine`, or if platform code names a specific game.

### What each device may do

Pages do not decide what a device may do; capabilities do. The server checks them on every message.

| Device        | See public view | See private view | Make moves | Control session |
| ------------- | --------------- | ---------------- | ---------- | --------------- |
| Host display  | Yes             | No               | No         | Yes             |
| Clean display | Yes             | No               | No         | No              |
| Player phone  | Yes             | Own seat         | Yes        | No              |
| Lead phone    | Yes             | Own seat         | Yes        | Yes             |

The first player to join is the lead. The lead or host can pass the role on. If the lead is disconnected for 60 seconds, it moves to the longest-connected player.

The host page has no password, which suits a trusted home network. Do not expose the port to the internet.

### Built for a home network

- A container cannot reliably see the computer’s network address, so the QR code uses `PUBLIC_URL`.
- Without HTTPS, browsers do not let a page keep the screen awake. Phones will sleep, so reconnecting quickly is a core feature.
- Fonts, scripts and pictures all come from the server, so play needs no internet.
- Everything is saved after each move. After a restart, the game comes back paused.

## Versions

Exact versions are set in `pnpm-workspace.yaml`, `package.json` and the `Dockerfile`.

| Tool                      | Version                         |
| ------------------------- | ------------------------------- |
| Node (container)          | 26.15.1 LTS                     |
| pnpm                      | 12.30.1                         |
| TypeScript                | 6.0.3                           |
| Fastify, @fastify/static  | 5.12.10, 11.0.0                 |
| React                     | 19.3.1                          |
| Vite, React plugin        | 8.4.5, 6.4.0                    |
| Vitest                    | 5.1.2                           |
| ESLint, typescript-eslint | 10.17.0, 8.77.0                 |
| Prettier                  | 3.10.3                          |
| Zod                       | 4.6.7                           |
| ws                        | 8.23.4                          |
| SQLite                    | Built into Node (`node:sqlite`) |
| Playwright                | 1.66.1                          |
| fflate, semver, uqr       | 0.8.4, 7.8.6, 0.1.3             |
| Jersey 15, Nunito (fonts) | 5.3.1, 5.3.1                    |

TypeScript stays on 6 because typescript-eslint does not support 7 yet.
