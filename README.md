# And Then We Fight

Draft, build and battle Then We Fight–style with a friend: roll Pokémon and abilities, build your sets, and fight best-of-3 matches right in the browser.

| Folder | What it is |
|---|---|
| [`draft-roller/`](draft-roller/HOW-TO-USE.md) | **And Then We Fight**, the website: draft modes (Standard, Legendary, Mega, Generations, Fusion), team builder and in-browser Showdown battles. |
| [`fusion-showdown/`](fusion-showdown/HOW-TO-PLAY-FUSIONS.md) | Your own Pokémon Showdown server: every Pokémon and form, any ability or move, and custom types/base stats with `/fusion`. |

## Draft right now
**https://berto0481.github.io/then-we-fight/** — click **HOST ONLINE**, send your friend the invite link,
and draft live from two houses. Nothing to install. (There's also a one-screen test mode.)

## Play with a friend
You need [Node.js](https://nodejs.org) (LTS).

```
cd draft-roller     && node server.js     # draft site on http://localhost:8080 (backup to the online mode)
cd fusion-showdown  && node start.js      # Showdown server on port 8000 (first run installs it)
```
Share either one with a friend through a free Cloudflare tunnel:
```
cloudflared tunnel --protocol http2 --url http://localhost:8080   # or 8000 for Showdown
```
Full steps are in each folder's guide.

## The flow
1. **Draft** in And Then We Fight (Pokémon + abilities).
2. **Build** in And Then We Fight: items, moves, nature, EVs, IVs, Tera Type. Copy the finished team.
3. Battle right in And Then We Fight (⚔ Battle! in the team builder: Showdown's simulator and battle viewer in the browser),
   or paste the team into Fusion Showdown (Teambuilder → Import from text), optionally with `/fusion` types and stats.
4. Battle in **[Gen 9] National Dex Hackmons Fusions**.

Sprites are loaded from Pokémon Showdown's servers. In-app battles use [@pkmn/sim](https://github.com/pkmn/ps) (MIT; built from `draft-roller/battle-src`) and Pokémon Showdown's battle viewer, loaded from play.pokemonshowdown.com. Pokémon is © Nintendo / Game Freak / The Pokémon Company; this is a fan project for private use.

Background sprites: [PMD SpriteCollab](https://sprites.pmdcollab.org), CC BY-NC 4.0. Artist credits in
[`draft-roller/public/scene/CREDITS.md`](draft-roller/public/scene/CREDITS.md).
