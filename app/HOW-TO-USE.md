# And Then We Fight!

A Then We Fight-style draft for two players: roll Pokémon, pick one, roll abilities, pick one, take turns.
Covers 1,303 Pokémon and forms (Megas, Primals, regional forms, Paradox, Gen 9...) and 317 abilities,
with animated sprites from Pokémon Showdown.

## Play online with a friend (nothing to install)
Open **https://berto0481.github.io/then-we-fight/**
1. Type your name and click **HOST ONLINE**. You get a 5-letter room code.
2. Click **Copy invite link** and send it to your friend (or just tell them the code).
3. Your friend opens the link, types their name and clicks **JOIN**. Done: draft away.

The home screen has two cards: **Draft with a friend** (host, type a code, or pick one of the group's open rooms)
and **Play vs Claudio** (pick his level and start). During a draft or a battle, **⌂ Home** at the top takes you back
to the home screen: a match vs Claudio waits there with **Resume**, and so does a room you host (**Resume room**).
Below them: **🃏 Cards** (your Battle Points, saved free packs, win streaks and best pulls, with Packs / Binder /
Trades), **🐾 your partner** (your favorite Pokémon's mood and needs; Play opens it) and **👥 Group** (who's around,
the latest matches, and the full leaderboard). These are only on the home screen, not in the top bar.

- Your browser runs the draft, so **keep your tab open** until the draft ends.
- Refreshing is fine: your friend rejoins automatically, and if *you* (the host) refresh,
  click **Resume room** and your friend reconnects on their own.
- Your browsers connect directly to each other; a free public service (PeerJS) only introduces them.
  A few strict networks (some school/work Wi-Fi) block direct connections. If you can't connect, use the
  server option below.
- If the connection drops, a red banner says so on both screens and the game picks up where it was once you're
  back. While you host, the page keeps your screen awake (where the browser allows it).
- **Watch link**: **Copy watch link** in the room lets anyone spectate the draft and the battles. Spectators
  only see what's public (no hidden picks, no held items, no exact HP) and can't do anything.

**Changing your name**: open your profile (the 👤 button at the top), then **Account & sync** → **Change name**.
- It changes the name everyone sees: drafts, battles, the group, results and trades. Old matches show your new name too.
- You still **log in with the username you signed up with** (it's shown under your name). That part can't change.
- Names are 3 to 16 letters, numbers or _, and can't be someone else's name or login. You can change it once every
  7 days, and not in the middle of a room or match.

**Updates, problems and what's new**
- When a new version goes live, a bar at the bottom says **Update ready**. Refresh when it suits you; a room or match
  picks up where it left off.
- **Report a problem** (profile → Account & sync) sends your note to the admin with what's on your screen (the draft
  or battle, your team, recent errors). No passwords or room codes. Errors the page hits are also sent on their own
  (a few per visit at most). The admin reads them in Group admin → **Reports**.
- After an update, **What's new** shows once. Open it again any time from your profile.

**Test mode**: on the same page, click "Test mode" to play both seats on one screen.

## Backup option: run your own server
If the online mode can't connect on your network:
1. Open a terminal in the `app` folder and run `node server.js`, then open http://localhost:8080
   (or double-click START-DRAFT-WINDOWS.bat / START-DRAFT-MAC.command if your PC allows it).
2. In a second terminal: `cloudflared tunnel --protocol http2 --url http://localhost:8080`
   (or SHARE-DRAFT-WINDOWS.bat / SHARE-DRAFT-MAC.command).
3. Copy the `https://....trycloudflare.com` address it prints and send it to your friend.
   They open that address directly.

Only needs Node.js. Runs on port 8080, so it works alongside your Showdown server (port 8000).

## Drafting (Random Abilities Draft; Standard Draft skips the ability rolls)
- Type your name and take a seat. Either player sets the rules, then presses **Start draft**:
  - **Rounds**: Pokémon per player (7 for a best-of-3 with a ban).
  - **Pokémon per roll**: how many you see each round (3 for standard).
  - **Add per round**: makes it incremental, e.g. 1 = 3, 4, 5... (capped by "Most Pokémon per roll").
  - **Abilities per roll**: how many abilities you choose from.
  - **Battle format** (Singles / Doubles): in Singles, doubles-only abilities (Plus, Minus, Friend Guard, Healer,
    Telepathy, Battery, Power Spot, Symbiosis, Receiver, Power of Alchemy, Curious Medicine, Costar, Hospitality,
    Stalwart, Propeller Tail, Commander) count as dead.
  - **Dead abilities can be rerolled.** If a rolled ability would do nothing on the Pokémon it's for (a doubles-only
    one in Singles, or another Pokémon's signature ability like Zen Mode), its card gets a ↻ Reroll button until it
    lands on one that works. You can also just keep it. If a signature ability lands on its own Pokémon, it's live
    and gets a ★ Signature badge. Battle Bond turns Greninja into Greninja-Bond, and Embody Aspect always matches
    Ogerpon's mask. You never get an ability you've already seen.
    Move-boosting abilities also count as dead if the Pokémon can't learn a single move they help:
    Gale Wings (Flying moves), Aerilate / Pixilate / Refrigerate / Galvanize (Normal attacks), Iron Fist (punches),
    Strong Jaw (bites), Mega Launcher (pulse moves), Sharpness (slicing moves), Skill Link (multi-hit moves),
    Reckless (recoil moves), Triage (healing moves), Steelworker / Dragon's Maw / Transistor / Rocky Payload
    (attacks of that type). One learnable move is enough to make it count.
  - **Choose which Pokémon gets each ability**: off by default (ability 1 goes to Pokémon 1, and so on).
  - **Your opponent can see**: the Pokémon you roll / draft, the abilities you roll / give out.
    All off by default. Anything hidden **stays hidden after the draft too**: you'll see it in battle.
  - **Include in the pool**: Legendary, Mythical, Ultra Beast, Paradox, Mega & Primal, Gigantamax & Eternamax
    (all off by default). Megas and Gigantamax forms follow only their own toggle.

**You both draft at the same time, at your own pace.** When the draft starts, every roll for both of you is
generated up front: no Pokémon and no evolution line appears twice across both players, and your abilities
never repeat. Each round reveals your next batch.

**Shinies** (every mode except Fusion Draft; in Standard Draft they're just for looks, no buff). Each rolled Pokémon has a chance to be shiny (setting "Shiny odds",
1 in 100 by default, from 1 in 10 to 1 in 4096, or off). Shinies glow on their card and keep their shiny sprite
if you evolve them. **Shiny buff:** when it's that Pokémon's turn for an ability, no abilities are rolled: press
"✨ Shiny! Choose any ability" and pick any ability you haven't given out yet (searchable list). Because nothing is
rolled for a shiny, no good rolled abilities get used up. With "Choose which Pokémon gets each ability" on, the
rolled cards on screen stay there for your next Pokémon after a shiny pick. Abilities that would do nothing on that Pokémon (another Pokémon's signature ability, doubles-only ones in
Singles, move boosters it has no moves for) are left out. The team builder adds `Shiny: Yes` to the paste.

**Game modes.** Pick one in the setup screen before starting:
- **Standard Draft** (the default): no gimmicks. Roll and pick Pokémon (any later stage allowed, same pool filters
  and no-repeat lines as Random Abilities). Once your whole team is drafted, one screen shows every Pokémon with
  **its own** abilities: pick one each, in any order, change your mind as often as you like (look for combos like
  a weather setter with Pokémon that love that weather), then press **Lock in abilities**. Pokémon with only one
  ability get it automatically. Then build and battle. Shinies are just for looks.
- **Random Abilities Draft** (was called Standard Draft): any Pokémon, abilities rolled at random after all the
  Pokémon, as described above. The pool filters add Legendaries, Mythicals, Ultra Beasts, Paradox, Megas and Gigantamax.
- **Legendary Draft**: only Legendary and Mythical Pokémon, final forms only. Each Pokémon/form counts on its own, so Solgaleo and Lunala (or both Urshifu) can both show up.
- **Mega Draft**: only Mega Evolutions and Primals. Each Mega counts on its own: if Charizard-Mega-X shows up, Charizard-Mega-Y can still appear. They paste into Showdown as their Mega form, no Mega Stone needed.
- **Generations Draft**: Standard's rules, plus a wheel of Gens 1–9. Each round you spin your own wheel first;
  your roll comes from the Gen it lands on, and that Gen leaves your wheel (it refills if you play more than 9
  rounds). A Pokémon's Gen is the Gen it (or its form) came out in: Alolan forms are Gen 7, Galarian and Hisuian
  forms Gen 8, Megas Gen 6.
  You can only evolve into stages from the same Gen: Charmander (Gen 1) can become Charizard, but Scyther (Gen 1)
  stays Scyther, because Scizor (Gen 2) and Kleavor (Gen 8) belong to their own Gens and show up there as
  Pokémon of their own. Lines only block within a Gen, so rolling Scyther doesn't stop Scizor appearing in Gen 2.
- **Fusion Draft**: every roll is 3 fully evolved Pokémon (Standard's pool filters apply). Give each one a role:
  **Body** (its stats, sprite and the species you paste into Showdown), **Type** (its typing) and **Ability**
  (pick one of that Pokémon's own abilities, hidden ability included). All 3 are used up, and there are no
  ability rounds. In the team builder, move 1 comes from the body's moves, move 2 from the type Pokémon's, move 3
  from the ability Pokémon's, and move 4 from any of the three. The builder also gives you the `/fusion`
  commands to send in Showdown chat before battling (they set each body's new types).

**Pokémon.** **Roll**, then click one. Then you choose its **stage**: the Pokémon as rolled or any
later evolution, never an earlier one. Charmander → Charmander, Charmeleon or Charizard; Charmeleon → Charmeleon or
Charizard; Charizard stays Charizard. Branching lines (Charcadet, Eevee...) list every branch.

**Abilities.** After your last Pokémon, you get one ability roll per Pokémon: ability 1 goes to Pokémon 1,
and so on. The Pokémon you're choosing for is shown with its stats. Click any Pokémon on your team to see its stats.

When you're done, you can start building your team while your friend finishes.

Refreshing the page is fine: you keep your seat.

## After the draft: build your team
Click **BUILD MY TEAM** (in test mode there's a button for each player). For every Pokémon:
- **Item**, **Nature**, **Tera Type**, **Level**
- **4 moves**: suggestions are the moves it can learn; untick "Only suggest moves each Pokémon can learn"
  to see every move (your Fusions format allows any move; non-learnable ones are marked)
- **EVs** (max 252 per stat, 510 total) and **IVs**, with the final stats calculated live
- **Preset spread**: one click for a common spread, following the 252 / 252 / 6 rule: Fast physical (Jolly),
  Fast special (Timid), Strong physical (Adamant), Strong special (Modest), Bulky physical/special, Physical or
  Special wall, Mixed wall, and Trick Room spreads (0 Speed IVs). Tweak the numbers after if you like.
- The drafted ability is locked in.

The page checks the team as you go ("✓ Team is ready to paste"). Then click **COPY TEAM** and in your
Fusion Showdown: Teambuilder → New Team → format **[Gen 9] National Dex Hackmons Fusions** →
Import from text → paste → Save. Challenge your friend and fight.

Each held item can only be used once per team (items already held drop out of the item list).
Your builds are saved in your browser, so refreshing doesn't lose them. Nothing you build is sent to your opponent.

**🧑 Trainer** (top bar): pick the trainer sprite that stands for you in battles (about 200 to choose from: game
characters, gym leaders, champions, trainer classes). Both players see it; it's only for looks and is saved on your
device.

**✨ Recommend** (new to competitive Pokémon? start here):
- **✨ Recommend team** (top bar) builds the whole team; **✨ Recommend** on a card builds just that Pokémon.
- It fills in moves, item, nature, EVs, IVs and Tera Type, and shows **Why this build** on each card.
- It reads each Pokémon's stats, types, learnable moves and **its drafted ability** (Technician picks weak multi-hit
  moves, Guts gets a Flame Orb and Facade, Drought makes teammates lean on Fire moves, and so on).
- When Smogon has a competitive set for that Pokémon that still works with your random ability, it starts from that
  (sets built around a different ability, like a Guts set when you rolled Levitate, are skipped).
- Team synergy: one hazard setter, one hazard remover, no repeated items, Tera types spread out, Trick Room when the
  team is slow, weather teams use their weather, and Doubles gets Protect, Fake Out, Tailwind and spread moves.
  Your opponent's visible Pokémon count extra when it picks coverage moves.
- Fusion Draft follows the slot rules (each move from the right fused Pokémon).
- Abilities shape more than damage: Prankster gets status moves that go first, Regenerator and Intimidate get a
  switching move, Multiscale gets recovery, Moxie/Beast Boost stay all-out attackers, Protean/Libero count every attack
  as same-type, Swift Swim/Chlorophyll count double Speed on a rain/sun team, and absorbing/immunity abilities
  (Levitate, Flash Fire, Water Absorb…) change what it's really weak to.
- EVs come from real level-50 numbers: just enough Speed to outspeed the opposing Pokémon it can (the ones you can
  see), the rest into HP and the defense that matters more; 0 Speed IVs for Trick Room, 0 Attack IVs with no
  physical moves.
- The team gets 1–2 priority moves and 1–2 switching moves (U-turn, Volt Switch, Flip Turn…) on the Pokémon that
  suit them, and Tera is planned for the whole team: attackers take an attacking Tera, Tera Blast gets the type it
  covers best, everyone else a type that fixes its own weaknesses and the team's, with different types across the team.
- **✨ Recommend 6** (in the "Choose your 6" window, when you drafted more than 6): picks the best group from your
  builds, judging stats and how finished each build is, shared weaknesses, coverage against the opponent's visible
  Pokémon (minus any you banned), answers to each of their Pokémon, and roles (hazards, hazard removal, speed control,
  weather setter plus users). It explains who sits out and why, and suggests a lead. You can still change the picks.
- **↶ Undo recommend** puts your previous sets back. You can still tweak anything after.

**Import paste or backup** (under the Showdown paste):
- Paste a Showdown team and its sets (item, moves, nature, EVs, IVs, level, Tera Type) go onto your Pokémon with the
  same names. Handy for sets you already have in Showdown.
- **Back up all builds** copies a code with every build saved in this browser. Paste it into Import on another
  device (phone, other PC) to bring them over.

## Battle right in And Then We Fight
No Showdown server needed. In online play or test mode, press **⚔ Battle!** at the top of the team builder.
When both players have pressed it, the battle starts:
- It's Pokémon Showdown's own battle simulator (running in the host's browser) and Showdown's own battle
  viewer, with animations, HP bars and the battle log. Rules are "anything goes" like your server: every
  Pokémon and form, any ability, any move. Fusion Draft types, shinies, levels and Singles/Doubles all carry over.
- **Team preview**: click your Pokémon in the order you want them (the first one leads; in Doubles the first two).
- Each turn, pick a move (tick **Terastallize** to tera) or a Pokémon to switch to. In Doubles you choose for
  both slots, and pick a target when the move needs one. "Cancel my choice" lets you change your mind
  until your friend has chosen.
- **Battle timer** (optional, set in the lobby, off by default): each decision gets that many seconds, with a
  countdown on screen. If it runs out, the game picks the default move for you. **Forfeit** ends the game. The 🎵 and 🔊 sliders set the music and sound-effect volume (0 = off).
- **Best of 3 match:** first to 2 wins takes the match.
  - **Bring up to 6** each game. If you have more than 6 available, ⚔ Battle! asks which 6 to bring (it remembers
    your last pick); the rest sit out and stay secret.
  - **Bans:** if more than 6 Pokémon were drafted, the loser of a game bans one of the Pokémon the winner brought.
    It's out for the rest of the match (shown greyed out in the builder). With 7 drafted, a 1–1 game 3 means each
    player has exactly 6 left. With 6 or fewer drafted there are no bans.
  - Forfeits count as a loss. A tie gives no point and no ban: just replay the game.
  - **Start game N** goes straight into the next game with the sets you built (choose your 6 if there's a
    choice). **Edit sets first** takes you to the team builder.
    **Start a new match** (after someone wins it) clears the score and bans. **Save replay** downloads a game as
    an HTML file you can open anytime.
- Refreshing is fine: the host's page rebuilds the battle exactly (use "Resume room"), and a guest who reloads
  rejoins and catches up. In test mode you play both sides; the page hops to whoever still has to choose.
- **Hover** a Pokémon in the battle (or a move / switch button) for details. Your own Pokémon show their real
  ability, item and stats. For your opponent's you only see what the battle has revealed: no ability guesses,
  and **held items stay secret until revealed** (even Air Balloon: it shows up only when it
  pops or when a Ground move fails because of it). Showdown's usual speed range estimate is shown.
- **Move effectiveness** (always on): every move button says how it works on the opposing Pokémon: **Super
  effective**, **×4**, **Not very effective**, **No effect** (also for abilities and items it has revealed, like
  Levitate or Air Balloon, and status moves that can't work, like Thunder Wave on a Ground type).
- **📖 Type chart** (next to Forfeit) opens the full chart, starting with what works against the current foe.
- **Hints** (switch in the battle header, on by default, each player chooses for themselves) turns on:
  - switch suggestions: each Pokémon you could switch to says how it matches up ("Resists its attacks", "Weak to
    Fire") and the best one gets a ⭐; if your Pokémon is in a bad matchup, a note above the moves says so;
  - the damage calc in move tooltips (below).
  All of this only uses what both players can see (species, types, Tera, revealed ability/item, moves it has used),
  and a fainted foe counts as gone, so nothing shows while both sides pick replacements.
- **Damage calc** (part of Hints): hovering one of your attacking moves shows how much it does to the opposing Pokémon, using
  Smogon's damage calc: e.g. "vs Garchomp (100% left): 34–40% · max bulk 22–26%". It uses your real set and only
  what the battle has shown about theirs (types, boosts, status, screens, weather, terrain, revealed item and
  ability). Their EVs are unknown, so you see two cases: no bulk investment, and max HP + defense. "KO" / "maybe KO"
  compare with the HP they have left. Crits and random extras aren't included.
- **Match history** (on the menu): every finished match on this browser, with the score, bans and a replay of
  each game to download.
- **Draft summary image**: after the draft, **📸 Draft summary image** makes a card with both teams (sprites, types,
  abilities) to download or copy. Hidden picks stay hidden on it.
- If Showdown's site can't be reached, the battle still works with a plain text view.

Your server is still there as a backup: copy the paste below and use it in Fusion Showdown as before.

## Playing vs Claudio (the computer)
No partner around? On the home screen pick his level (**Easy**, **Normal** or **Hard**) in the **Play vs Claudio** card and press **⚔ Play vs Claudio**. Pick the draft mode and rules as usual, then
**Start draft** (to change his level, go ⌂ Home and pick another). He drafts at his own pace, builds his team with
the same ✨ Recommend logic players have, bans in best of 3, and battles.
- He plays fair: in the draft he only sees his own seat's view (your hidden picks stay hidden from him), and in battle
  only public information (species, HP %, boosts, status, field, abilities once revealed). Never your moves, items or EVs.
- **Easy**: loose picks, mostly his hardest-hitting move. **Normal**: good picks, team balance, type matchups,
  damage calcs, switches out of bad spots. **Hard**: everything Normal does plus synergy drafting (weather setters
  and users), set-ups when safe, defensive Tera, attacks that also hit your likely switch-in, leads and bans chosen
  against your team, and it remembers the types each player usually drafts and leads with (on this device).
- Refreshed or closed the page mid-match? The home screen shows **Unfinished match vs Claudio** with **Resume**
  (back to the same draft, builder or battle turn, score and bans) or **Abandon**. Signed in, it's also saved to
  your account, so you can start on your PC and finish on your phone (the card says where it was last played).
  Resuming on another device takes the match over: the first one stops with "Continued on another device".
  It's cleared everywhere when the match ends or is abandoned.
- **Saved teams**: liked a team? After the match, open **Match history** (Claudio matches say "vs Claudio (level)")
  and press **💾 Save team** on it. It keeps the Pokémon, abilities, your builds and the draft's rules (up to 5
  teams, synced to your account; a 6th asks which one to replace). Then on the main menu, **📁 My saved teams**:
  pick a difficulty and press **Play**. You skip the draft (your team and builds are ready in the builder), and
  Claudio drafts a fresh team under the same rules, never taking your Pokémon or their lines. Rename or delete
  teams from the same list.
- He talks in a speech bubble at big moments (switch it off in the Claudio box before the draft).
- Records: your wins and losses against him (per difficulty) show on your profile and in **Group → Claudio**. They
  never count toward the leaderboard or head-to-head. Each finished match also saves a short summary (his team and
  picks, KOs, turns; your Pokémon and abilities only) that only the admin can read, to improve him.

## Cards (Pokémon TCG collection)

Tap **🃏** at the top to open your collection. Your first visit gives you **500 Battle Points (BP)**.

**Earning BP**
- Online match: 100 for a win, 50 for a loss.
- Against Claudio: Easy 30 / Normal 60 / Hard 100 for a win (15 / 20 / 25 for a loss), up to 500 BP a day.
- +100 for your first match each day.
- Selling duplicates (you always keep one): common 2, uncommon 3, rare 10, holo 20, hits 35, ultra 60, secret 150,
  top chase cards 500 (like RGB Mew or the Mega Hyper Rares). Prices follow how hard a card is to pull: in each set,
  a kind of card that is rarer to pull never sells for less than a more common one.

**Packs.** Every main set from Base Set to today. **Win streaks** add bonus BP: your 3rd and 4th win in a row get a bonus, and from the 5th on a bigger one (friend matches +25 / +50, Claudio easy +5 / +15, normal +15 / +30, hard +25 / +50; Claudio streak bonuses count toward the daily Claudio limit). Friend matches and each Claudio level keep separate streaks, and a loss resets that one. Losing a match you forfeited a game in gives no BP at all (not even the first-match bonus) and ends the streak, and leaving a Claudio match unfinished ends that level's streak when you start the next one. A pack costs 50 BP, and you get one free pack a day; up to 5 free packs are saved for you if you miss a few days (the button shows how many, e.g. **Open free (3)**, and Open several uses them first). Packs follow each era's real structure (commons, uncommons, reverse holo, rare slot), so a Base Set pack has 11 cards and a Scarlet & Violet pack has two reverse slots.

**Admin: Cards page.** Group admin → **Cards** shows the card economy: BP everyone holds, packs opened, what all the
cards are worth, where BP comes from (friend matches, Claudio, the daily bonus, the starter gift, selling) and how much
goes into packs, each player's collection and best pull, trades, and a note if pack prices and rewards look out of
balance. Earned and spent are counted from December 12, 2026; balances and cards are all-time. Only the admin can see it.

**Opening a pack** (like TCG Pocket). Slide along the dashed line at the top of the pack to cut it (or just tap it);
when you open several, they're cut together. If there's a hit inside (ex, V or rarer) the pack glows gold while you cut,
rainbow for the rarest, and light bursts out when it opens. Cards come face up one at a time with their rarity marks
(◆ for commons up to ◆◆◆◆, ★ to ★★★ for hits, 👑 for the chase cards) and NEW on cards you didn't have: swipe the card
away (or tap) for the next. **Peek:** drag the card slowly and the stack tilts to show the edges of the real cards
behind it (their actual borders and art), with a foil shine and a soft glow on hits. Let go
and it springs back; flick it to send the card away. A hit gets its moment: the background turns iridescent, the card spins round, a flash and
twinkles. The results show your best pulls, then each pack.
There's music while you open packs (calm on the pack, the full band once it's cut), and each kind of hit has its own
fanfare, bigger for rarer cards (ex/V, ultra, secret, and the 👑 chase cards). Tap 🎵 or 🔊 to set the volume.

**Volume.** Anywhere there's sound (card packs, your pet, battles), tapping 🎵 or 🔊 opens two sliders: **Music** and
**Sound effects**, each with a mute button. They set this site's sound only, so other tabs aren't affected, and
they're the same levels everywhere (saved to your account). On iPhone they play even with the silent switch on (the page asks for media playback).

**Opening packs.** Tap a set's yellow **Open** button and choose how many: it starts at 1 (or tap 5, 10, or Max: as many as your BP
allows, up to 50) and they're bought in one go (today's free pack counts as the first). Tap through each pack, use
**Next pack** to jump ahead, or **Skip to the summary** to see every card from all of them at once, rarest first.

**Binder.** Pick a set to see what you have (missing cards greyed out, ×N for duplicates). Tap a card to see it big, sell a duplicate, or pin it to your profile (up to 3).

**Show off.** Your profile shows your pinned cards (or best pulls). Group → **Cards** ranks everyone by different cards, total cards and completed sets.

**Trading.** Cards → Trades → New trade. Pick a friend, the cards you give, and any of their cards you'd like (even their only copy, marked "only 1"). Nothing changes hands unless they accept. Your cards are held in the offer until they answer; if they decline, or you cancel first, your cards come back.
