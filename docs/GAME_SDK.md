# Game SDK

SDK version **0.1.0**. Everything needed to build a game: rules, screens, tests and packaging.

A game has two parts:

- **Rules**, in `src/index.ts`: one object made of pure functions. They run on the server and never use the network, the disk, the clock or `Math.random`.
- **Screens**, in `src/client.tsx`: two React components, one for phones and one for the shared display. They draw what the rules’ `view` returns and send moves.

The server keeps the state, calls the rules, and sends each device only what `view` returns for it.

## Quick start

Run these in the Kingdom Party repository. Without pnpm installed, write `npx pnpm@12.30.1` for `pnpm`.

```sh
pnpm install && pnpm build       # once, to build the pages
pnpm kp new my-game              # creates games/my-game
pnpm kp dev my-game              # then open http://localhost:8090/dev
pnpm test games/my-game          # runs its tests
pnpm kp pack my-game             # writes games/my-game/dist/my-game.kpgame
```

A game may also live outside the repository. Give a path containing a slash instead of a name, such as `pnpm kp new ../my-game` or `pnpm kp new C:/games/my-game`, and use the same path with `dev` and `pack`. Such a folder has its own scripts: `pnpm dev`, `pnpm test`, `pnpm typecheck` and `pnpm pack-game`. It is linked to this repository, so keep both where they are.

`kp new` creates a small working game to change:

| File                | Contents                                                                                                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`      | The rules. `export default defineGame(...)`                                                                                                                                                           |
| `src/client.tsx`    | The screens. `export default defineClient(...)`                                                                                                                                                       |
| `src/index.test.ts` | Tests                                                                                                                                                                                                 |
| `assets/`           | Images and sounds, with `CREDITS.md` for sources and licenses. `icon.svg` is the game’s picture in the list of games: one simple shape in `#f4d68d` on nothing, since it is shown small on dark brown |

`kp dev` shows the host page, which has the shared display and controls, and eight phones that join by themselves. Saving a file rebuilds the game and restarts the server. The game in progress returns paused; if its state no longer fits your new rules, end it and start again. Set `PORT` to use another port. Open the page in one browser only: the eight players are already taken in a second one.

## The game object

```ts
import { defineGame, z } from '@kingdom-party/sdk';

export default defineGame({
  manifest: { ... },
  config: z.object({ rounds: z.int().min(1).default(3) }),
  moves: { vote: z.string() },

  setupProblem(config, playerCount) { ... }, // optional
  setup(ctx, config, players): State { ... },
  reduce(state, event, ctx): State { ... },
  timers(state) { ... },
  out(state) { ... }, // optional
  stream: { data, from }, // optional, see Live input
  view(state, viewer): View { ... },
  result(state) { ... },
});
```

Import `z` from the SDK rather than from Zod. Write the `State` and `View` return types as shown; TypeScript works out the rest. If `View` is a union, give each shape a `phase` or similar field, so the screens can tell them apart.

Rules may import `@kingdom-party/sdk`, your own files, JSON files and small pure libraries, which are bundled into the game. They cannot use Node’s modules. Put content such as questions in a `.ts` or `.json` file beside the rules, never in `assets/`, because players can open those files.

### Manifest

