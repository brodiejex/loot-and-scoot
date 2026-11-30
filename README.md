# 💰 Loot & Scoot

A card-drafting game for 2–5 adventurers. Everyone secretly keeps one card from their hand,
then passes the rest to the left. Match Boots, collect Spell Scrolls, race for Magic Gems,
power up your Adventurers with Potions, and hoard Dragon treasure across three rounds.

## How to play it

Double-click `index.html` to open it in your web browser. Nothing to install.

- **2–5 players**: any mix of people and computer adventurers.
- **Same device**: a "Pass the device" screen hides each person's hand until they tap
  *I'm ready*. When several people share the device, what everyone revealed pops up
  before the device moves on.
- **Teaching mode**: a hint for every choice ("a computer would keep the Weapon, because…").
- **Online**: one person chooses *Host an online game* and shares the 4-letter room code
  (or invite link). Everyone else chooses *Join an online game*.

## The cards (108)

| Card | Copies | Scoring |
|---|---|---|
| 🗡️ Rogue · 🧙 Wizard · 🪓 Barbarian | 10 · 5 · 5 | 3 · 2 · 1 points, triple on a Potion |
| 🧪 Potion | 6 | Your next Adventurer goes on it (one each) |
| 📜 Spell Scroll | 14 | Each set of 3 scores 10 |
| 👢 Adventurer Boots | 14 | Each pair scores 5 |
| ⚔️ Weapon | 14 | 1, 2, 3, 4, 5+ score 1, 3, 6, 10, 15 |
| 💎 Magic Gems (1 · 2 · 3) | 6 · 12 · 8 | Most gems 6, second 3 |
| 🐉 Dragon Hoard | 10 | Kept all game. Most +6, fewest −6 at the end |
| 🎒 Bag of Holding | 4 | On a later turn, take 2 cards, then pass the Bag on |

The full rules are under *How to play* in the game. One rule the rulebook doesn't spell out:
you need at least 1 gem to score for gems.

## 📺 Remote players (playing over a video call)

For someone who can only watch, for example over Google Meet. They see their hand numbered
1, 2, 3… and say the number of the card they want (or "Bag of Holding" and two numbers).
You click it on face-down cards, or type the number and press Enter (0 for a 10th card,
B for the Bag of Holding).

- **One computer:** in *Play on this device*, click a player's type until it says
  **📺 Remote**. When the game starts, open their screen in a new tab, then in Google
  Meet choose *Present → A tab* and share only that tab.
- **Two devices:** host an online game, have the second device join under the remote
  player's name, and in the room switch them to **📺 Screen only**.

## How online play works

The host's browser runs the game and sends each player only what they're allowed to see.
Devices connect directly using [PeerJS](https://peerjs.com/) (WebRTC). The host must keep
the page open. A player who drops out can rejoin with the same name, and the host can tap
*Let a computer play* on their seat meanwhile.

## Files

| File | What it does |
|---|---|
| `rules.js` | The game rules: dealing, choosing, passing, Potions, Bags and scoring. No screen code. |
| `bots.js` | How computer adventurers choose cards (also used for teaching hints). |
| `game.js` | The screens and buttons, for both same-device and online games. |
| `online.js` | Connects devices for online play. |
| `style.css` | Colors, card designs and layout. |
| `tests/tests.html` | Open in a browser to run the rules checks (includes 400 computer-only games). |

## Card art

The cards use emoji designs for now. To add pictures later, make small copies
(480 × 720 `.webp`) in `art/cards/` and list them in `CARD_ART` at the top of `game.js`,
for example `weapon: 'art/cards/weapon.webp'`. Set `BACK_ART` for the face-down card.
