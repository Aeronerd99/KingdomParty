# Kingdom Party theme reference

## Direction

Kingdom Party is a fantasy adventure told in 16-bit style: a kingdom where every minigame is another place to visit. This reference fixes what is shared.

- **Setting:** castles, forests, dungeons and villages
- **Color:** warm and saturated, “Golden Harvest”: gold, wood, sandstone and autumn trees, with blue kept for the night
- **Characters:** classic RPG sprites
- **Personality:** playful, adventurous, nostalgic

The lobby is the kingdom itself. Choosing a game should feel like setting off for a new location, then returning home for the party scores.

## What is shared and what each game owns

A game gets its own look from its environment and props. Buttons, text and characters stay the same everywhere, so players never relearn the controls.

| Element | Owner | Rule |
| --- | --- | --- |
| Player characters | Platform | Same sprite in the lobby and in every game |
| UI components | Platform | Games may recolor through tokens, not restyle |
| Typography | Platform | One heading face, one body face, no game overrides |
| Effects and transitions | Platform | Games call them by name and never write their own copies |
| Environments and backgrounds | Theme | Chosen by name in the game manifest |
| Minigame assets | Game | Live in the game’s own package; must follow the pixel rules |
| Accent color | Game | One accent, plus the shared palette |

## The look

The names below are permanent.

### How the art is put together

- `packages/ui/src/tokens.css`: colors and typefaces
- `packages/ui/src/pack.css` and `packages/ui/assets/`: which picture belongs to which name. Another pack replaces only these
- `tools/art/`: makes the pictures from open art, and writes the credits

### Typefaces

Headings and buttons use Jersey 15, a pixel face chosen because its digits and small sizes stay readable. Everything else uses Nunito. Both are served by the server itself, so no internet is needed.

### Color tokens

| Token | Value | Use |
| --- | --- | --- |
| `parchment` | `#FFF1D0` | Panels, text on dark |
| `panel` | `#F4D68D` | Side panels, the title, game icons |
| `ink` | `#3B2F1F` | Text on light, outlines, dark bars and name plates |
| `crimson` | `#A52D2D` | Headings, danger |
| `gold` | `#D99A38` | Frames, highlights |
| `forest` | `#4F6634` | Chosen, success |
| `night` | `#2E4A8A` | Night |
| `stone` | `#6B5A48` | Disabled items |
| `wood` | `#8C5A2B` | Main action, the title sign |

Ink on parchment, panel and gold, and parchment on the other colors, all have a contrast ratio of at least 5.1 to 1. Any replacement palette must keep these pairs at 4.5 or higher.

### Placeholder assets

These appear wherever a picture is missing.

- **Characters:** a colored square with the character’s initial and name
- **Environments:** one flat token color, without a name
- **Effects:** a plain fade
- **Sound:** silence

Every asset is requested by name, such as `character.knight.idle` or `env.night-village`. A missing asset falls back to its placeholder, so art can arrive one piece at a time.

### Pixel rules

| Rule | Value |
| --- | --- |
| Scene | 640 × 360, scaled up by whole numbers (3× fills 1080p) |
| Character frame | 64 × 64; the figure is about 32 × 55, and the Dwarf and Goblin are 8 shorter |
| Character sheet | Seven frames in a row: idle, idle, cheer, cheer, sad, act, out |
| Walking sheet | Eight steps towards us, and eight to the right below them; mirrored for the left. Players’ characters only |
| Scenery tile | 32 × 32 |
| Scaling | Nearest neighbor; never smoothed or fractional |
| Outline | One pixel, dark brown rather than black |
| Light | From the top left |

Phones use the same colors and components in a normal layout, with the scene behind it. Text is never part of the scaled scene, because small pixel text is hard to read and tap.

## Characters

The roster has 15 characters, more than the eight players targeted, so the last person to join still has a choice. If a larger group runs out, characters repeat, and the names tell them apart.

Roster: Knight, Mage, Bard, Rogue, Blacksmith, Jester, Squire, Monk, Orc, Elf, Assassin, Dwarf, Goblin, Vampire, Alchemist.

- **A character never hints at a game role.** The roster has no Seer, Doctor, Hunter or Witch, and roles appear as cards rather than costumes. A game’s own roles must not share a name with a character either.
- Each character needs five states: idle, cheer, sad, act and out. A portrait is optional.
- Each must be recognizable by silhouette alone at display size.
- A player’s name always appears with the sprite.
- Whoever has the most party points wears a gold crown on top of any hat, in the lobby, on their own phone and in the list of points won. A tie shares it, and nobody has it before the first points. Games do not show it, because their own scores may say otherwise.

## Environments

