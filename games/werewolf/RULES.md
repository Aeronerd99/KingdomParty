# Werewolf rules

Werewolves secretly remove one villager each night, and the village votes someone out each day. The app runs every phase, so everyone plays, including the lead.

```mermaid
flowchart TB
  R[Role reveal] --> N1[Night: choices]
  N1 --> N2[Night: responses]
  N2 --> D[Dawn: deaths, Hunter shot]
  D --> W1{Side won?}
  W1 -- no --> T[Discussion]
  T --> V[Vote: result, Hunter shot]
  V --> W2{Side won?}
  W2 -- no --> N1
  W1 -- yes --> G[Game over: roles, recap, points]
  W2 -- yes --> G
```

## Roles

| Role     | Side    | Power                                                                                                    |
| -------- | ------- | -------------------------------------------------------------------------------------------------------- |
| Werewolf | Wolves  | Knows the other wolves; together they choose one victim each night                                       |
| Villager | Village | None; answers decoy prompts at night                                                                     |
| Seer     | Village | Learns whether one player is a werewolf each night                                                       |
| Doctor   | Village | Protects one player each night, self included; never the same player twice in a row                      |
| Hunter   | Village | When removed, by any cause, may take one player down                                                     |
| Witch    | Village | One healing potion and one poison per game; at most one used per night, and no poison on the first night |

## Default role sets

The defaults keep random play near even, so skill and bluffing decide games.

| Players | Roles                                                  | First night kill | Village wins in simulation |
| ------- | ------------------------------------------------------ | ---------------- | -------------------------- |
| 4       | 1 Werewolf, Seer, Doctor, 1 Villager                   | Yes              | 48%                        |
| 5       | 1 Werewolf, Seer, Doctor, 2 Villagers                  | Yes              | 51%                        |
| 6       | 2 Werewolves, Seer, Doctor, Witch, 1 Villager          | No               | 56%                        |
| 7       | 2 Werewolves, Seer, Doctor, Witch, 2 Villagers         | No               | 54%                        |
| 8       | 2 Werewolves, Seer, Doctor, Hunter, Witch, 2 Villagers | Yes              | 50%                        |

Each figure comes from 20,000 simulated games. Players acted at random, except that the village voted out any wolf a living Seer had found. Real groups will differ. Four-player games are short, lasting about one day.

## Setup options

- **Role mix:** Balanced (the table above), Custom (set each count) or Random (the app draws a legal mix).
- **Legal mix:** at least one werewolf, and fewer werewolves than half the players. Any other role may appear more than once.
- **Show the role list:** on by default. With Random and the list hidden, nobody knows which powers are in play.
- **Reveal roles on death:** on by default.
- **First night kill:** follows the table unless changed.
- **Discussion time:** 3 minutes by default, from 1 to 10.
- **Narration:** app voice, lead reads aloud, or silent text.

## Night

1. **Choices, 30 seconds.** Every living player picks a player on the same-looking screen. Wolves pick a victim and see each other’s picks. The Seer and Doctor pick their targets. Everyone else answers “Who do you suspect?”
2. **Responses, 20 seconds.** The Witch sees the wolves’ victim and may heal, poison or pass. The Seer sees their result. Everyone else gets a second harmless question.

- Both steps always run, even with no Witch alive, so timing gives nothing away.
- A step ends when everyone has answered or time runs out. Displays show a count, never names.
- If wolves disagree, the most-picked victim is chosen; a tie is broken at random.
- No answer means no action.
- Decoy suspicions appear in the end-of-game recap.

Night choices resolve together at dawn. Protection or healing stops the wolves’ attack; nothing stops poison. A player who dies that night still completes their action. Hunter shots follow, 20 seconds each.

## Day

- Dawn announces deaths. Discussion then runs on a timer that the lead can skip or extend by one minute.
- Voting lasts 45 seconds. Votes stay hidden until it closes, then all are shown. Players may skip.
- The most votes removes a player. A tie, or skip leading, removes nobody.
- Players who are out cannot vote or act. They see every role and night action.

## Winning

Check only after all deaths and Hunter shots are resolved, in this order:

1. No werewolves left: the village wins, even if nobody survives.
2. Living werewolves equal or outnumber everyone else: the wolves win.

Everyone on the winning side gets 5 points, dead or alive, and winners still alive get 1 more. The losing side gets 1 point each.

## Narration

- Each phase has at least five interchangeable lines, stored as content rather than code.
- App voice uses the browser’s built-in speech on one chosen device. Browsers need one tap on that device first.
- When the lead reads aloud, their phone shows the line plus two alternative ideas, and app voice is muted.
- Lines given to the lead contain public information only, because the lead is also playing.

## Phones only

Werewolf runs without a display. Public text then appears on every phone, and the lead’s phone can be the voice.

## Leaving

An away player keeps their seat and takes no action. If the lead or host removes a player, they die at the next dawn or vote result with no Hunter shot.
