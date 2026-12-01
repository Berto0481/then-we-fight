# Draft Roller

A Then We Fight-style draft for two players: roll Pokémon, pick one, roll abilities, pick one, take turns.
Covers 1,303 Pokémon and forms (Megas, Primals, regional forms, Paradox, Gen 9...) and 317 abilities,
with animated sprites from Pokémon Showdown.

## Just testing? No install needed
Open the GitHub Pages site: **https://berto0481.github.io/then-we-fight/**
It runs the whole draft in your browser and you play both seats. Good for trying rules and seeing sprites.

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
  - Evolution-line blocking (on by default).

**Part 1: Pokémon.** Take turns: **Roll**, click a Pokémon.
- Every pick becomes its **final evolution** (pick Squirtle or Wartortle, you get Blastoise).
  If the line branches (Eevee, Applin, Kubfu, Pichu → Raichu or Alolan Raichu...), you choose which one.
- Anything rolled, picked or not, leaves the pool for **both** of you, along with its whole
  evolution line and forms, until someone presses **New draft**. One roll never shows two of the same line.

**Part 2: Abilities.** Once both teams are full, take turns rolling abilities.
Click an ability, then click which of your Pokémon gets it (your last Pokémon gets it automatically).
Abilities can repeat.

Refreshing the page is fine: you keep your seat.

## After the draft
Copy your team from the box at the end and paste it into the Showdown teambuilder
(New Team → Import from text). It brings in each Pokémon with its drafted ability.
Then add moves and use `/fusion` for your custom types and stats.

Note: if you close the Draft Roller window, the current draft is lost.
