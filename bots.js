// Computer adventurers: a simple, readable strategy.
// Each card in the hand gets a rough worth based on what the computer already
// has in front of it and how many turns are left in the round. It keeps the
// best one, with a little randomness so it isn't predictable. Teaching-mode
// hints use the same worth and reasons.

(function (root) {
  'use strict';
  const PL = root.PL || (typeof require !== 'undefined' ? require('./rules.js') : null);

  // Roughly how many points `type` is worth to player `me` right now.
  // `extra` lists card types already chosen this turn (with a Bag of Holding).
  // Returns { worth, why }.
  function judge(state, me, type, extra = []) {
    const mine = state.table[me].map((c) => c.type).concat(extra);
    const count = (t) => mine.filter((x) => x === t).length;
    const later = state.hands[me].length - 1 - extra.length; // cards still to come this round
    const spec = PL.CARDS[type];
    switch (type) {
      case 'scroll': {
        const have = count('scroll') % 3;
        if (have === 2) return { worth: 10, why: 'it completes a set of 3 Spell Scrolls for 10 points' };
        if (have === 1) return later >= 2 ? { worth: 4, why: 'one more Spell Scroll after it would make a set of 3' } : { worth: 0, why: 'there is not enough time left to finish a set of Scrolls' };
        return later >= 4 ? { worth: 2.5, why: 'it starts a set of Scrolls, but you need 2 more' } : { worth: 0.5, why: 'a set of 3 Scrolls is unlikely this late' };
      }
      case 'boots':
        if (count('boots') % 2 === 1) return { worth: 5, why: 'it pairs your single Boot for 5 points' };
        return later >= 2 ? { worth: 2.5, why: 'it starts a pair of Boots' } : { worth: 0.5, why: 'a single Boot scores nothing' };
      case 'weapon': {
        const n = count('weapon');
        const gain = PL.WEAPON_POINTS[Math.min(n + 1, 5)] - PL.WEAPON_POINTS[Math.min(n, 5)];
        return { worth: gain + (n < 4 && later >= 2 ? 0.5 : 0), why: `Weapon number ${n + 1} adds ${gain} point${gain === 1 ? '' : 's'}` };
      }
      case 'gem1': case 'gem2': case 'gem3': {
        const myGems = mine.reduce((g, t) => g + (PL.CARDS[t].gems || 0), 0);
        const best = Math.max(0, ...state.table.map((t, i) => (i === me ? 0 : t.reduce((g, c) => g + (PL.CARDS[c.type].gems || 0), 0))));
        const close = myGems + spec.gems >= best && myGems <= best + 3;
        return { worth: spec.gems * (close ? 1.6 : 1), why: close ? 'it helps you win the race for the most gems' : 'gems count toward the most-gems prize' };
      }
      case 'rogue': case 'wizard': case 'barbarian': {
        const potions = count('potion');
        const onPotions = state.table[me].filter((c) => c.onPotion).length + extra.filter((t) => PL.isAdventurer(t)).length;
        if (potions > onPotions) return { worth: spec.value * 3, why: `your Potion triples it to ${spec.value * 3} points` };
        return { worth: spec.value, why: `it scores ${spec.value} point${spec.value === 1 ? '' : 's'}` };
      }
      case 'potion':
        if (later >= 4) return { worth: 4, why: 'a Potion now can triple an Adventurer later' };
        if (later >= 2) return { worth: 2, why: 'there is still a little time to find an Adventurer for it' };
        return { worth: 0, why: 'there is no time left to put an Adventurer on it' };
      case 'hoard': {
        const mineH = state.hoards[me].length;
        const others = state.hoards.filter((h, i) => i !== me).map((h) => h.length);
        const behind = mineH <= Math.min(...others);
        const lateGame = state.round === PL.ROUNDS ? 1 : 0;
        return { worth: 2.5 + (behind ? 1.5 + lateGame : 0), why: behind ? 'you have the fewest Dragon Hoards, which costs 6 at the end' : 'Dragon Hoards count at the end of the game' };
      }
      case 'bag':
        if (later >= 4) return { worth: 3, why: 'a Bag of Holding lets you take 2 cards on a later turn' };
        return { worth: 0.5, why: 'there are few turns left to use a Bag of Holding' };
      default:
        return { worth: 0, why: '' };
    }
  }

  // The best card in the hand (ignoring `skip`), with a little randomness.
  function best(state, me, { skipId = null, extra = [], wiggle = 0.6 } = {}) {
    let top = null;
    for (const card of state.hands[me]) {
      if (card.id === skipId) continue;
      const j = judge(state, me, card.type, extra);
      const score = j.worth + Math.random() * wiggle;
      if (!top || score > top.score) top = { card, score, ...j };
    }
    return top;
  }

  // Returns { cardIds } for the cards to keep this turn.
  function chooseCards(state, me) {
    const first = best(state, me);
    const ids = [first.card.id];
    if (PL.canUseBag(state, me)) {
      const second = best(state, me, { skipId: first.card.id, extra: [first.card.type] });
      if (second && second.worth >= 3) ids.push(second.card.id);
    }
    return { cardIds: ids };
  }

  // Teaching hint: what a computer would keep, and why.
  function advice(state, me) {
    const first = best(state, me, { wiggle: 0 });
    const out = { card: first.card, why: first.why, second: null };
    if (PL.canUseBag(state, me)) {
      const second = best(state, me, { skipId: first.card.id, extra: [first.card.type], wiggle: 0 });
      if (second && second.worth >= 3) out.second = { card: second.card, why: second.why };
    }
    return out;
  }

  const Bots = { judge, chooseCards, advice };
  if (typeof module !== 'undefined' && module.exports) module.exports = Bots;
  else root.Bots = Bots;
})(typeof window !== 'undefined' ? window : globalThis);
