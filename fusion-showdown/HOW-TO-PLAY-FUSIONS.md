# Fusion Showdown — your private Pokémon Showdown server

Every Pokémon and every form (Megas, Gigantamax, regional forms, MissingNo., CAP…),
any ability, any move, and **custom types and base stats you set right before each battle**.

## 1. One-time setup
1. Install **Node.js (LTS)** from https://nodejs.org
2. Get this repo onto your PC (GitHub → green **Code** button → **Download ZIP**, then unzip it).

## 2. Start the server (every time you play)
Open a terminal in the `fusion-showdown` folder and run:
```
node start.js
```
(Windows: open the folder in File Explorer, click the address bar, type `cmd`, press Enter. Mac: right-click the folder → New Terminal at Folder.)
Or double-click `START-WINDOWS.bat` / `START-MAC.command` if your PC allows it.

The first start downloads Pokémon Showdown and installs it (a few minutes). Leave the window open.
Your browser opens `https://play.pokemonshowdown.com/~~localhost:8000` — that's your server.
Click **Choose name** (top right) and pick any name. No password needed.

## 3. Let your friend in
- In a second terminal run `cloudflared tunnel --protocol http2 --url http://localhost:8000`
  (or double-click `SHARE-WITH-FRIEND-WINDOWS.bat` / `SHARE-WITH-FRIEND-MAC.command`).
  First time on Windows: install it with `winget install --id Cloudflare.cloudflared -e`. Mac: `brew install cloudflared`.
- It prints an address like `https://brave-fox-123.trycloudflare.com`
- Send your friend: `https://play.pokemonshowdown.com/~~brave-fox-123.trycloudflare.com`
- The address changes each time you run it. Keep both windows open while you play.
- If the page says "site can't be reached", the random address was too long: close the share window and run it again to get a shorter one.

(If your friend is on the same Wi-Fi, they can skip this and open
`https://play.pokemonshowdown.com/~~YOUR-PC-IP:8000` instead.)

## 4. Build teams
Teambuilder → New Team → Format: **[Gen 9] National Dex Hackmons Fusions**
(or the **Doubles** version). Every Pokémon, ability and move shows up.
Pick abilities, moves, items, EVs and Mega Stones here like normal.

## 5. Make your fusions (in any chat box, e.g. the Lobby)

```
/fusion Gyarados, Dragon/Fire, 95/125/79/60/100/81
```
Stats are in order **HP / Atk / Def / SpA / SpD / Spe**.

Then We Fight style — take things from donor Pokémon:
```
/fusion Gyarados, Charizard, atk:Garchomp spe:Dragapult     ← Charizard's types, Garchomp's Attack, Dragapult's Speed
/fusion Gyarados, same, Mewtwo                                 ← keep types, take all of Mewtwo's stats
/fusion Gyarados, Poison/Grass                                 ← only change types
/fusion Gyarados, Iron Valiant, hp:Blissey def:150            ← mix donors and numbers
```

Other commands:
| Command | What it does |
|---|---|
| `/fusion list` | your current fusions |
| `/fusion show NAME` | your friend's fusions |
| `/fusion clear Gyarados` | back to normal |
| `/fusion clear all` | remove all your fusions |
| `/help fusion` | the help text |

- Fusions are saved under your username — **choose your name before using /fusion**, and use the same name every time.
- Change them as often as you like. Each new battle uses whatever you have at that moment.
- Your fusions only affect **your** Pokémon. Your friend can have a totally different Gyarados.
- **Forms count separately.** A Charizard fusion doesn't carry over after Mega Evolving.
  Fuse the form too: `/fusion Charizard-Mega-X, Poison/Grass, 78/130/111/130/85/100`
- At the start of each battle, everyone sees a line saying which Pokémon are fused and their new types/stats.

## 6. Battle
Click your friend's name → **Challenge** → pick the Fusions format → pick your team. No timer unless you click it.

## Notes
- The sprite stays the original Pokémon; types, stats and damage all follow your fusion.
- The teambuilder's stat preview shows the normal stats — the battle uses your fused stats.
- Fusions are stored in `pokemon-showdown/config/fusions.json` if you ever want to back them up.
