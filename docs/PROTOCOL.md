# Protocol

How a device talks to the server. The message types are in [packages/sdk/src/protocol.ts](../packages/sdk/src/protocol.ts), which is the exact definition; this explains it. Games never use the protocol directly.

## Connection

- One WebSocket per device, at `/ws`. Every message is one JSON object with a `type`.
- A browser page may connect only to the server that served it. Other origins get HTTP 403.
- Messages over 64 KB close the connection, and so does falling more than 1 MB behind in reading.

| HTTP request                                         | Answer                                        |
| ---------------------------------------------------- | --------------------------------------------- |
| `/`, `/host`, `/display`                             | The player, host and display pages            |
| `/games/<id>/<stamp>/client.js` and `.../assets/...` | A game’s screens and assets. Never its rules  |
| `/platform/...`                                      | The React, SDK and UI copies that games share |
| `/healthz`                                           | `{ "status": "ok" }`                          |
| `/dev`                                               | Many devices on one page; only under `kp dev` |

A device starts with `hello`. It receives `library` once, then `state` whenever anything changes. `state` is always a complete view, so a device that reconnects needs nothing else.

```text
device → { "type": "hello", "role": "player", "ref": 1 }
server → { "type": "library", "games": [ ... ], ... }
server → { "type": "state", "you": { "seat": null, ... }, ... }
server → { "type": "ok", "ref": 1 }
device → { "type": "join", "name": "Ann", "character": "knight", "ref": 2 }
server → { "type": "welcome", "seat": "s1", "token": "..." }
server → { "type": "state", "you": { "seat": "s1", "lead": true, ... }, ... }
server → { "type": "ok", "ref": 2 }
```

Any message may carry a whole number `ref`. The server answers each one with `ok` or `refused`, repeating the `ref`, or `null` if there was none.

## Messages from a device

| Type                       | Fields                                                         | Who may send it                                                                                                                     |
| -------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `hello`                    | `role`: `host`, `display` or `player`; players may add `token` | Anyone, once per connection                                                                                                         |
| `ping`                     |                                                                | Anyone                                                                                                                              |
| `join`                     | `name` (1–20 characters), `character`                          | A player without a seat                                                                                                             |
| `claim`                    | `code`, four letters                                           | A player without a seat                                                                                                             |
| `move`                     | `step`, `move`, `data`                                         | A player with a seat                                                                                                                |
| `stream`                   | `step`, `data`                                                 | A player with a seat, if the game wants live input from them just now                                                               |
| `startGame`                | `game`, `config`                                               | Host or lead                                                                                                                        |
| `endGame`                  | `number`, from `game.number`                                   | Host or lead. Abandons a running game, or leaves a finished one                                                                     |
| `pause`, `resume`          |                                                                | Host or lead                                                                                                                        |
| `skipTimer`                | `step`, `id`                                                   | Host or lead, if the timer is adjustable                                                                                            |
| `extendTimer`              | `step`, `id`, `ms` (up to one hour)                            | Host or lead, if the timer is adjustable                                                                                            |
| `removePlayer`, `passLead` | `seat`                                                         | Host or lead                                                                                                                        |
| `resetScores`              |                                                                | Host only. Sets everyone’s points to zero; players and any game stay                                                                |
| `newParty`                 |                                                                | Host only. Removes every player, all points and any game. `party.settings` and `party.winter` stay, and so does what games remember |
| `setWinter`                | `on`                                                           | Host only. Switches winter in the lobby on or off                                                                                   |

The server checks who may send a message every time, whatever the page shows.

## Messages from the server

| Type      | Fields                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| `state`   | See below                                                                                                    |
| `library` | `games`, `problems`, `joinUrl` and `build`. See below                                                        |
| `stream`  | `game`, `step`, `chunks`, `all` and perhaps `ref`. See Live input                                            |
| `welcome` | `seat` and secret `token`, on taking or returning to a seat. Store the token and send it in the next `hello` |
| `pong`    | Sent before the `ok` for a `ping`                                                                            |
| `ok`      | `ref`                                                                                                        |
| `refused` | `ref`, `reason`, and `detail` with `setup-problem`                                                           |

### State

