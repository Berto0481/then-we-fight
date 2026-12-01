# Draft Roller

A Then We Fight-style draft for two players: roll Pokémon, pick one, roll abilities, pick one, take turns.
Covers 1,303 Pokémon and forms (Megas, Primals, regional forms, Paradox, Gen 9...) and 317 abilities,
with animated sprites from Pokémon Showdown.

## Play online with a friend (nothing to install)
Open **https://berto0481.github.io/then-we-fight/**
1. Type your name and click **HOST ONLINE**. You get a 5-letter room code.
2. Click **Copy invite link** and send it to your friend (or just tell them the code).
3. Your friend opens the link, types their name and clicks **JOIN**. Done: draft away.

- Your browser runs the draft, so **keep your tab open** until the draft ends.
- Refreshing is fine: your friend rejoins automatically, and if *you* (the host) refresh,
  click **Resume room** and your friend reconnects on their own.
- Your browsers connect directly to each other; a free public service (PeerJS) only introduces them.
  A few strict networks (some school/work Wi-Fi) block direct connections. If you can't connect, use the
  server option below.

**Test mode**: on the same page, click "Test mode" to play both seats on one screen.

## Backup option: run your own server
If the online mode can't connect on your network:
1. Open a terminal in the `draft-roller` folder and run `node server.js`, then open http://localhost:8080
   (or double-click START-DRAFT-WINDOWS.bat / START-DRAFT-MAC.command if your PC allows it).
2. In a second terminal: `cloudflared tunnel --protocol http2 --url http://localhost:8080`
   (or SHARE-DRAFT-WINDOWS.bat / SHARE-DRAFT-MAC.command).
3. Copy the `https://....trycloudflare.com` address it prints and send it to your friend.
   They open that address directly.

Only needs Node.js. Runs on port 8080, so it works alongside your Showdown server (port 8000).

## Drafting (Standard Draft)
- Type your name and take a seat (seat 1 or 2). Your friend takes the other one.
- Either player sets the rules, then presses **START DRAFT**:
  - **Rounds**: Pokémon per player (7 for a best-of-3 with a ban).
  - **Pokémon per roll**: how many you roll each turn (3 for standard).
  - **Add per round**: makes it incremental, e.g. 1 = 3, 4, 5... (capped by "Most Pokémon per roll").
  - **Abilities per roll**: how many abilities you choose from.
  - **Hidden information**, four separate switches:
    Pokémon you roll, Pokémon you draft, abilities you roll, abilities you give out.
    All four start off (hidden). Anything hidden shows as "?" to your opponent and is revealed to both players when the draft ends.
  - **Pool filters**, one per label: Legendary, Mythical, Ultra Beast, Paradox, Mega & Primal,
    Gigantamax & Eternamax. All of them start off. Megas and Gigantamax forms follow only their own toggle:
    Mega Mewtwo stays in the pool with Legendary off, and leaves only when Mega is off.
    The header shows how many Pokémon are left in the pool.

**Part 1: Pokémon.** Take turns: **Roll**, click a Pokémon.
- Every pick becomes its **final evolution** (pick Squirtle or Wartortle, you get Blastoise).
  If the line branches (Eevee, Applin, Kubfu, Pichu → Raichu or Alolan Raichu...), you choose which one.
- Anything rolled, picked or not, leaves the pool for **both** of you, along with its whole
  evolution line and forms, until someone presses **New draft**. One roll never shows two of the same line.

**Part 2: Abilities.** Once both teams are full, take turns rolling abilities.
Click an ability, then click which of your Pokémon gets it (your last Pokémon gets it automatically).
Abilities can repeat.

Refreshing the page is fine: you keep your seat.

## After the draft: build your team
Click **BUILD MY TEAM** (in test mode there's a button for each player). For every Pokémon:
- **Item**, **Nature**, **Tera Type**, **Level**
- **4 moves**: suggestions are the moves it can learn; untick "Only suggest moves each Pokémon can learn"
  to see every move (your Fusions format allows any move; non-learnable ones are marked)
- **EVs** (max 252 per stat, 510 total) and **IVs**, with the final stats calculated live
- The drafted ability is locked in.

The page checks the team as you go ("✓ Team is ready to paste"). Then click **COPY TEAM** and in your
Fusion Showdown: Teambuilder → New Team → format **[Gen 9] National Dex Hackmons Fusions** →
Import from text → paste → Save. Challenge your friend and fight.

Your builds are saved in your browser, so refreshing doesn't lose them. Nothing you build is sent to your opponent.
