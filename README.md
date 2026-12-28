<div align="center">

<img src="docs/images/banner.png" alt="Eight pixel-art characters, from a knight to a dwarf, in front of a castle and an autumn village, under a wooden Kingdom Party sign" width="100%">

# Kingdom Party

**Game night for your living room. Your TV is the kingdom, and everyone’s phone is the controller.**

[Games](#the-games) · [Start playing](#start-playing) · [Questions](#questions) · [For developers](#for-developers)

</div>

Kingdom Party is a free set of seven party games for **4 to 8 players** in the same home. One computer runs it. Everyone else scans a code with their phone, picks a character and walks into the lobby.

- **Nothing to install on phones.** The games run in the browser.
- **No accounts, ads or tracking.** Everything stays on your own network, and play works without the internet.
- **A TV is optional.** Every game can also be played on phones alone.
- **Hard to break.** If a phone locks or the computer restarts, the game picks up where it was.

![Four phones: picking a character, a secret werewolf role, a potion order to shout, and drawing](docs/images/phones.webp)

## The games

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/werewolf.webp" alt="The village votes by day in Werewolf"><h3>Werewolf</h3>Find the werewolves hiding in the village before they outnumber you. The app runs the night, so nobody has to sit out.<br><sub>4–16 players · about 20 minutes</sub></td>
<td width="50%" valign="top"><img src="docs/images/court-of-wits.webp" alt="Two answers side by side in Court of Wits"><h3>Court of Wits</h3>Give a witty answer as a dragon, a tax collector or a ghost. It pays best if the judges can tell who was speaking.<br><sub>4–8 players · about 15 minutes</sub></td>
</tr>
<tr>
<td valign="top"><img src="docs/images/uninvited-guests.webp" alt="Places where the feast could be in Uninvited Guests"><h3>Uninvited Guests</h3>Everyone knows where the feast is, except one of you. Question each other to find who does not belong.<br><sub>4–8 players · about 20 minutes</sub></td>
<td valign="top"><img src="docs/images/kings-ransom.webp" alt="Bets being paid out in The King’s Ransom"><h3>The King’s Ransom</h3>Nobody knows the answer. Bet your gold on whoever sounds the most certain.<br><sub>4–8 players · about 20 minutes</sub></td>
</tr>
<tr>
<td valign="top"><img src="docs/images/potion-panic.webp" alt="A cauldron bubbling in Potion Panic"><h3>Potion Panic</h3>Brew together against the clock. Your order is on somebody else’s phone, so shout!<br><sub>2–10 players · about 10 minutes</sub></td>
<td valign="top"><img src="docs/images/royal-scribbles.webp" alt="A half-guessed drawing of a castle in Royal Scribbles"><h3>Royal Scribbles</h3>Draw a secret word on your phone while the others race to guess it.<br><sub>3–10 players · about 15 minutes</sub></td>
</tr>
<tr>
<td valign="top"><img src="docs/images/tall-tales.webp" alt="A made-up meaning is revealed in Tall Tales"><h3>Tall Tales</h3>Invent a meaning for a strange word, then spot the real one among everybody’s lies.<br><sub>3–10 players · about 15 minutes</sub></td>
<td valign="top"><h3>And between games</h3>Points carry over from game to game, and the leader wears the crown. The kingdom turns to night in the evening, there is music for every place, and you can make it <b>snow</b> in the lobby.</td>
</tr>
</table>

## Start playing

You need a computer that stays on while you play, on the same network as the phones.

**1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/)** on Windows, or Docker on Linux, and start it. The ready-made version is for 64-bit Intel and AMD computers.

**2. Find the computer’s network address.** Run `ipconfig` on Windows and look for “IPv4 Address”, or `hostname -I` on Linux. It looks like `192.168.1.20`.

**3. Run this in a terminal,** with your own address in place of `192.168.1.20`:

```sh
docker run -d --name kingdom-party --restart unless-stopped --init -p 8080:8080 -v kingdom-party:/data -e PUBLIC_URL=http://192.168.1.20:8080 ghcr.io/aeronerd99/kingdom-party
```

