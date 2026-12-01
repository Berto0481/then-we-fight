# Draft Roller

A Then We Fight-style draft for two players: roll Pokémon, pick one, roll abilities, pick one, take turns.
Covers 1,303 Pokémon and forms (Megas, Primals, regional forms, Paradox, Gen 9...) and 317 abilities,
with animated sprites from Pokémon Showdown.

## Just testing? No install needed
Open the GitHub Pages site: **https://berto0481.github.io/then-we-fight/**
It runs the whole draft in your browser and you play both seats. Good for trying rules and seeing sprites.

## Drafting with a friend on another PC
1. Open a terminal in the `draft-roller` folder and run `node server.js`, then open http://localhost:8080
   (or double-click START-DRAFT-WINDOWS.bat / START-DRAFT-MAC.command if your PC allows it).
2. In a second terminal: `cloudflared tunnel --protocol http2 --url http://localhost:8080`
   (or SHARE-DRAFT-WINDOWS.bat / SHARE-DRAFT-MAC.command).
3. Copy the `https://....trycloudflare.com` address it prints and send it to your friend.
   They open that address directly (no play.pokemonshowdown.com in front this time).

Only needs Node.js. Runs on port 8080, so it works alongside your Showdown server (port 8000).

## Drafting
- Type your name and take a seat (seat 1 or 2). Your friend takes the other one.
- Either player sets the rules, then presses **START DRAFT**:
  - **Rounds**: Pokémon per player (7 for a best-of-3 with a ban).
  - **Pokémon per roll**: how many you roll each turn (3 for standard).
  - **Add per round**: makes it incremental, e.g. 1 = 3, 4, 5... (capped by "Most Pokémon per roll").
  - **Abilities per roll**: how many abilities you choose from.
  - Toggles: block other forms of anything rolled, include Megas/Primals, include Legendaries/Mythicals/Ultra Beasts.
- On your turn: **Roll**, click a Pokémon, then click an ability for it. Then it's your friend's turn.
- Everything rolled (picked or not) is gone from the pool for **both** of you until someone presses **New draft**.
- Abilities can repeat.
- Refreshing the page is fine: you keep your seat.

## After the draft
Copy your team from the box at the end and paste it into the Showdown teambuilder
(New Team → Import from text). It brings in each Pokémon with its drafted ability.
Then add moves and use `/fusion` for your custom types and stats.

Note: if you close the Draft Roller window, the current draft is lost.
