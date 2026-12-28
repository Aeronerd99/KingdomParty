# Kingdom Party

Self-hosted game night server for 4–8 players on one local network. Read [docs/DEVELOPING.md](docs/DEVELOPING.md) before working. [docs/THEME.md](docs/THEME.md) covers visuals.

## Working rules

1. Write the rule tests before the rules.
2. Never add a game’s name or logic to platform code. If a game needs something new, extend the SDK and document it.
3. Never send raw state to a device or write it to the browser console.
4. Take art from open collections through `tools/art`, with its credits. Do not generate art. The scenes, which the maintainer makes with an image generator, are the exception.
5. Keep `GAME_SDK.md` and `PROTOCOL.md` correct in the same commit as the change.
6. Choose the simplest option that works, and say which choices you made.

## Commands

- `node tools/verify/verify.mjs` (or `pnpm verify`): install, lint, format check, type-check, test, build, browser tests. Run it before calling anything done.
- `pnpm test packages/server`: tests under one path. `pnpm format`: fix formatting.
- `pnpm kp dev <game>`: one display and eight phones on one page. `pnpm e2e`: browser tests, after `pnpm build`.
- `pnpm --filter @kingdom-party/game-werewolf balance`: win rates of the default Werewolf role sets.
- `docker compose up --build`: run the real container on port 8080.

If pnpm is not installed, use `npx pnpm@12.30.1` in its place.

## Conventions

- Node runs the server’s TypeScript directly. Relative imports need the `.ts` extension, and syntax that needs compiling (enums, parameter properties) is not allowed.
- Dependency versions live only in the `catalog` in `pnpm-workspace.yaml`; packages use `"catalog:"`. Keep the table in `docs/DEVELOPING.md` in step.
- `tools/eslint/boundaries.js` holds the import rules. A new package must be added to its `ALLOWED` list, and to the `Dockerfile` if the server or web pages use it.
- The engine gets no Node, browser, clock or random access. Time and randomness come from `ctx`.