**4. Open `http://localhost:8080/host`** on that computer, and put it on the TV if you like. Everyone scans the code with their phone, and you are ready to choose a game.

For music and sounds, press **Play sound on this device** on the one screen that should play them. A tablet or a second TV can open the phones’ address and press **Shared display** or **Host controls**.

> [!IMPORTANT]
> There is no password, because Kingdom Party is made for a home network you trust. Do not open its port to the internet.

## Questions

<details>
<summary><b>A phone cannot connect</b></summary>

- Check that the phone is on the same network, not mobile data or guest Wi-Fi.
- Check that the address under the code is the computer’s own. It can change after a router restarts; then update as below, with the new address.
- On Windows, the firewall may be blocking it, especially if the network is marked Public. If you trust the network, set it to Private in Windows network settings. If that is not enough, run this in PowerShell as administrator:

  ```powershell
  New-NetFirewallRule -DisplayName "Kingdom Party" -Direction Inbound -Protocol TCP -LocalPort 8080 -RemoteAddress LocalSubnet -Action Allow
  ```

</details>

<details>
<summary><b>How do I update it, or change the address?</b></summary>

Run these, and then the long command from step 3 again. Your party and settings are kept.

```sh
docker pull ghcr.io/aeronerd99/kingdom-party
docker rm -f kingdom-party
```

</details>

<details>
<summary><b>How do I stop or remove it?</b></summary>

`docker stop kingdom-party` stops it, and `docker start kingdom-party` brings it back. To remove it with everything it saved, run `docker rm -f kingdom-party` and then `docker volume rm kingdom-party`.

</details>

<details>
<summary><b>Does it run on a Raspberry Pi or another ARM computer?</b></summary>

There is no ready-made version for ARM yet, though one may come. You can try building it there yourself, as shown below, but that has not been tested.

</details>

<details>
<summary><b>Can I add more games?</b></summary>

Yes. A game is one `.kpgame` file. Put it in a folder, and add `-v "/path/to/that/folder:/games:ro"` to the command in step 3, before `ghcr.io`. If a game does not load, the host page says why. Games run with the server’s full access, so install only ones you trust.

</details>

## For developers

Kingdom Party is written in TypeScript. The server owns the game and sends each phone only what its player may see. Every game is a plugin made of pure functions and React components, so you can write one without touching the rest.

| To                      | Do this                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| Run it from the code    | Put `PUBLIC_URL=http://<address>:8080` in a file named `.env`, then `docker compose up --build -d` |
| Run every check         | `node tools/verify/verify.mjs`, with Node 24.18 or later                                           |
| Make a game             | `pnpm kp new my-game`, then follow the [game guide](docs/GAME_SDK.md)                              |
| Understand how it works | [Developing](docs/DEVELOPING.md), [protocol](docs/PROTOCOL.md), [theme](docs/THEME.md)             |

Bug reports are welcome. Code and new games may not get a review; see [contributing](CONTRIBUTING.md). To report a security problem, see [security](SECURITY.md).

Much of the code was written with [Claude Code](https://claude.com/claude-code).

## License and credits

The code is under the [MIT License](LICENSE). It does not cover these parts, which keep their own licenses:

- **Characters, one scene, icons and fonts** come from the Liberated Pixel Cup collections, game-icons.net and others: [art credits](packages/ui/assets/CREDITS.md), and a `CREDITS.md` in each game’s `assets` folder. Most ask only for credit. The werewolf and the leader’s crown are share-alike.
- **Music and sounds** are by RandomMind, HorrorPen, Eric Matyas and Kenney: [sound credits](packages/ui/assets/sounds/CREDITS.md).
- **Short quotations from Wikipedia**, which back up the facts in [The King’s Ransom](games/kings-ransom/src/facts.ts), are under CC BY-SA 4.0. The article and version are given beside each.

The other backgrounds were made for this project with OpenAI’s ChatGPT (GPT Image) in December 2026, and may be used under the MIT License too.
