// Rules checks. Open tests/tests.html in a browser to run them.

(function (root) {
  'use strict';
  const PL = root.PL;
  const Bots = root.Bots;
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
  }
  function eq(actual, expected, msg) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${msg || 'Expected'} ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }
  function throws(fn, msg) {
    try { fn(); } catch (e) { return; }
    throw new Error(msg || 'Expected an error');
  }

  let nextId = 0;
  const c = (type) => ({ id: `${type}-t${nextId++}`, type });
  const game = (n = 3) => PL.createGame({ players: Array.from({ length: n }, (_, i) => ({ name: `P${i}` })) });
  // Rig hands and tables for a test.
  function rig(hands, tables) {
    const g = game(hands.length);
    g.hands = hands.map((h) => h.slice());
    if (tables) g.table = tables.map((t) => t.slice());
    return g;
  }
  const pickFirst = (g) => g.players.forEach((p, i) => { if (!g.picks[i]) PL.pick(g, i, { cardIds: [g.hands[i][0].id] }); });

  test('Deck has 108 cards with the right mix', () => {
    const deck = PL.buildDeck();
    eq(deck.length, 108, 'Deck size');
    const count = (t) => deck.filter((x) => x.type === t).length;
    eq([count('boots'), count('scroll'), count('weapon')], [14, 14, 14]);
    eq([count('gem1'), count('gem2'), count('gem3')], [6, 12, 8]);
    eq([count('rogue'), count('wizard'), count('barbarian')], [10, 5, 5]);
    eq([count('hoard'), count('potion'), count('bag')], [10, 6, 4]);
    eq(new Set(deck.map((x) => x.id)).size, 108, 'Unique ids');
  });

  test('Hand sizes depend on the number of players', () => {
    eq([2, 3, 4, 5].map((n) => game(n).hands[0].length), [10, 9, 8, 7]);
    throws(() => game(1));
    throws(() => game(6));
  });

  test('Gems: rulebook example (5, 3, 3, 2) scores 6, 1, 1, 0', () => {
    eq(PL.gemPoints([5, 3, 3, 2]), [6, 1, 1, 0]);
  });
  test('Gems: a tie for most splits 6 and gives no second place', () => {
    eq(PL.gemPoints([4, 4, 2]), [3, 3, 0]);
    eq(PL.gemPoints([4, 4, 4, 1]), [2, 2, 2, 0]);
    eq(PL.gemPoints([4, 4, 4, 4, 1]), [1, 1, 1, 1, 0]);
  });
  test('Gems: you need at least 1 gem to score', () => {
    eq(PL.gemPoints([0, 0, 0]), [0, 0, 0]);
    eq(PL.gemPoints([3, 0, 0]), [6, 0, 0]);
  });

  test('Dragon Hoards: rulebook example (4, 3, 0, 0) scores +6, 0, −3, −3', () => {
    eq(PL.hoardPoints([4, 3, 0, 0]), [6, 0, -3, -3]);
  });
  test('Dragon Hoards: all equal scores nothing; 2 players have no penalty', () => {
    eq(PL.hoardPoints([2, 2, 2]), [0, 0, 0]);
    eq(PL.hoardPoints([3, 1]), [6, 0]);
    eq(PL.hoardPoints([2, 2, 0, 1]), [3, 3, -6, 0]);
  });

  test('Sets: Boots pairs, Scroll triples and the Weapon table', () => {
    const g = rig([[], [], []], [
      [c('boots'), c('boots'), c('boots'), c('scroll'), c('scroll'), c('scroll'), c('scroll')],
      [c('weapon'), c('weapon'), c('weapon'), c('weapon')],
      [c('weapon'), c('weapon'), c('weapon'), c('weapon'), c('weapon'), c('weapon'), c('bag')],
    ]);
    const s = PL.scoreRound(g);
    eq([s[0].bootPts, s[0].scrollPts], [5, 10]);
    eq([s[1].weaponPts, s[2].weaponPts], [10, 15]);
  });

  test('An Adventurer goes onto a Potion you already have and scores triple', () => {
    const g = rig([[c('rogue'), c('bag'), c('bag')], [c('wizard'), c('bag'), c('bag')], [c('barbarian'), c('bag'), c('bag')]],
      [[c('potion')], [], [c('potion'), c('potion')]]);
    pickFirst(g);
    const s = PL.scoreRound(g);
    eq(s.map((x) => x.adventurerPts), [9, 2, 3]);
  });
  test('Only one Adventurer per Potion', () => {
    const g = rig([[], [], []], [[c('potion')], [], []]);
    const r1 = c('rogue');
    const r2 = c('rogue');
    g.hands = [[r1, r2, c('bag'), c('bag')], [c('bag'), c('bag'), c('bag'), c('bag')], [c('bag'), c('bag'), c('bag'), c('bag')]];
    pickFirst(g); // P0 takes r1 onto the Potion
    g.hands[0] = [r2, c('bag'), c('bag')];
    pickFirst(g); // P0 takes r2: no free Potion
    eq(PL.scoreRound(g)[0].adventurerPts, 12);
  });
  test('A lone Potion scores nothing', () => {
    const g = rig([[], [], []], [[c('potion'), c('bag')], [], []]);
    eq(PL.scoreRound(g)[0].total, 0);
  });

  test('Choices stay secret until everyone has chosen, then hands pass left', () => {
    const g = game(3);
    const before = g.hands.map((h) => h.map((x) => x.id));
    PL.pick(g, 0, { cardIds: [before[0][0]] });
    eq(g.table[0].length + g.hoards[0].length, 0, 'Nothing revealed yet');
    eq(PL.viewFor(g, 1).picks[0], [null], 'Others cannot see the choice');
    throws(() => PL.pick(g, 0, { cardIds: [before[0][1]] }), 'Cannot choose twice');
    PL.pick(g, 1, { cardIds: [before[1][0]] });
    PL.pick(g, 2, { cardIds: [before[2][0]] });
    eq(g.turn, 2);
    eq(g.hands[1].map((x) => x.id).sort(), before[0].slice(1).sort(), 'Player 1 now holds what Player 0 passed');
    eq(g.hands[0].map((x) => x.id).sort(), before[2].slice(1).sort(), 'Player 0 now holds what Player 2 passed');
  });

  test('Bag of Holding: take 2, then the Bag goes back into the hand and is passed on', () => {
    const bag = c('bag');
    const g = rig([[c('weapon'), c('weapon'), c('boots')], [c('boots'), c('boots'), c('boots')], [c('scroll'), c('scroll'), c('scroll')]],
      [[bag], [], []]);
    throws(() => PL.pick(g, 1, { cardIds: [g.hands[1][0].id, g.hands[1][1].id] }), 'No Bag, no second card');
    PL.pick(g, 0, { cardIds: [g.hands[0][0].id, g.hands[0][1].id] });
    pickFirst(g);
    eq(g.table[0].map((x) => x.type), ['weapon', 'weapon'], 'Bag left the table');
    eq(g.hands[1].some((x) => x.id === bag.id), true, 'The Bag was passed to the left');
    eq(g.hands.map((h) => h.length), [2, 2, 2], 'Hands stay the same size');
  });
  test('A Bag taken this turn cannot be used until a later turn', () => {
    const g = rig([[c('bag'), c('weapon'), c('weapon')], [c('boots'), c('boots'), c('boots')], [c('scroll'), c('scroll'), c('scroll')]]);
    throws(() => PL.pick(g, 0, { cardIds: [g.hands[0][0].id, g.hands[0][1].id] }));
  });

  test('The last card is placed automatically and the round is scored', () => {
    const g = game(3);
    while (g.round === 1) pickFirst(g);
    eq(g.round, 2);
    eq(g.roundScores.length, 1);
    eq(g.table.map((t) => t.length), [0, 0, 0], 'Tables cleared');
    eq(g.hands[0].length, 9, 'New hand dealt');
    const kept = g.hoards.reduce((n, h) => n + h.length, 0);
    eq(g.discard.length + kept, 27, 'Every card went to the discard or the Hoard pile');
  });

  test('Ties are broken by the most Dragon Hoards', () => {
    const g = game(2);
    g.round = 3;
    g.totals = [20, 20];
    g.hoards = [[c('hoard')], [c('hoard'), c('hoard')]];
    g.hands = [[c('bag'), c('bag')], [c('bag'), c('bag')]];
    g.table = [[], []];
    pickFirst(g);
    eq(g.phase, 'gameOver');
    eq(g.totals, [20, 26]);
    eq(g.winners, [1]);
  });

  // Whole games played by computers, checking that no card is ever lost.
  test('400 computer games (2–5 players) finish with every card accounted for', () => {
    for (let k = 0; k < 400; k++) {
      const n = 2 + (k % 4);
      const g = PL.createGame({ players: Array.from({ length: n }, (_, i) => ({ name: `B${i}`, isBot: true })) });
      let steps = 0;
      while (g.phase !== 'gameOver') {
        if (steps++ > 500) throw new Error('Game never ended');
        for (const i of PL.waitingFor(g)) PL.pick(g, i, Bots.chooseCards(g, i));
        const inPlay = g.deck.length + g.discard.length + g.hoards.flat().length
          + g.hands.flat().length + g.table.flat().length;
        if (inPlay !== 108) throw new Error(`Card count is ${inPlay} in game ${k}`);
      }
      if (g.roundScores.length !== 3) throw new Error('Expected 3 rounds');
      if (!g.winners.length) throw new Error('No winner');
    }
  });

  test('A player view hides other hands and the deck', () => {
    const g = game(3);
    const v = PL.viewFor(g, 1);
    eq(v.hands[0].every((x) => x === null), true);
    eq(v.hands[1].every((x) => x !== null), true);
    eq(v.deck.every((x) => x === null), true);
    eq('random' in v, false);
  });

  const out = document.getElementById('results');
  const bad = results.filter((r) => !r.ok);
  out.innerHTML = `<h2 class="${bad.length ? 'bad' : 'ok'}">${results.length - bad.length} of ${results.length} passed</h2>`
    + results.map((r) => `<div class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ` — ${r.error}`}</div>`).join('');
})(window);