| Name | Used by | Mood | Picture |
| --- | --- | --- | --- |
| `kingdom-day` | Lobby, from 6:00 to 18:00 on the device’s clock | A golden autumn view from the castle terrace | Yes |
| `kingdom-night` | Lobby, the rest of the day | The same view by moon and lantern | Yes |
| `kingdom-winter` | Lobby at any hour, while the host has winter switched on | The same view under snow | Yes |
| `castle-hall` | Court of Wits, Reference, and a game that names no scene | A regal, sunlit throne room | Yes |
| `castle-gate` | Uninvited Guests | Carriages at the drawbridge at dusk; it never shows where the feast is | Yes |
| `treasury` | The King’s Ransom | Gold by lantern light, tempting | Yes |
| `night-village` | Werewolf at night | The square under a full moon: uneasy, still playful | Yes |
| `day-village` | Werewolf by day | The same square, bright and cozy | Yes |
| `tavern` | Tall Tales | Firelight and exaggeration | Yes |
| `dungeon` | Potion Panic | Torchlit laboratory, bubbling over | Yes |
| `castle-garden` | Royal Scribbles | Easels on a sunny lawn, relaxed | Yes |
| `forest-camp` | No game yet | Open, sunny, relaxed | Yes |

A drop-in game picks one of these or ships its own.

In a picture for a scene, the detail belongs in the left and right fifths, because the panel covers the middle of a display. The bottom quarter is clear floor for the characters. Phones show only about the middle fifth.

In the lobby, whoever joins walks in through the gateway and the others make room. `--gate` in `pack.css` says where the gateway is. In a scene without one, or with reduced motion switched on, people simply appear.

In winter, snow also falls over the lobby and the characters, but behind the panels, so that text stays readable. It is drawn in pixels of art, like the scene. With reduced motion switched on, the flakes hang still.

## Game icons

Each game has one simple shape in its `assets/icon.svg`, in the color of `panel`. Ours come from game-icons.net. A game without one shows its initial.

## Effects and transitions

| Name | When | Look |
| --- | --- | --- |
| `travel` | Moving between the lobby and a game | A round opening in the dark |
| `phase` | A new phase or round | A short blink of night |
| `reveal` | Showing a hidden answer, role or vote | The card pops up |
| `celebrate` | A win | Square confetti |
| `defeat` | A player is out | A red flash that fades |
| `tick` | The last ten seconds of a timer | The countdown pulses by itself, and ticks for the last five |

Effects last under two seconds and never delay input. With reduced motion switched on, each becomes a simple fade.

## Music and sounds

The people in the room choose the device that plays them, on the display, the host page or the lead’s phone. Other phones stay silent, so that a sound never tells who did something. The volumes of music and effects are set there too, and the music drops while that device reads aloud.

| Scene | Music |
| --- | --- |
| `kingdom-day` | Market Day |
| `kingdom-night`, `kingdom-winter`, `treasury` | The Bard’s Tale |
| `castle-hall`, `castle-gate` | King’s Feast |
| `day-village` | Rejoicing |
| `night-village` | Spooky Enchantment |
| `tavern` | The Old Tower Inn |
| `dungeon` | Lonely Witch |
| `castle-garden`, `forest-camp` | Minstrel Dance |

Music is folk or orchestral, never chiptune, and it is meant to be talked over. The files are in `packages/ui/assets/sounds`, and [sounds.ts](../packages/ui/src/sounds.ts) says which belongs to which scene.

Each effect above has a sound of the same name. Games may also use these two by themselves:

| Name | When | Sound |
| --- | --- | --- |
| `success` | Somebody got something right | A short rising chime |
| `mistake` | Something went wrong | A dropped pot |

The platform plays `join` when somebody joins the party.

## Voice and narration

The narrator is a cheerful court storyteller who enjoys the drama a little too much.

- Short sentences that sound good read aloud
- Spooky rather than gruesome: players are “taken in the night”
- Jokes about the kingdom, never about a player
- Instructions stay plain: “Choose a player to protect,” not a riddle

## Checklist for a new game

- [ ] Names one environment and one accent color
- [ ] Uses shared components, type and effects without overrides
- [ ] Shows player characters unmodified
- [ ] Works fully with placeholders only
- [ ] Never relies on color alone to carry meaning
- [ ] Records the source and license of every asset in `assets/CREDITS.md`

## Decisions

- Palette: “Golden Harvest”, with its green darkened so that text on it stays readable
- Typefaces: Jersey 15 and Nunito
- Asset source: the open Liberated Pixel Cup (LPC) collections, combined by `tools/art`, and pictures made for this project with ChatGPT for the scenes. Only credit is asked for, except for the werewolf’s head and the leader’s crown, which are share-alike
- Character roster as above, in 64 × 64 frames
- Music and sound: open recordings, chosen by scene
- Final game names: Werewolf, Tall Tales, Potion Panic, Royal Scribbles, Court of Wits, Uninvited Guests and The King’s Ransom. Locations have no names on screen