| Field                   | Contents                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `you`                   | `role`, `seat` (or `null`) and `lead`                                                                                  |
| `party.players`         | `seat`, `name`, `character`, `points`, `away`, `lead`. The host also gets `code`, for moving a player to another phone |
| `party.characters`      | Every character ID                                                                                                     |
| `party.notice`          | `null`, or `{ kind, game }`, where `kind` is `game-failed` or `game-not-resumed`. Cleared when a game starts           |
| `party.phones`          | How many player devices are connected, seated or not                                                                   |
| `party.winter`          | Whether it is winter in the lobby. Kept through restarts and new parties                                               |
| `party.settings`        | Host and lead only: the config each game was last started with, by game ID, for filling in the setup form              |
| `game`                  | `null` in the lobby                                                                                                    |
| `game.id`, `game.theme` | Which game, and its environment                                                                                        |
| `game.number`           | Different for every game played, so a late `endGame` cannot end the next one                                           |
| `game.players`          | Everyone who has been in this game, even if since removed from the party                                               |
| `game.playing`          | Whether this device’s player is in the game rather than watching                                                       |
| `game.frame`            | `step`, `paused`, `timers`, `view`, `result` and `viewer`. `view` is what the game shows this viewer                   |
| `game.awarded`          | Party points per seat once the game is over, otherwise `null`                                                          |

Timers give `remainingMs` at the moment of sending. The device counts down for display only; the server decides when time is up. A move, `skipTimer` or `extendTimer` must carry the `step` from the frame it was made in.

### Live input

Pieces of something continuous, such as a pen stroke, skip the rules and the snapshot. The server checks each one and passes it to every device at once as a `stream` message, without a new `state`.

- `game` and `step` say where it belongs, as in `game.number` and `game.frame.step`. Ignore pieces from elsewhere.
- `chunks` is a list of `{ seat, data }`. If `all` is true it replaces what the device has; otherwise it is added. While a game is on, a device gets such a complete list after `hello`.
- The device that sent the piece also gets its `ref`, so it can match it with what it already shows.
- The server keeps the pieces in memory until the step ends, then gives them to the rules together. They do not survive a restart.

### Library

This cannot change until the server restarts.

| Field      | Contents                                                                                                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `games`    | `id`, `name` (if the game gives one), `summary`, `minutes`, `players`, `display`, `theme`, `client` (address of its screens, or `null`), `icon` (address of its picture, or `null`) and `config` (JSON Schema for the setup form) |
| `problems` | `source` and `message` for each game that did not load. Empty except on the host                                                                                                                                                  |
| `joinUrl`  | The address in the QR code, or `null` if `PUBLIC_URL` is not a web address                                                                                                                                                        |
| `build`    | Changes when the pages do. A page that sees a different value after reconnecting reloads itself                                                                                                                                   |

### Reasons for a refusal

| Reason                                                                            | Meaning                                                                                                        |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `invalid-message`                                                                 | Not JSON, an unknown type or a bad field                                                                       |
| `not-allowed`                                                                     | This device may not do that                                                                                    |
| `character-taken`, `name-taken`, `unknown-code`                                   | Joining or claiming failed                                                                                     |
| `unknown-game`, `invalid-config`, `player-count`, `needs-display`, `game-running` | The game cannot start                                                                                          |
| `setup-problem`                                                                   | The game cannot be played with these settings by this many players. `detail` says why, in words for the screen |
| `no-game`, `finished`, `paused`                                                   | There is no game to act on just now                                                                            |
| `wrong-game`                                                                      | The game this was meant for has already gone                                                                   |
| `stream-full`                                                                     | No more live input fits in this step                                                                           |
| `wrong-step`, `unknown-move`, `invalid-move`, `out`, `unknown-seat`               | The move or seat does not fit the game’s current position                                                      |
| `unknown-timer`, `not-adjustable`                                                 | The timer cannot be changed                                                                                    |
| `game-failed`                                                                     | The game broke and was ended                                                                                   |

`seat-taken` and `invalid-time` exist in the engine but cannot reach a device.

## Presence and seats

- Send something at least every 5 seconds, normally `ping`. After 15 seconds of silence the server closes the connection and the player counts as away.
- An away player keeps their seat until removed. Reconnecting with the token returns them.
- One seat may be open in several tabs. Claiming a seat with its code signs out its other devices and replaces both the code and the token.
- The first player to join is the lead. After 60 seconds of silence the lead passes to the player who has been connected longest.

## Restarts and sleep

The server saves before it sends out each change. After a restart a running game returns paused, and devices reconnect with their tokens. If the game is missing or its version has changed, the party stays and `party.notice` says so. If the host computer sleeps, the game also returns paused, with no time lost from its timers. A saved party that cannot be read is set aside in the database, and the server starts with an empty one.