| Field                | Example                        | Notes                                                                                                                                          |
| -------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                 | `my-game`                      | Lower-case words joined by hyphens                                                                                                             |
| `name`               | `The King’s Head`              | Optional. Without it, the name is made from the `id`: `my-game` is shown as “My Game”                                                          |
| `version`            | `1.0.0`                        | A saved game resumes only on the same version                                                                                                  |
| `sdk`                | `^0.1.0`                       | SDK versions the game works with                                                                                                               |
| `players`            | `{ min: 4, max: 16 }`          | Starting outside this range is refused                                                                                                         |
| `display`            | `required`, `optional`, `none` | `required`: cannot start without a shared screen. `optional`: better with one. `none`: phones are enough, and `Display` may be a short summary |
| `lateJoin`           | `watch` (default), `allow`     | With `allow`, handle the `addPlayer` command                                                                                                   |
| `theme`              | `night-village`                | An environment name from [THEME.md](THEME.md#environments)                                                                                     |
| `summary`, `minutes` | One line, `20`                 | Shown in the game library                                                                                                                      |

### Config

A Zod object. Every field needs a default, so that `{}` is a valid config; a game without that does not load. If the rules need a setting later, copy it into the state in `setup`.

The setup form is made from it. These become form fields: `z.int()`, `z.number()`, `z.boolean()`, `z.string()`, `z.enum([...])` and nested `z.object({...})`, which should end in `.prefault({})`. Anything else keeps its default. Limits such as `.min(1).max(9)` apply in the form too. The label comes from the field’s name, or from `.meta({ title: 'Role mix' })`, and `.describe('...')` adds a hint.

If some settings only suit some numbers of players, add `setupProblem(config, playerCount)`. Return a short sentence saying what to change, or `null` if all is well. The game then does not start, and whoever tried sees the sentence. `{}` should suit every number the manifest allows.

```ts
setupProblem: ({ spies }, players) =>
  spies * 2 < players ? null : `${spies} spies are too many for ${players} players.`,
```

### State

- It must have a `step`: a string naming the current phase, such as `round-2-vote`. Moves carry the step they were made in and are refused in any other, so give each repeat of a phase a new step.
- It must be plain JSON: no dates, maps, classes, functions, `NaN` or `undefined` values. Use `null` for “nothing”. The engine throws and names the bad field.
- It is frozen. Return a new object; changing the old one throws.
- Every device receives the `step` and each timer’s ID, time left and `adjustable` flag. None of them may depend on a secret.

### Context

`setup` and `reduce` receive `ctx`:

| Member                     | Gives                                       |
| -------------------------- | ------------------------------------------- |
| `ctx.now`                  | The time in milliseconds                    |
| `ctx.random.next()`        | A number from 0 up to, but not including, 1 |
| `ctx.random.int(min, max)` | A whole number, both ends included          |
| `ctx.random.pick(list)`    | One item from a list that is not empty      |
| `ctx.random.shuffle(list)` | A shuffled copy                             |

For helper functions, the types `Context` and `Random` are exported by `@kingdom-party/sdk`.

`ctx.now` can jump in either direction after a pause, a restart or a clock change. Use timers, not `ctx.now`, to limit time.

### Memory between games

A game forgets everything when it ends, unless it has `remember(state)`. Whatever that returns is given to the next game as the fourth argument of `setup`. Use it for things that should not come up again soon, such as questions already asked.

```ts
const Memory = z.array(z.string()).catch([]);

setup: (ctx, config, players, memory) => ({ used: Memory.parse(memory), ... }),
remember: ({ used }) => used,
```

- It must be plain JSON, and small: it is saved after every event.
- It is `undefined` the first time, and may come from an older version of your game. Check it, and never let a bad one throw, or the game could not be started again.
- It is kept from the moment a game starts, so an abandoned game counts. It outlasts New party and restarts.
- No device receives it. If `view` shows something taken from it, the usual care applies.
- In tests, `startTestGame({ ..., memory })` passes one in, and `table.memory` is what the next game would get.

### Events

`reduce` receives one event at a time and returns the next state. Return `state` unchanged to ignore an event.

| Event                      | Fields                 | When                                          |
| -------------------------- | ---------------------- | --------------------------------------------- |
| `move`                     | `seat`, `move`, `data` | A player acts                                 |
| `timer`                    | `id`                   | A timer ran out or was skipped                |
| `command`                  | `command`              | The lead or host changed who is playing       |
| `playerAway`, `playerBack` | `seat`                 | A phone went silent or returned               |
| `stream`                   | `step`, `chunks`       | A step with [live input](#live-input) is over |

The two commands are `{ name: 'removePlayer', seat }` and `{ name: 'addPlayer', player }`. After `removePlayer` the seat never acts again, so stop waiting for it. The engine does not end the game when too few players are left: the rules must cope with any number, even none, or finish early. A player who is only away may return; it is usually enough to let the timer run. `addPlayer` happens only with `lateJoin: 'allow'`, and that player must then appear in the result.

Before `reduce` sees a move, the engine has checked that the game is not paused or over, the seat is playing and not out, the step is current, and the data matches the schema. The game must still check its own rules, such as whether this player has this power, and ignore illegal moves. A player may move again in the same step, so the rules decide whether that changes the first choice or is ignored.

Pausing, extending and skipping are handled by the engine. A skipped timer arrives as an ordinary `timer` event.

### Timers

`timers(state)` returns the timers that should be running now. The engine calls it after every event.

```ts
timers: (state) =>
  state.step === 'over' ? [] : [{ id: state.step, durationMs: 30_000, adjustable: true }],
```

- A new ID starts, an ID that is still listed keeps its remaining time, and a missing ID is cancelled.
- Changing `durationMs` does not affect a timer that is already running.
- Several timers may run at once, such as one for each player. Give `Countdown` the ID of the one to show.
- If a timer runs out and its ID is still listed afterwards, it starts again.
- `adjustable: true` lets the lead or host extend or skip it.
- Every step that waits for players should have a timer, so the game cannot get stuck.

### Players who are out

`out(state)` lists seats that are out of the game. They cannot move, and `view` sees them as `out`. Leave a player off the list while they still have something to do.

### Live input

Moves pass through the rules and are saved one by one. That is too slow and heavy for something continuous, such as a pen. For that, add a `stream`:

```ts
stream: {
  data: z.object({ points: z.array(z.int()) }), // one small piece
  from: ({ step, artist }: State) => (step === 'draw' ? [artist] : []), // who may send now
},
```

- Annotate the state in `from`, as shown, so that TypeScript can work out the other types.
- Every accepted piece goes straight to **every** device, so it must hold nothing secret.
- Pieces skip `reduce` and the snapshot. When the step ends, `reduce` receives them all in one event: `{ type: 'stream', step, chunks: [{ seat, data }] }`. It comes just after the event that changed the step, and before anyone sees the new view. Keep only what you need, because the state is saved after every event. If nothing was sent, there is no event.
- The event does not come if the step ended the game, so show the outcome in a step before the result.
- A phone that reconnects gets everything sent in the step so far. After a server restart, what was sent in the current step is gone.
- A step holds up to 256 KB. After that, pieces are refused as `stream-full`.

Screens use the `useStream` [hook](#hooks).

### Views

`view(state, viewer)` is the only way information leaves the server. The viewer is one of:

- `{ kind: 'public' }`: the shared display, someone watching, or a player who was removed
- `{ kind: 'player', seat }`: a player still in the game
- `{ kind: 'out', seat }`: a player who is out

Build each view from the fields that viewer may know. Never return the state itself. A view must be plain JSON too.

Narration, sounds and effects go in an optional `cues` list in the view, using the exported `Cue` type:

```ts
cues: [{ id: `${state.step}-start`, kind: 'narration', text: 'Night falls.' }];
```

Kinds are `narration` (`text`), `sound` (`name`, from [THEME.md](THEME.md#music-and-sounds)) and `effect` (`name`, from [THEME.md](THEME.md#effects-and-transitions)). Send every effect you want; the platform adds only `travel`, when a game starts or ends. Each device plays an ID once, so every new moment needs a new ID. A `reveal` moves the `Reveal` component on the page, a name without a look of its own is a fade, and a device set to reduced motion fades every time. An effect brings its own sound, so add a `sound` only for a moment that has no effect, such as `success`. Music follows the scene by itself. Music and sounds play only on the device the room chose, where everyone hears them, so a `sound` must hold public information only. Narration is not shown by itself: display its text with the `Narration` component.

While the view has a `narration` cue, the host page, displays and the lead’s phone offer a button that turns that device into the voice, using the browser’s own speech. Keep the cue in the view for the whole step, so that a device switched on late can still say it. Several `narration` cues in one view are said in order, which suits a list better than one long text, and the chosen device can say them all again. Narration may be heard by everyone, so it must hold public information only. A game that offers silent play leaves the cue out.

### Results

`result(state)` returns `null` while the game is on. Returning a result ends the game at once, so show any final reveal in a timed step before it.

```ts
{ kind: 'ranked', ranks: [{ seat: 'a', rank: 1, bonus: 1 }, { seat: 'b', rank: 2 }] }
{ kind: 'teams', winners: ['a'], losers: ['b'], bonus: { a: 1 } }
```

- Include every player who was not removed, once each. Removed players may be left out.
- Rank 1 is best. Tied players share the higher rank: 1, 1, 3. If nobody won, leave rank 1 empty and start at 2.
- `bonus` is from 0 to 2 per player.

The platform turns results into party points.

## Screens

`src/client.tsx` exports two components without props:

```tsx
import { defineClient, useGame } from '@kingdom-party/sdk/client';
import { ChoosePlayer, Countdown, Prompt } from '@kingdom-party/ui';
import type game from './index.ts';

function Player() {
  const { view, viewer, send } = useGame<typeof game>();
  if (viewer.kind !== 'player') return <Prompt title="You are watching" />;
  return (
    <>
      <Prompt title="Who took the crown?" />
      <Countdown />
      <ChoosePlayer
        seats={view.suspects}
        chosen={view.yourVote}
        onChoose={(seat) => void send('vote', seat)}
      />
    </>
  );
}

function Display() {
  const { view } = useGame<typeof game>();
  return <Prompt title={`${view.voted} votes are in`} />;
}

export default defineClient({ Player, Display });
```

- `Player` is shown on every phone, including those of players who are out and people watching. Check `viewer.kind` before offering a move.
- `Display` is shown on the host page and on displays, always with the `public` view. If the game can run without a display, `Player` must show everything a player needs.
- Import from `./index.ts` only with `import type`. Otherwise the rules, secrets included, end up in the phone’s bundle. Put values that both need in a third file.
- Screens may import `react`, `@kingdom-party/sdk/client`, `@kingdom-party/ui`, your own files and small libraries. Style sheets are not supported; use the shared components, and `style={{ color: 'var(--crimson)' }}` where you must. The color names are in [THEME.md](THEME.md#color-tokens).
- Keep nothing important in component state. A phone may reload at any time, and then has only its view.
- The platform adds the player’s name, pause, timer and end controls, and the points at the end. Do not build these.

### Hooks

`useGame<typeof game>()` returns:

| Field              | Contents                                                                              |
| ------------------ | ------------------------------------------------------------------------------------- |
| `view`             | What the rules’ `view` returned for this device                                       |
| `viewer`           | `{ kind: 'public' }`, `{ kind: 'player', seat }` or `{ kind: 'out', seat }`           |
| `me`               | This phone’s player, or `null` on a display or for someone watching                   |
| `players`          | Everyone who has been in this game: `seat`, `name`, `character`                       |
| `lead`             | Whether this phone belongs to the lead                                                |
| `step`, `paused`   | The current step, and whether the game is paused                                      |
| `send(move, data)` | Makes a move in the current step. Resolves to `null`, or to the reason it was refused |
| `asset(name)`      | The address of a file in `assets/`                                                    |

`useSecondsLeft(id?)` returns the seconds left on a timer, or `null`. Without an ID it uses the timer that ends first.

`useStream<typeof game>()` is for [live input](#live-input). It returns `chunks`, everything streamed in this step so far as `{ seat, data }`, and `stream(data)`, which sends one piece. A device sees its own pieces at once. If one is refused, it is taken out again and `stream` resolves to the reason. Gather fast input for about 30 ms before sending it.

After `send`, wait for the new view rather than guessing it: show what the player chose from a field such as `view.yourVote`.

### Shared components

All come from `@kingdom-party/ui`. A `?` marks an optional prop.

| Component      | Props                                                                                                          | Use                                                                                                                                                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Prompt`       | `title`, `children?`                                                                                           | The question or instruction for this step                                                                                                                                                                                                                                                                                          |
| `ChoosePlayer` | `seats`, `chosen?`, `onChoose(seat)`, `disabled?`, `label?`                                                    | Picking a player                                                                                                                                                                                                                                                                                                                   |
| `ChooseOption` | `options`, `chosen?`, `onChoose(value)`, `disabled?`, `label?`, `compact?`                                     | Picking from a list. An option is a text, a number or `{ value, label }`. `compact` puts a few short options side by side on a phone                                                                                                                                                                                               |
| `TextEntry`    | `label`, `onSubmit(text)`, `maxLength?`, `submitLabel?`, `disabled?`, `submitAtEnd?`, `clearAfter?`, `digits?` | One line of text, trimmed and never empty. It starts empty again in each new step. With `submitAtEnd`, whatever has been typed is sent in the last second of the timer; turn it off once the player has sent something. `clearAfter` empties the box after sending. `digits` takes whole numbers only and brings up the number pad |
| `Vote`         | `seats`, `chosen?`, `onVote(seat or null)`, `allowSkip?`, `skipLabel?`, `skipped?`, `progress?`, `disabled?`   | A vote. `progress` is `{ voted, total }`                                                                                                                                                                                                                                                                                           |
| `Countdown`    | `id?`                                                                                                          | Time left on a timer                                                                                                                                                                                                                                                                                                               |
| `Meter`        | `label`, `value`, `max`, `look?`                                                                               | How far something has come, as a bar and in numbers. `look` is `main`, or `danger` for something that should not fill up                                                                                                                                                                                                           |
| `PrivateCard`  | `title`, `children`                                                                                            | A secret, hidden until tapped. It hides again in each new step                                                                                                                                                                                                                                                                     |
| `Narration`    | `children`                                                                                                     | The storyteller’s words                                                                                                                                                                                                                                                                                                            |
| `Reveal`       | `title`, `children?`                                                                                           | Showing an answer, role or vote                                                                                                                                                                                                                                                                                                    |
| `Scoreboard`   | `rows`, `title?`                                                                                               | Rows are `{ seat, score }`, in the order to show                                                                                                                                                                                                                                                                                   |
| `PlayerName`   | `seat`                                                                                                         | A player’s character and name. Use it wherever a player is shown                                                                                                                                                                                                                                                                   |
| `Lineup`       | `label`, `people`                                                                                              | Several players standing side by side; on a display, in the scene itself. A person is a player with, optionally, a `pose`, a `note` of a few words and `faded`. Show one at a time                                                                                                                                                 |
| `Scene`        | `name`                                                                                                         | Changes the background while it is on the page. Without it, the background is the manifest’s `theme`                                                                                                                                                                                                                               |
| `Sprite`       | `sheet`, `pose?`                                                                                               | A figure from your own assets. `sheet` comes from `asset()`                                                                                                                                                                                                                                                                        |
| `Button`       | `children`, `onClick?`, `disabled?`, `look?`                                                                   | `look` is `main`, `plain` or `danger`                                                                                                                                                                                                                                                                                              |

### Characters, scenes and poses

A pose is `idle`, `cheer`, `sad`, `act` or `out`. Say in words what a pose means, in the `note` or nearby, and never let one hint at a secret.

```tsx
const { players, view, asset } = useGame<typeof game>();

<Scene name={view.night ? 'night-village' : 'day-village'} />
<Lineup
  label="The village"
  people={players.map((player) => {
    const out = view.out.includes(player.seat);
    return { ...player, pose: out ? 'out' : 'idle', note: out && 'out' };
  })}
/>
<Sprite sheet={asset('dragon.png')} pose="cheer" />;
```

The scenes are listed in [THEME.md](THEME.md#environments). A sheet for `Sprite` is a PNG of seven frames in a row, 64 × 64 pixels each: idle, idle, cheer, cheer, sad, act, out. If `assets/CREDITS.md` exists, the lobby shows it under “Art credits”.

## Testing

Helpers come from `@kingdom-party/sdk/testing`. Put tests beside the rules as `*.test.ts`. Run them with `pnpm test games/my-game`, or with `pnpm test` in a game’s own folder outside the repository. Check types with `pnpm typecheck`. Try the screens with `pnpm kp dev`.

### Playing by hand

```ts
import { startTestGame } from '@kingdom-party/sdk/testing';

const table = startTestGame({ game, players: 4, config: {}, seed: 1 }); // seats p1 to p4
table.move('p1', 'vote', 'p2'); // in the current step; throws if refused
table.advance(30_000); // move the clock
table.stream('p1', data); // live input; the rules get it when the step ends
table.send({ type: 'removePlayer', seat: 'p3' }); // any other input
table.view('p1'); // what p1 sees; null is the display
table.frame(null); // everything a device receives, timers included
table.state; // the secret state
table.runTimers(); // nobody acts until the game ends; throws if it never does
table.session.result;
```

### Playing with bots

Every game needs this test:

```ts
import { checkGame } from '@kingdom-party/sdk/testing';

checkGame({
  game,
  games: 1000,
  players: { min: 4, max: 8 },
  configs: [{}, { rounds: 1 }],
  bot: ({ view, seat, step, random }) =>
    view.canVote ? { move: 'vote', data: random.pick(view.choices) } : null,
});
```

The bot sees only its seat’s view. It must return `null` once it has nothing to do, and every move it offers must be acceptable to the engine. Use `random` to choose: the secrecy check needs choices that vary, and throws if it never had two to compare. If every move in your game may show at once, set `hasSecrets: false` and `mayShare: () => true`.

`checkGame` also pauses, skips and extends timers, sends stale moves, puts phones to sleep, removes a player, and adds one if `lateJoin` allows it. It throws, naming the seed, if a game:

- crashes or gets stuck, including when a sleeping phone never answers
- comes out differently when replayed, or when saved and reloaded after every event
- lets anyone tell what another player chose while the step is still open

For the last check it makes two different choices from the same position and compares what everyone else receives. Where the rules allow sharing, say so:

```ts
mayShare: ({ state, seat, viewer }) =>
  viewer.kind === 'player' && areAllies(state, seat, viewer.seat),
```

To run a bot by hand in a test of your own, `createRandom(seed)` makes the `random` it needs.

If the game has a `stream`, add `streamer: (random) => data` to make pieces of live input.

It returns `{ finished, secretsChecked }`: the games played, and how many comparisons were made.

It cannot find secrets that the rules deal, in `setup` or later, such as roles or dice, nor choices revealed too early by a later step. Write named tests for those, covering every round. One way is to change only the secret and check that nobody else’s view changes:

```ts
test('nobody can see another player’s role', () => {
  const { state } = startTestGame({ game, players: 4 });
  const changed = { ...state, roles: { ...state.roles, p1: 'another role' } };
  for (const seat of ['p2', 'p3', 'p4']) {
    const viewer = { kind: 'player', seat } as const;
    expect(game.view(changed, viewer)).toEqual(game.view(state, viewer));
  }
  expect(game.view(changed, { kind: 'public' })).toEqual(game.view(state, { kind: 'public' }));
});
```

## Packaging

`pnpm kp pack` writes a `.kpgame` file and the same contents as a folder. Copy either one into the server’s `installed-games` folder and restart the server. If the game cannot be loaded, the host page says why.

| File            | Contents                                         |
| --------------- | ------------------------------------------------ |
| `manifest.json` | Written from the manifest in your rules          |
| `server.js`     | The bundled rules. Never sent to a browser       |
| `client.js`     | The bundled screens                              |
| `assets/`       | Copied as it is. Any player can open these files |

Raise `version` in the manifest when you release a change. React, the SDK and the shared components are not in the bundle; every game uses the server’s copies. A game without `client.tsx` still loads, and its screens show the raw view.

## Checklist

- [ ] Every step that waits for players has a timer
- [ ] `removePlayer` is handled in every step
- [ ] `checkGame` passes, and named tests cover every secret the rules deal
- [ ] Out players and people watching see something sensible
- [ ] The game is clear on phones alone, unless `display` is `required`
- [ ] It meets the [theme checklist](THEME.md#checklist-for-a-new-game). There is nowhere to put an accent color yet
