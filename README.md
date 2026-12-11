# And Then We Fight!

Draft, build and battle Then We Fight–style with a friend: roll Pokémon and abilities, build your sets, and fight
best-of-3 matches right in the browser.

**Play: https://berto0481.github.io/then-we-fight/** — click **HOST ONLINE**, send your friend the invite link,
and play from two houses. Nothing to install. There's also a one-screen test mode, and a watch link for spectators.

| Folder | What it is |
|---|---|
| [`app/`](app/HOW-TO-USE.md) | **And Then We Fight**, the website (this is the game): draft modes (Standard, Random Abilities, Legendary, Mega, Generations, Fusion), Claudio the computer opponent, team builder and in-browser Showdown battles. |
| [`fusion-showdown/`](fusion-showdown/HOW-TO-PLAY-FUSIONS.md) | **Backup only.** Your own Pokémon Showdown server (every Pokémon and form, any ability or move, custom types/base stats with `/fusion`). Use it if you ever want to battle on Showdown itself instead of in the website. |

## The flow
1. **Draft** (Pokémon + abilities, or fusions).
2. **Build**: items, moves, nature, EVs, IVs, Tera Type.
3. **Battle** right on the site: ⚔ Battle! in the team builder runs Showdown's simulator and battle viewer in the
   browser, best of 3 with bans. (Or copy the paste into the backup Fusion Showdown server.)

## Running things yourself (optional)
You need [Node.js](https://nodejs.org) (LTS).
```
cd app              && node server.js     # draft site on http://localhost:8080 (old backup for the online mode)
cd fusion-showdown  && node start.js      # backup Showdown server on port 8000 (first run installs it)
cd app/tests        && npm install && npx playwright install chromium && npm test   # automated tests (also run on every push)
```
Share a local server with a friend through a free Cloudflare tunnel:
`cloudflared tunnel --protocol http2 --url http://localhost:8080` (or 8000 for Showdown).

## Where the files come from (our own copies)

The site doesn't depend on Pokémon Showdown being up. It loads from two copies we keep on Cloudflare Pages (free):

- **atwf-showdown.pages.dev**: the Pokémon Showdown files we use: the battle screen (scripts, styles, data), classic
  sprites, trainers, item and Pokémon icons, battle backgrounds and effects, music and cries. Made by
  `showdown-mirror/` (GitHub → Actions → **Copy Showdown files**). It runs by itself on the 3rd of every month and
  can be run by hand any time; only files that changed are downloaded again.
- **atwf-sprites.pages.dev**: the 3D animated sprites (from pokestats.gg), shrunk to 160 px. Made by `sprites3d/`
  (Actions → **Build 3D sprites**, by hand).

Both need the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
PeerJS (online play) is served from the site itself (`app/public/vendor/`).

## Credits and legal
A free, non-commercial fan project for private play. Not affiliated with or endorsed by Nintendo, Game Freak,
The Pokémon Company or Smogon. Pokémon is © Nintendo / Game Freak / The Pokémon Company. Please don't monetize it.

- Battles: [@pkmn/sim](https://github.com/pkmn/ps) (MIT; bundled from `app/battle-src`) and Pokémon Showdown's battle
  viewer, loaded from play.pokemonshowdown.com ([pokemon-showdown-client](https://github.com/smogon/pokemon-showdown-client)).
- Damage calcs: [@smogon/calc](https://github.com/smogon/damage-calc) (MIT).
- Pokémon and item sprites: loaded from Pokémon Showdown's servers.
- Background sprites: [PMD SpriteCollab](https://sprites.pmdcollab.org), CC BY-NC 4.0. Artist credits in
  [`app/public/scene/CREDITS.md`](app/public/scene/CREDITS.md).

## Publishing: preview first, then live
- Every push runs the tests. On `main`, if they pass, the site goes to the **preview link**
  (a Firebase preview channel, `https://andthenwefight--preview-….web.app`; see the run summary under
  Actions > Test and preview). The live site doesn't change.
- After testing the preview, **Actions > Publish to live > Run workflow** puts that version on
  https://andthenwefight.web.app.
- The preview uses the same database as the live site: finished matches, saved teams and profile edits there are real.
  Use test mode (admin) for anything that shouldn't be recorded.
- The old GitHub Pages copy is retired.
