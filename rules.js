// Loot & Scoot — game rules.
// This file knows nothing about screens or buttons. It only holds the game
// state and the rules for changing it, so the host's browser can run the
// real game for online play.
//
// The game is 3 rounds. Each turn of a round:
//   'pick'  everyone secretly chooses 1 card from their hand (2 with a Bag
//           of Holding). When the last player has chosen, the cards are
//           revealed, and every hand is passed to the player on the left.
// When only 1 card is left in each hand, it is placed automatically and the
// round is scored. Dragon Hoards are kept and scored at the end of the game.

(function (root) {
  'use strict';

  // count: copies in the 108-card deck. value: Adventurer points.
  const CARDS = {
    rogue: { name: 'Rogue', icon: '🗡️', count: 10, value: 3, adventurer: true, text: '3 points. 9 on a Potion.' },
    wizard: { name: 'Wizard', icon: '🧙', count: 5, value: 2, adventurer: true, text: '2 points. 6 on a Potion.' },
    barbarian: { name: 'Barbarian', icon: '🪓', count: 5, value: 1, adventurer: true, text: '1 point. 3 on a Potion.' },
    potion: { name: 'Potion', icon: '🧪', count: 6, text: 'Your next Adventurer goes on it and scores triple.' },
    scroll: { name: 'Spell Scroll', icon: '📜', count: 14, text: 'A set of 3 scores 10.' },
    boots: { name: 'Adventurer Boots', icon: '👢', count: 14, text: 'A pair scores 5.' },
    weapon: { name: 'Weapon', icon: '⚔️', count: 14, text: '1, 2, 3, 4, 5+ weapons score 1, 3, 6, 10, 15.' },
    gem3: { name: 'Magic Gems', icon: '💎', gems: 3, count: 8, text: 'Most gems: 6 points. Second most: 3.' },
    gem2: { name: 'Magic Gems', icon: '💎', gems: 2, count: 12, text: 'Most gems: 6 points. Second most: 3.' },
    gem1: { name: 'Magic Gem', icon: '💎', gems: 1, count: 6, text: 'Most gems: 6 points. Second most: 3.' },
    hoard: { name: 'Dragon Hoard', icon: '🐉', count: 10, text: 'Kept all game. Most at the end: +6. Fewest: −6.' },
    bag: { name: 'Bag of Holding', icon: '🎒', count: 4, text: 'On a later turn, take 2 cards. Then the Bag goes back in your hand.' },
  };
  const TYPES = Object.keys(CARDS); // also the order cards are sorted in a hand
  const HAND_SIZE = { 2: 10, 3: 9, 4: 8, 5: 7 };
  const ROUNDS = 3;
  const WEAPON_POINTS = [0, 1, 3, 6, 10, 15];
  const GEM_FIRST = 6;
  const GEM_SECOND = 3;
  const HOARD_POINTS = 6;

  // ---------- Deck ----------

  function buildDeck() {
    const deck = [];
    for (const type of TYPES) {
      for (let k = 1; k <= CARDS[type].count; k++) deck.push({ id: `${type}-${k}`, type });
    }
    return deck;
  }

  function shuffle(cards, random = Math.random) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const sortHand = (hand) => hand.sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || (a.id < b.id ? -1 : 1));

  // ---------- Helpers ----------

  const cardName = (type) => {
    const c = CARDS[type];
    return c.gems ? `${c.gems} ${c.gems === 1 ? 'Magic Gem' : 'Magic Gems'}` : c.name;
  };
  const cardLabel = (type) => `${CARDS[type].icon} ${cardName(type)}`;
  const nameOf = (state, i) => state.players[i].name;
  const isAdventurer = (type) => !!CARDS[type].adventurer;

  function addEvent(state, text, extra = {}) {
    const ev = { seq: ++state.seq, text, private: {}, ...extra };
    state.log.push(ev);
    state.lastEvent = ev;
    return ev;
  }

  // A Potion in front of the player with no Adventurer on it yet.
  function freePotion(table) {
    return table.find((c) => c.type === 'potion' && !table.some((a) => a.onPotion === c.id));
  }

  // Can this player use a Bag of Holding this turn?
  function canUseBag(state, player) {
    return state.phase === 'pick' && state.table[player].some((c) => c.type === 'bag') && state.hands[player].length >= 2;
  }

  // Put a collected card in front of a player. Dragon Hoards go to the pile
  // kept all game; an Adventurer goes onto a free Potion if there is one.
  function placeCard(state, player, card) {
    if (card.type === 'hoard') {
      state.hoards[player].push(card);
      return;
    }
    if (isAdventurer(card.type)) {
      const potion = freePotion(state.table[player]);
      if (potion) card.onPotion = potion.id;
    }
    state.table[player].push(card);
  }

  // ---------- Scoring ----------

  // Split `points` among the players at `indexes`, ignoring any remainder.
  const split = (points, indexes) => Math.floor(points / indexes.length);

  // Points for the most and second most gems. You need at least 1 gem to score.
  function gemPoints(counts) {
    const pts = counts.map(() => 0);
    const max = Math.max(...counts);
    if (max <= 0) return pts;
    const top = counts.map((n, i) => i).filter((i) => counts[i] === max);
    top.forEach((i) => { pts[i] = split(GEM_FIRST, top); });
    if (top.length > 1) return pts; // a tie for the most: no second place
    const rest = counts.filter((n) => n < max);
    const second = rest.length ? Math.max(...rest) : 0;
    if (second <= 0) return pts;
    const runners = counts.map((n, i) => i).filter((i) => counts[i] === second);
    runners.forEach((i) => { pts[i] = split(GEM_SECOND, runners); });
    return pts;
  }

  // End-of-game points for Dragon Hoards.
  function hoardPoints(counts) {
    const pts = counts.map(() => 0);
    const max = Math.max(...counts);
    const min = Math.min(...counts);
    if (max === min) return pts; // everyone has the same: nobody scores
    const top = counts.map((n, i) => i).filter((i) => counts[i] === max);
    top.forEach((i) => { pts[i] = split(HOARD_POINTS, top); });
    if (counts.length > 2) { // no penalty in a 2-player game
      const low = counts.map((n, i) => i).filter((i) => counts[i] === min);
      low.forEach((i) => { pts[i] = -split(HOARD_POINTS, low); });
    }
    return pts;
  }

  // Score the cards in front of every player (works mid-round too, as a preview).
  function scoreRound(state) {
    const gemCounts = state.table.map((t) => t.reduce((n, c) => n + (CARDS[c.type].gems || 0), 0));
    const gemPts = gemPoints(gemCounts);
    return state.table.map((t, i) => {
      const count = (type) => t.filter((c) => c.type === type).length;
      const boots = count('boots');
      const scrolls = count('scroll');
      const weapons = count('weapon');
      const adventurers = t.filter((c) => isAdventurer(c.type))
        .reduce((n, c) => n + CARDS[c.type].value * (c.onPotion ? 3 : 1), 0);
      const s = {
        gems: gemCounts[i], gemPts: gemPts[i],
        boots, bootPts: Math.floor(boots / 2) * 5,
        scrolls, scrollPts: Math.floor(scrolls / 3) * 10,
        weapons, weaponPts: WEAPON_POINTS[Math.min(weapons, 5)],
        adventurerPts: adventurers,
      };
      s.total = s.gemPts + s.bootPts + s.scrollPts + s.weaponPts + s.adventurerPts;
      return s;
    });
  }

  // ---------- Setup ----------

  function createGame({ players, teaching = false, random = Math.random }) {
    const n = players.length;
    if (n < 2 || n > 5) throw new Error('Loot & Scoot needs 2 to 5 players.');
    const state = {
      players: players.map((p, i) => ({ id: i, name: p.name, isBot: !!p.isBot })),
      teaching,
      handSize: HAND_SIZE[n],
      round: 0,
      turn: 0,          // turn number within the round, from 1
      deck: shuffle(buildDeck(), random),
      discard: [],
      hands: players.map(() => []),
      picks: players.map(() => null),   // card ids each player has chosen this turn
      table: players.map(() => []),     // cards collected this round
      hoards: players.map(() => []),    // Dragon Hoards, kept all game
      roundScores: [],                  // one list of score breakdowns per finished round
      totals: players.map(() => 0),
      reveal: null,                     // what everyone took on the last turn
      final: null,
      winners: [],
      phase: 'pick',
      log: [],
      seq: 0,
      lastEvent: null,
      random,
    };
    startRound(state);
    return state;
  }

  function startRound(state) {
    state.round++;
    state.turn = 1;
    state.reveal = null;
    state.hands = state.players.map(() => sortHand(state.deck.splice(-state.handSize)));
    state.picks = state.players.map(() => null);
    state.phase = 'pick';
    addEvent(state, `Round ${state.round} of ${ROUNDS}: everyone is dealt ${state.handSize} cards. Choose a card to keep!`, { kind: 'round-start' });
  }

  // ---------- Playing ----------

  // A player secretly chooses 1 card (or 2 with a Bag of Holding).
  function pick(state, player, { cardIds } = {}) {
    if (state.phase !== 'pick') throw new Error('It is not time to choose a card.');
    if (state.picks[player]) throw new Error('You have already chosen this turn.');
    const ids = Array.isArray(cardIds) ? cardIds.map(String) : [];
    if (ids.length < 1 || ids.length > 2 || new Set(ids).size !== ids.length) throw new Error('Choose 1 card (or 2 with a Bag of Holding).');
    if (ids.some((id) => !state.hands[player].some((c) => c.id === id))) throw new Error('That card is not in your hand.');
    if (ids.length === 2 && !canUseBag(state, player)) throw new Error('You need a Bag of Holding in front of you to take 2 cards.');
    state.picks[player] = ids;
    if (state.picks.every(Boolean)) revealAll(state);
  }

  // Everyone has chosen: turn the cards face up, then pass the hands left.
  function revealAll(state) {
    const n = state.players.length;
    const taken = state.players.map(() => []);
    const bagUsed = state.players.map(() => false);
    state.players.forEach((p, i) => {
      for (const id of state.picks[i]) {
        const k = state.hands[i].findIndex((c) => c.id === id);
        const card = state.hands[i].splice(k, 1)[0];
        placeCard(state, i, card);
        taken[i].push(card);
      }
      if (taken[i].length === 2) {
        // The Bag of Holding goes back into the hand, to be passed on.
        const k = state.table[i].findIndex((c) => c.type === 'bag');
        state.hands[i].push(state.table[i].splice(k, 1)[0]);
        bagUsed[i] = true;
      }
    });
    const parts = state.players.map((p, i) => `${p.name}${bagUsed[i] ? ' used a Bag of Holding and' : ''} took ${taken[i].map((c) => cardLabel(c.type)).join(' and ')}`);
    state.reveal = { round: state.round, turn: state.turn, taken, bagUsed, last: null };
    addEvent(state, `Revealed: ${parts.join('; ')}.`, { kind: 'reveal', turn: state.turn, taken: JSON.parse(JSON.stringify(taken)), bagUsed });

    // Pass every hand to the player on the left.
    state.hands = state.players.map((p, i) => sortHand(state.hands[(i - 1 + n) % n]));
    state.picks = state.players.map(() => null);
    state.turn++;

    if (state.hands[0].length === 1) {
      // The final card of each hand is simply placed.
      const last = state.hands.map((h) => h[0]);
      last.forEach((card, i) => placeCard(state, i, card));
      state.hands = state.players.map(() => []);
      state.reveal.last = last;
      addEvent(state, `Last cards passed on: ${state.players.map((p, i) => `${p.name} gets ${cardLabel(last[i].type)}`).join('; ')}.`, { kind: 'last', last: JSON.parse(JSON.stringify(last)) });
      endRound(state);
    }
  }

  function endRound(state) {
    const scores = scoreRound(state);
    scores.forEach((s, i) => { state.totals[i] += s.total; });
    state.roundScores.push(scores);
    const best = Math.max(...scores.map((s) => s.total));
    const tops = state.players.filter((p, i) => scores[i].total === best).map((p) => p.name);
    addEvent(state, `Round ${state.round} scored: ${state.players.map((p, i) => `${p.name} ${scores[i].total}`).join(', ')}. Best round: ${tops.join(' and ')}.`,
      { kind: 'round', big: true, round: state.round, scores, totals: state.totals.slice(),
        table: JSON.parse(JSON.stringify(state.table)), hoards: state.hoards.map((h) => h.length) });
    // Everything but the Dragon Hoards is discarded.
    state.table.forEach((t) => t.forEach((c) => { delete c.onPotion; state.discard.push(c); }));
    state.table = state.players.map(() => []);
    if (state.round < ROUNDS) startRound(state);
    else endGame(state);
  }

  function endGame(state) {
    const counts = state.hoards.map((h) => h.length);
    const pts = hoardPoints(counts);
    pts.forEach((p, i) => { state.totals[i] += p; });
    state.final = { hoards: counts, hoardPts: pts };
    // Most points wins; a tie goes to the most Dragon Hoards.
    const best = Math.max(...state.totals);
    let winners = state.players.map((p) => p.id).filter((i) => state.totals[i] === best);
    if (winners.length > 1) {
      const most = Math.max(...winners.map((i) => counts[i]));
      winners = winners.filter((i) => counts[i] === most);
    }
    state.winners = winners;
    state.phase = 'gameOver';
    const hoardText = pts.some((p) => p) ? state.players.map((p, i) => (pts[i] ? `${p.name} ${pts[i] > 0 ? '+' : ''}${pts[i]}` : '')).filter(Boolean).join(', ') : 'nobody scores (a tie)';
    addEvent(state, `Dragon Hoards: ${hoardText}.`, { kind: 'hoards' });
    addEvent(state, `${winners.map((i) => nameOf(state, i)).join(' and ')} ${winners.length > 1 ? 'share the win' : 'wins'} with ${best} points!`, { kind: 'win' });
  }

  // ---------- Who the game is waiting on ----------

  function waitingFor(state) {
    if (state.phase !== 'pick') return [];
    return state.players.map((p) => p.id).filter((i) => !state.picks[i]);
  }

  // What one player may see. Other hands, other choices and the deck stay hidden.
  function viewFor(state, player) {
    const { random, ...rest } = state;
    const view = JSON.parse(JSON.stringify(rest));
    const hide = (list) => list.map(() => null);
    view.hands = view.hands.map((h, i) => (i === player ? h : hide(h)));
    view.picks = view.picks.map((p, i) => (i === player || !p ? p : hide(p)));
    view.deck = hide(view.deck);
    view.discard = hide(view.discard);
    view.canBag = view.players.map((p, i) => canUseBag(state, i));
    const strip = (ev) => { ev.private = ev.private[player] ? { [player]: ev.private[player] } : {}; };
    view.log.forEach(strip);
    if (view.lastEvent) strip(view.lastEvent);
    return view;
  }

  // A move sent by a player: { type: 'pick', cardIds: [id] or [id, id] }
  function applyAction(state, player, action) {
    if (!action) throw new Error('Missing action.');
    if (action.type === 'pick') return pick(state, player, action);
    throw new Error('Unknown action.');
  }

  const PL = {
    CARDS, TYPES, HAND_SIZE, ROUNDS, WEAPON_POINTS,
    buildDeck, shuffle, sortHand, cardName, cardLabel, isAdventurer, freePotion, canUseBag,
    gemPoints, hoardPoints, scoreRound,
    createGame, pick, waitingFor, viewFor, applyAction,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PL;
  else root.PL = PL;
})(typeof window !== 'undefined' ? window : globalThis);
