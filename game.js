// Loot & Scoot — screens for playing on one device or online.
// The rules live in rules.js, the computer players in bots.js and the
// connections in online.js; this file draws the game and reacts to clicks.
//
// Modes:
//   local  — everyone shares this device
//   host   — this browser runs the real game and sends each player their view
//   client — this browser shows the view the host sends and sends back moves
//   screen — a display-only tab for a 📺 Remote player in a local game
//
// 📺 Remote players can only watch (for example over a video call). They see
// their cards numbered 1, 2, 3… and say a number; whoever runs the game
// clicks that number on face-down cards, so nobody else sees the hand.
// (Numbers, not letters: B/D/E/P sound alike over a call.)

(function () {
  'use strict';

  const app = document.getElementById('app');
  const overlay = document.getElementById('overlay');
  const rulesLayer = document.getElementById('rules-layer');
  const TITLE = 'Loot & Scoot';
  const LOGO = '💰';
  const MAX_PLAYERS = 5;
  // Card numbers for remote players. The 10th card is typed with the 0 key.
  const slotNumber = (k) => String(k + 1);
  const slotKey = (k) => String((k + 1) % 10);
  const seatNumber = (i) => String(i + 1);
  // Finished card pictures, if any are made later (see the README). A card
  // left out of this list uses its emoji design.
  const CARD_ART = {};
  const BACK_ART = null;
  [...Object.values(CARD_ART), BACK_ART].filter(Boolean).forEach((src) => { new Image().src = src; });

  const BOT_NAMES = ['Grimbold', 'Elowen', 'Thrak', 'Seraphine', 'Pip', 'Morwen', 'Bramble'];

  let mode = 'local';
  let game = null;    // local/host: the real game state; client/screen: this player's view of it
  let ui = {};        // what this screen is showing
  let teaching = true;
  let keys = null;    // keys while entering a remote player's choice: { '2': fn, Enter: fn, … }

  // Online only
  let net = null;     // connection from online.js
  let me = null;      // this device's seat number (also the seat a screen tab shows)
  let roomCode = '';
  let lobby = [];     // host: seats with connections; client: public seat list from the host
  let lastJoin = null;

  // Same-computer tabs talk to each other over this channel.
  const screenChannel = 'BroadcastChannel' in window ? new BroadcastChannel('lootandscoot-screens') : null;

  // ---------- Small helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (i) => esc(game.players[i].name);
  const isHost = () => mode === 'host';
  const label = (type) => esc(PL.cardLabel(type));
  const waiting = () => (game ? PL.waitingFor(game) : []);
  const canBag = (i) => (game.canBag ? !!game.canBag[i] : PL.canUseBag(game, i));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // Is seat i a 📺 Remote player whose choices are entered on this device?
  function isRelay(i) {
    if (mode === 'local') return !!(ui.relay && ui.relay[i]);
    if (mode === 'host') return !!(lobby[i] && lobby[i].relay);
    return false;
  }
  const relaySeats = () => (game ? game.players.map((p) => p.id).filter(isRelay) : []);
  // People physically using this device (local mode).
  const humans = () => game.players.filter((p) => !p.isBot && !isRelay(p.id)).map((p) => p.id);
  const multiHuman = () => humans().length > 1;
  // Is this device only showing a remote player's cards?
  const isDisplay = () => mode === 'screen' || (mode === 'client' && ui.relayed);

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
  }

  // Lets the host recognize this browser when it reconnects to a room.
  function deviceId() {
    let id = storageGet('loot.deviceId');
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      storageSet('loot.deviceId', id);
    }
    return id;
  }

  // Typing a number on the keyboard picks that card for a remote player;
  // B switches the Bag of Holding and Enter confirms.
  document.addEventListener('keydown', (e) => {
    if (!keys || e.target.tagName === 'INPUT') return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const fn = keys[key];
    if (!fn) return;
    e.preventDefault();
    fn();
  });

  // ---------- Cards ----------

  function cardTitle(type) {
    const c = PL.CARDS[type];
    return `${PL.cardName(type)}: ${c.text}`;
  }

  function cardHtml(card, { extraClass = '', attrs = '', badge = '', tag = '' } = {}) {
    const c = PL.CARDS[card.type];
    const about = esc(cardTitle(card.type));
    const extras = `${tag ? `<div class="card-tag">${tag}</div>` : ''}${badge ? `<div class="badge">${badge}</div>` : ''}`;
    if (CARD_ART[card.type]) {
      return `<div class="card has-art t-${card.type} ${extraClass}" title="${about}" ${attrs}>
        <img class="art-img" src="${CARD_ART[card.type]}" alt="${about}">${extras}</div>`;
    }
    const icon = c.gems ? `<span class="gems g${c.gems}">${'💎'.repeat(c.gems)}</span>` : c.icon;
    const points = c.adventurer ? `<div class="pts">${c.value}<small> ×3 on a Potion</small></div>` : '';
    return `<div class="card t-${card.type} ${c.gems ? 't-gem' : ''} ${extraClass}" title="${about}" ${attrs}>
      <div class="icon">${icon}</div>
      <div class="title">${esc(PL.cardName(card.type))}</div>
      ${points}
      <div class="text">${esc(c.text)}</div>
      ${extras}
    </div>`;
  }

  // Face-down card, optionally with a number for a remote player's choice.
  function backHtml({ number = '', attrs = '', extraClass = '' } = {}) {
    const face = BACK_ART ? `<img class="art-img" src="${BACK_ART}" alt="Face-down card">` : '<div class="crest">💰</div>';
    return `<div class="card back ${BACK_ART ? 'has-art' : ''} ${extraClass}" ${attrs}>${face}
      ${number ? `<div class="badge">${number}</div>` : ''}</div>`;
  }

  const mini = (type, text, fresh = false, title = '') =>
    `<span class="mini t-${type} ${PL.CARDS[type].gems ? 't-gem' : ''} ${fresh ? 'fresh' : ''}" title="${esc(title || cardTitle(type))}">${text}</span>`;

  // The cards in front of a player this round, grouped so they're easy to count.
  function tableauHtml(cards, hoardCount, newIds = new Set()) {
    const out = [];
    const isNew = (list) => list.some((c) => newIds.has(c.id));
    const of = (type) => cards.filter((c) => c.type === type);
    // Potions, with the Adventurer standing on each.
    of('potion').forEach((p) => {
      const a = cards.find((c) => c.onPotion === p.id);
      if (a) {
        const spec = PL.CARDS[a.type];
        out.push(mini(a.type, `🧪${spec.icon} ${esc(spec.name)} on Potion = ${spec.value * 3}`, isNew([p, a]), `${spec.name} on a Potion: triple points`));
      } else {
        out.push(mini('potion', '🧪 Potion (empty)', isNew([p])));
      }
    });
    ['rogue', 'wizard', 'barbarian'].forEach((t) => {
      const list = of(t).filter((c) => !c.onPotion);
      if (list.length) out.push(mini(t, `${PL.CARDS[t].icon} ${PL.CARDS[t].name}${list.length > 1 ? ` ×${list.length}` : ''} = ${PL.CARDS[t].value * list.length}`, isNew(list)));
    });
    const scrolls = of('scroll');
    if (scrolls.length) out.push(mini('scroll', `📜 Scrolls ×${scrolls.length}${scrolls.length % 3 ? ` (${scrolls.length % 3}/3)` : ''}`, isNew(scrolls)));
    const boots = of('boots');
    if (boots.length) out.push(mini('boots', `👢 Boots ×${boots.length}${boots.length % 2 ? ' (1 unpaired)' : ''}`, isNew(boots)));
    const weapons = of('weapon');
    if (weapons.length) out.push(mini('weapon', `⚔️ Weapons ×${weapons.length} = ${PL.WEAPON_POINTS[Math.min(weapons.length, 5)]}`, isNew(weapons)));
    const gemCards = cards.filter((c) => PL.CARDS[c.type].gems);
    if (gemCards.length) {
      const n = gemCards.reduce((s, c) => s + PL.CARDS[c.type].gems, 0);
      out.push(mini('gem1', `💎 ${plural(n, 'gem')}`, isNew(gemCards)));
    }
    const bags = of('bag');
    if (bags.length) out.push(mini('bag', `🎒 Bag of Holding${bags.length > 1 ? ` ×${bags.length}` : ''}`, isNew(bags)));
    if (hoardCount) out.push(mini('hoard', `🐉 Hoards ×${hoardCount}`, false, 'Dragon Hoards are kept all game and scored at the end'));
    return out.join('');
  }

  // Ids of the cards that were just revealed, so they can glow.
  function freshIds() {
    const r = game.reveal;
    if (!r || r.round !== game.round) return new Set();
    return new Set([...r.taken.flat(), ...(r.last || [])].map((c) => c.id));
  }

  function showOverlay(html) {
    overlay.innerHTML = `<div class="panel">${html}</div>`;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    keys = null;
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  }

  // Redraw the current screen for whichever mode we're in.
  function rerender() {
    if (mode === 'local') update();
    else if (isHost()) hostTick();
    else renderOnline();
  }

  // A player's move. Local and host apply it here; a client sends it to the host.
  function act(action) {
    ui.message = '';
    ui.sel = null;
    if (mode === 'client') return net.send({ t: 'action', action });
    try {
      PL.applyAction(game, action.player, action);
    } catch (e) {
      ui.message = e.message;
    }
    if (isHost()) return hostTick();
    // Sharing one device: hide this person's cards before the next person picks.
    if (multiHuman()) ui.viewer = null;
    update();
  }

  // Computers choose straight away; the cards are only revealed once everyone has chosen.
  function botMove() {
    if (!game || game.phase !== 'pick') return;
    waiting().filter((i) => game.players[i].isBot).forEach((i) => {
      try {
        PL.pick(game, i, Bots.chooseCards(game, i));
      } catch (e) {
        console.error(e);
      }
    });
  }

  // ---------- Title screen ----------

  function endScreens() {
    if (screenChannel && mode === 'local' && game) screenChannel.postMessage({ t: 'screen-ended', seat: 'all' });
  }

  function renderTitle(note = '') {
    endScreens();
    leaveOnline();
    hideOverlay();
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo">${LOGO} ${TITLE}</h1>
        <p class="tagline">Pick a card, pass the rest! Grab the best loot from each hand before it moves on:
          match Boots, collect Spell Scrolls, hoard Magic Gems, and power up your Adventurers with Potions.
          Three rounds, and the richest adventurer wins.</p>
        ${note ? `<p class="error">${esc(note)}</p>` : ''}
        <div class="menu">
          <button class="primary big" id="m-local">🎲 Play on this device</button>
          <button class="secondary big" id="m-host">🏰 Host an online game</button>
          <button class="secondary big" id="m-join">🚪 Join an online game</button>
        </div>
        <button class="link" data-rules>How to play</button>
        <a class="home-link" href="https://brodiegames.netlify.app/">🌙 Back to Game Night</a>
      </div>`;
    document.getElementById('m-local').addEventListener('click', () => renderSetup());
    document.getElementById('m-host').addEventListener('click', () => renderHostStart());
    document.getElementById('m-join').addEventListener('click', () => renderJoin());
    app.querySelector('[data-rules]').addEventListener('click', showRules);
  }

  // ---------- Local setup ----------

  function loadSeats() {
    try {
      const saved = JSON.parse(storageGet('loot.seats'));
      if (Array.isArray(saved) && saved.length >= 2 && saved.length <= MAX_PLAYERS) return saved;
    } catch (e) { /* ignore */ }
    return [{ name: 'Player 1', isBot: false }, { name: 'Grimbold', isBot: true }, { name: 'Elowen', isBot: true }];
  }

  let seats = loadSeats();

  const SEAT_KINDS = { human: '🙂 Person', bot: '🤖 Computer', remote: '📺 Remote' };
  const seatKind = (s) => (s.isBot ? 'bot' : s.isRemote ? 'remote' : 'human');

  function renderSetup(error = '') {
    endScreens();
    hideOverlay();
    mode = 'local';
    game = null;
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">${LOGO} ${TITLE}</h1>
        <h2>Play on this device</h2>
        <div class="seats">
          ${seats.map((s, i) => `
            <div class="seat">
              <input data-name="${i}" value="${esc(s.name)}" maxlength="16" aria-label="Player ${i + 1} name">
              <button class="toggle ${seatKind(s)}" data-toggle="${i}" title="Click to change">${SEAT_KINDS[seatKind(s)]}</button>
              <button class="icon-btn" data-remove="${i}" ${seats.length <= 2 ? 'disabled' : ''} aria-label="Remove">✕</button>
            </div>`).join('')}
        </div>
        <div class="row">
          <button class="secondary" data-add="human" ${seats.length >= MAX_PLAYERS ? 'disabled' : ''}>+ Person</button>
          <button class="secondary" data-add="bot" ${seats.length >= MAX_PLAYERS ? 'disabled' : ''}>+ Computer</button>
        </div>
        <p class="small">2 to 5 adventurers. Click a player's type to switch it. <b>📺 Remote</b> players watch their own tab
          over a video call (like Google Meet) and tell you a number; you click it without seeing their cards.</p>
        <label class="check"><input type="checkbox" id="teaching" ${teaching ? 'checked' : ''}> Teaching mode (hints and explanations)</label>
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="start">Deal the loot</button>
        <button class="link" id="back">← Back</button>
      </div>`;

    app.querySelectorAll('[data-name]').forEach((el) => el.addEventListener('input', () => { seats[+el.dataset.name].name = el.value; }));
    app.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('click', () => {
      const s = seats[+el.dataset.toggle];
      const next = { human: 'bot', bot: 'remote', remote: 'human' }[seatKind(s)];
      s.isBot = next === 'bot';
      s.isRemote = next === 'remote';
      renderSetup();
    }));
    app.querySelectorAll('[data-remove]').forEach((el) => el.addEventListener('click', () => { seats.splice(+el.dataset.remove, 1); renderSetup(); }));
    app.querySelectorAll('[data-add]').forEach((el) => el.addEventListener('click', () => {
      const bot = el.dataset.add === 'bot';
      seats.push({ name: bot ? freeBotName(seats) : `Player ${seats.length + 1}`, isBot: bot });
      renderSetup();
    }));
    document.getElementById('teaching').addEventListener('change', (e) => { teaching = e.target.checked; });
    document.getElementById('start').addEventListener('click', startLocalGame);
    document.getElementById('back').addEventListener('click', () => renderTitle());
  }

  function freeBotName(list) {
    const used = new Set(list.map((s) => s.name));
    return BOT_NAMES.find((n) => !used.has(n)) || 'Bot';
  }

  function startLocalGame() {
    seats.forEach((s, i) => { s.name = s.name.trim() || (s.isBot ? 'Bot' : `Player ${i + 1}`); });
    if (!seats.some((s) => !s.isBot)) return renderSetup('At least one person needs to play.');
    if (seats.some((s) => s.isRemote) && !screenChannel) return renderSetup('This browser cannot open remote player screens. Try Chrome.');
    storageSet('loot.seats', JSON.stringify(seats));
    mode = 'local';
    game = PL.createGame({ players: seats, teaching });
    ui = { viewer: null, message: '', relay: seats.map((s) => !!s.isRemote), noticeSeq: game.seq };
    ui.introPending = relaySeats().length > 0;
    if (humans().length === 1) ui.viewer = humans()[0];
    update();
  }

  // ---------- Local game loop: decide what to show next ----------

  function update() {
    hideOverlay();
    botMove();
    queueNotices();
    showLocal();
    sendScreens();
  }

  function showLocal() {
    if (ui.introPending) return renderScreenIntro();
    if (ui.notices && ui.notices.length) return renderNotice();
    if (game.phase === 'gameOver') return renderGameOver();
    // People at the table pick first (passing the device), then remote players.
    const p = waiting().find((i) => !game.players[i].isBot && !isRelay(i));
    if (p === undefined) return renderTable(multiHuman());
    return needViewer(p, renderTable, `🎯 Round ${game.round}, turn ${game.turn}: choose a card to keep.`);
  }

  // Makes sure the right person is holding the device before showing their cards.
  function needViewer(player, show, note = '') {
    if (ui.viewer === player) return show();
    renderTable(true);
    showOverlay(`
      <div class="pass">
        <div class="pass-icon">🔒</div>
        <h2>Pass the device to</h2>
        <div class="pass-name">${nameOf(player)}</div>
        ${note ? `<p>${note}</p>` : ''}
        <p>Everyone else, look away!</p>
        <button class="primary big" id="ready">I'm ${nameOf(player)}: show my cards</button>
      </div>`);
    document.getElementById('ready').addEventListener('click', () => {
      ui.viewer = player;
      update();
    });
  }

  // ---------- Pop-ups: what was revealed, and round scores ----------

  // Round scores always pop up. When several people share one device, each
  // reveal pops up too, so everyone sees what was taken before the device moves on.
  function noticeWorthy(e, sharing) {
    return e.kind === 'round' || (sharing && (e.kind === 'reveal' || e.kind === 'last'));
  }

  function queueNotices() {
    if (mode !== 'local' || !game) return;
    if (ui.noticeSeq === undefined) ui.noticeSeq = game.seq;
    if (game.seq === ui.noticeSeq) return;
    const sharing = multiHuman();
    const fresh = game.log.filter((e) => e.seq > ui.noticeSeq && noticeWorthy(e, sharing));
    ui.noticeSeq = game.seq;
    if (fresh.length) (ui.notices = ui.notices || []).push(fresh);
  }

  function renderNotice() {
    renderTable(multiHuman());
    showNoticePanel(ui.notices[0], () => {
      ui.notices.shift();
      update();
    });
  }

  function revealNoticeHtml(ev) {
    const rows = game.players.map((p, i) => `
      <div class="played">
        <div class="mini-row">${ev.taken[i].map((c) => cardHtml(c, { extraClass: 'small-card' })).join('')}</div>
        <div class="by">${nameOf(i)}${ev.bagUsed[i] ? ' 🎒' : ''}</div>
      </div>`).join('');
    return `<div class="notice-item"><h2>🃏 Everyone reveals (turn ${ev.turn})</h2><div class="showdown">${rows}</div>
      ${ev.bagUsed.some(Boolean) ? '<p class="small">🎒 used a Bag of Holding to take 2 cards. The Bag went back into their hand and was passed on.</p>' : ''}</div>`;
  }

  function lastNoticeHtml(ev) {
    return `<div class="notice-item"><h3>The last cards are passed on</h3>
      <div class="mini-row">${ev.last.map((c, i) => `${mini(c.type, `${nameOf(i)}: ${label(c.type)}`)}`).join(' ')}</div></div>`;
  }

  function scoreCell(pts, detail) {
    return `<td><b>${pts}</b>${detail ? `<span class="small"> ${detail}</span>` : ''}</td>`;
  }

  function roundNoticeHtml(ev) {
    const order = game.players.map((p) => p.id).sort((a, b) => ev.totals[b] - ev.totals[a]);
    return `<div class="notice-item">
      <h2>🏆 Round ${ev.round} scores</h2>
      <div class="score-wrap"><table class="scores">
        <thead><tr><th>Adventurer</th><th>💎 Gems</th><th>👢 Boots</th><th>📜 Scrolls</th><th>⚔️ Weapons</th><th>🗡️ Adventurers</th><th>Round</th><th>Total</th></tr></thead>
        <tbody>${order.map((i) => {
          const s = ev.scores[i];
          return `<tr><td class="nowrap"><b>${nameOf(i)}</b></td>
            ${scoreCell(s.gemPts, `(${s.gems})`)}${scoreCell(s.bootPts, `(${s.boots})`)}${scoreCell(s.scrollPts, `(${s.scrolls})`)}
            ${scoreCell(s.weaponPts, `(${s.weapons})`)}${scoreCell(s.adventurerPts, '')}
            <td class="round-pts">${s.total}</td><td class="total-pts">${ev.totals[i]}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
      <div class="tableaus">${game.players.map((p, i) => `<div class="tab-row"><b>${nameOf(i)}:</b> ${tableauHtml(ev.table[i], ev.hoards[i]) || '<span class="small">nothing</span>'}</div>`).join('')}</div>
      <p class="small">Numbers in brackets are how many you had. Gems: most 6, second 3. Dragon Hoards are kept and scored at the end of the game.</p>
      ${ev.round < PL.ROUNDS ? `<p>Everything except the Dragon Hoards is discarded, and round ${ev.round + 1} is dealt.</p>` : ''}
    </div>`;
  }

  function showNoticePanel(events, done) {
    keys = null;
    showOverlay(`
      <div class="notice">
        ${events.map((ev) => (ev.kind === 'round' ? roundNoticeHtml(ev) : ev.kind === 'last' ? lastNoticeHtml(ev) : revealNoticeHtml(ev))).join('')}
        <button class="primary big" id="got-it">Got it</button>
      </div>`);
    const button = document.getElementById('got-it');
    button.addEventListener('click', done);
    button.focus();
  }

  // ---------- Remote player screens in other tabs (local mode) ----------

  function screenUrl(seat) {
    return `${location.pathname}?screen=${seat}`;
  }
  function openScreen(seat) {
    window.open(screenUrl(seat), `lootandscoot-screen-${seat}`);
    setTimeout(sendScreens, 1500);
  }

  function sendScreens() {
    if (!screenChannel || mode !== 'local' || !game) return;
    relaySeats().forEach((i) => {
      screenChannel.postMessage({ t: 'screen', seat: i, view: PL.viewFor(game, i) });
    });
  }

  function renderScreenIntro() {
    renderTable(true);
    const remotes = relaySeats();
    showOverlay(`
      <h2>📺 Set up the remote player screen${remotes.length > 1 ? 's' : ''}</h2>
      <ol class="steps">
        <li>Click the button below. The screen opens in a <b>new tab</b>.</li>
        <li>Come back to <b>this</b> tab. This is where you play.</li>
        <li>In Google Meet, choose <b>Present → A tab</b> and pick the tab called
          <b>“${TITLE} — ${remotes.map(nameOf).join('” / “')}'s screen”</b>.</li>
        <li><b>Don't look</b> at that tab or Meet's preview of it, because it shows their cards!</li>
      </ol>
      <div class="row">
        ${remotes.map((i) => `<button class="secondary big" data-open-screen="${i}">📺 Open ${nameOf(i)}'s screen</button>`).join('')}
      </div>
      <button class="primary big" id="intro-done">Everyone's ready, begin!</button>
      <p class="small">You can reopen a screen anytime from the top of the table.</p>`);
    overlay.querySelectorAll('[data-open-screen]').forEach((el) => el.addEventListener('click', () => openScreen(+el.dataset.openScreen)));
    document.getElementById('intro-done').addEventListener('click', () => {
      ui.introPending = false;
      update();
    });
  }

  // A screen tab shows one remote player's cards and follows the main tab.
  function startScreen(seat) {
    mode = 'screen';
    me = seat;
    game = null;
    ui = { viewer: seat, message: '' };
    document.body.classList.add('display-mode');
    renderScreenWaiting(`Waiting for the game… Keep the main ${TITLE} tab open.`);
    if (!screenChannel) return renderScreenWaiting('This browser cannot show remote player screens. Try Chrome.');
    screenChannel.postMessage({ t: 'hello' });
  }

  function renderScreenWaiting(text) {
    hideOverlay();
    app.innerHTML = `<div class="setup"><h1 class="logo small">${LOGO} ${TITLE}</h1><p>${esc(text)}</p></div>`;
  }

  if (screenChannel) {
    screenChannel.onmessage = (e) => {
      const msg = e.data || {};
      if (mode === 'local' && msg.t === 'hello') return sendScreens();
      if (mode !== 'screen' || (msg.seat !== me && msg.seat !== 'all')) return;
      if (msg.t === 'screen') {
        game = msg.view;
        document.title = `${TITLE} — ${game.players[me].name}'s screen`;
        renderOnline();
      } else if (msg.t === 'screen-ended') {
        game = null;
        renderScreenWaiting('The game has ended. Waiting for a new one…');
      }
    };
  }

  // ---------- Hosting online ----------

  function renderHostStart(error = '') {
    leaveOnline();
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">${LOGO} ${TITLE}</h1>
        <h2>Host an online game</h2>
        <p class="small">You'll get a room code to share. Keep this page open while you play: your device runs the game.</p>
        <input id="name" class="wide" maxlength="16" placeholder="Your name" value="${esc(storageGet('loot.name') || '')}">
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="create">Create room</button>
        <button class="link" id="back">← Back</button>
      </div>`;
    document.getElementById('back').addEventListener('click', () => renderTitle());
    document.getElementById('create').addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      if (!name) return renderHostStart('Enter your name first.');
      if (!Net.available()) return renderHostStart('Online play could not load. Check your internet connection and reload the page.');
      storageSet('loot.name', name);
      startHosting(name);
    });
  }

  function startHosting(name) {
    mode = 'host';
    me = 0;
    game = null;
    roomCode = '';
    lobby = [{ name, isHost: true }];
    ui = { viewer: 0, message: '' };
    app.innerHTML = '<div class="setup"><h2>Opening a room…</h2></div>';
    net = Net.host({
      onReady: (code) => {
        roomCode = code;
        window.onbeforeunload = () => 'Leaving will end the online game for everyone.';
        hostTick();
      },
      onData: hostReceive,
      onDisconnect: (conn) => {
        const seat = lobby.find((s) => s.conn === conn);
        if (seat) { seat.conn = null; hostTick(); }
      },
      onError: (message) => {
        if (!roomCode) renderHostStart(message);
        else console.warn(message); // players already connected keep playing
      },
    });
  }

  function refuse(conn, message) {
    conn.send({ t: 'refused', message });
    setTimeout(() => conn.close(), 500);
  }

  // Give a seat to a new connection, shutting the old one if it's still hanging on.
  function takeSeat(seat, conn, clientId) {
    const old = seat.conn;
    seat.conn = conn;
    if (clientId) seat.clientId = clientId;
    if (old && old !== conn) {
      try { old.close(); } catch (e) { /* already gone */ }
    }
  }

  function hostReceive(conn, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'join') {
      const name = String(msg.name || '').trim().slice(0, 16) || 'Adventurer';
      const clientId = String(msg.clientId || '');
      const same = lobby.find((s) => s.name.toLowerCase() === name.toLowerCase());
      // A phone that drops out (screen lock, app switch, Wi-Fi blip) often
      // leaves its old connection looking open on the host for a long time,
      // so "still connected" can't be what blocks someone from coming back.
      const guestSeat = same && !same.isHost && !(same.isBot && !same.replaced);
      if (!game) {
        const sameDevice = guestSeat && clientId && same.clientId === clientId;
        const droppedOut = guestSeat && !(same.conn && same.conn.open);
        if (sameDevice || droppedOut) takeSeat(same, conn, clientId);
        else if (same) return refuse(conn, 'Someone in this room already has that name. Try another.');
        else if (lobby.length >= MAX_PLAYERS) return refuse(conn, `This room is full (${MAX_PLAYERS} players).`);
        else lobby.push({ name, conn, clientId });
      } else {
        // Mid-game, anyone who was playing can come back using the same name.
        if (!guestSeat) {
          return refuse(conn, 'This game has already started. Players who dropped out can rejoin with the same name.');
        }
        takeSeat(same, conn, clientId);
        if (same.replaced) {
          same.replaced = false;
          game.players[lobby.indexOf(same)].isBot = false;
        }
      }
      return hostTick();
    }

    if (msg.t === 'action' && game) {
      const seat = lobby.findIndex((s) => s.conn === conn);
      // Screen-only players' moves are entered by the host, not their device.
      if (seat < 0 || game.players[seat].isBot || lobby[seat].relay) return;
      try {
        PL.applyAction(game, seat, { ...msg.action, player: seat });
      } catch (e) {
        conn.send({ t: 'error', message: e.message });
      }
      hostTick();
    }
  }

  function publicLobby() {
    return lobby.map((s) => ({
      name: s.name,
      isHost: !!s.isHost,
      isBot: !!s.isBot,
      relay: !!s.relay,
      connected: !!s.isHost || !!s.isBot || !!s.replaced || !!(s.conn && s.conn.open),
    }));
  }

  function broadcast() {
    const pub = publicLobby();
    lobby.forEach((s, i) => {
      if (!s.conn || !s.conn.open) return;
      s.conn.send({ t: 'sync', code: roomCode, you: i, lobby: pub, teaching, relayed: !!s.relay, view: game ? PL.viewFor(game, i) : null });
    });
  }

  // After anything changes on the host: let computers choose, send everyone their view, redraw.
  function hostTick() {
    botMove();
    broadcast();
    renderOnline();
  }

  function startOnlineGame() {
    // Drop anyone who left the lobby before starting.
    lobby = lobby.filter((s) => s.isHost || s.isBot || (s.conn && s.conn.open));
    if (lobby.length < 2) return hostTick();
    game = PL.createGame({ players: lobby.map((s) => ({ name: s.name, isBot: !!s.isBot })), teaching });
    ui = { viewer: 0, message: '' };
    hostTick();
  }

  // ---------- Joining online ----------

  function renderJoin(error = '', code) {
    leaveOnline();
    const params = new URLSearchParams(location.search);
    const prefill = code || params.get('join') || '';
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">${LOGO} ${TITLE}</h1>
        <h2>Join an online game</h2>
        <input id="name" class="wide" maxlength="16" placeholder="Your name" value="${esc(storageGet('loot.name') || '')}">
        <input id="code" class="wide code-input" maxlength="4" placeholder="Room code" value="${esc(prefill.toUpperCase())}" autocapitalize="characters">
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="join">Join</button>
        <button class="link" id="back">← Back</button>
      </div>`;
    document.getElementById('back').addEventListener('click', () => renderTitle());
    document.getElementById('join').addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      const roomInput = document.getElementById('code').value.trim().toUpperCase();
      if (!name) return renderJoin('Enter your name first.', roomInput);
      if (!/^[A-Z]{4}$/.test(roomInput)) return renderJoin('Room codes are 4 letters.', roomInput);
      if (!Net.available()) return renderJoin('Online play could not load. Check your internet connection and reload the page.', roomInput);
      storageSet('loot.name', name);
      connectToRoom(name, roomInput);
    });
  }

  function connectToRoom(name, code) {
    leaveOnline();
    mode = 'client';
    lastJoin = { name, code };
    roomCode = code;
    if (!ui || ui.room !== code) ui = { viewer: null, message: '', room: code };
    app.innerHTML = `<div class="setup"><h2>Joining room ${esc(code)}…</h2></div>`;
    const conn = Net.join(code, {
      onOpen: () => conn.send({ t: 'join', name, clientId: deviceId() }),
      onData: clientReceive,
      onClose: () => { if (net === conn) renderLost(); },
      onError: (message) => {
        if (net !== conn) return;
        if (!game) renderJoin(message, code);
        else renderLost(message);
      },
    });
    net = conn;
  }

  function clientReceive(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'sync') {
      roomCode = msg.code;
      me = msg.you;
      lobby = msg.lobby;
      teaching = msg.teaching;
      game = msg.view;
      ui.viewer = me;
      ui.relayed = !!msg.relayed;
      document.body.classList.toggle('display-mode', ui.relayed);
      return renderOnline();
    }
    if (msg.t === 'error') {
      ui.message = msg.message;
      return renderOnline();
    }
    if (msg.t === 'refused') return renderJoin(msg.message, roomCode);
    if (msg.t === 'kicked') return renderTitle('The host removed you from the room.');
    if (msg.t === 'ended') return renderTitle('The host ended the game.');
  }

  function renderLost(message = '') {
    showOverlay(`
      <h2>📡 Lost connection to the host</h2>
      <p>${esc(message || 'The connection dropped. You can try to rejoin; your seat is saved.')}</p>
      <div class="row">
        <button class="primary big" id="rejoin">Rejoin</button>
        <button class="secondary big" id="menu">Main menu</button>
      </div>`);
    document.getElementById('rejoin').addEventListener('click', () => connectToRoom(lastJoin.name, lastJoin.code));
    document.getElementById('menu').addEventListener('click', () => renderTitle());
  }

  // Close any online connection. The host tells everyone the game is over first.
  function leaveOnline() {
    window.onbeforeunload = null;
    document.body.classList.remove('display-mode');
    if (net) {
      const old = net;
      net = null;
      if (mode === 'host') {
        lobby.forEach((s) => { if (s.conn && s.conn.open) s.conn.send({ t: 'ended' }); });
        setTimeout(() => old.close(), 300);
      } else {
        old.close();
      }
    }
    mode = 'local';
    game = null;
    lobby = [];
    me = null;
  }

  // ---------- Online (and remote screen) views ----------

  function renderOnline() {
    hideOverlay();
    if (!game) return renderLobby();
    ui.viewer = me;
    if (game.phase === 'gameOver') {
      ui.seenSeq = game.seq;
      return renderGameOver();
    }
    renderTable();
    if (!isDisplay()) showNoticesOnline();
  }

  // Online, each device looks at the round scores at its own pace.
  // The game doesn't wait, so nobody holds up the other players.
  function showNoticesOnline() {
    if (ui.seenSeq === undefined || ui.seenSeq > game.seq) ui.seenSeq = game.seq; // just arrived, or a new game
    const fresh = game.log.filter((e) => e.seq > ui.seenSeq && noticeWorthy(e, false));
    if (!fresh.length) {
      ui.seenSeq = game.seq;
      return;
    }
    showNoticePanel(fresh, () => {
      ui.seenSeq = Math.max(...fresh.map((e) => e.seq));
      renderOnline();
    });
  }

  function renderLobby() {
    const host = isHost();
    const list = host ? publicLobby() : lobby;
    const link = `${location.origin}${location.pathname}?join=${roomCode}`;
    const icon = (s) => (s.isHost ? '👑' : s.isBot ? '🤖' : !s.connected ? '📴' : s.relay ? '📺' : '🟢');
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">${LOGO} ${TITLE}</h1>
        <div class="room-code">Room code <b>${esc(roomCode)}</b></div>
        <p class="small">Others open the game, choose <b>Join an online game</b> and enter this code, or use this link:</p>
        <div class="seat">
          <input class="link-box" readonly value="${esc(link)}" aria-label="Invite link">
          <button class="secondary" id="copy">Copy</button>
        </div>
        <h3>Adventurers (${list.length}/${MAX_PLAYERS})</h3>
        <div class="seats">
          ${list.map((s, i) => `
            <div class="seat lobby-seat">
              <span>${icon(s)} ${esc(s.name)}${i === me ? ' <i>(you)</i>' : ''}${!host && s.relay ? ' <i>(screen only)</i>' : ''}</span>
              ${host && i > 0 ? `
                <span>
                  ${s.isBot ? '' : `<button class="tiny inline" data-relay="${i}" title="Switch how this player plays">${s.relay ? '📺 Screen only' : '🙂 Own device'}</button>`}
                  <button class="icon-btn" data-remove="${i}" aria-label="Remove">✕</button>
                </span>` : ''}
            </div>`).join('')}
        </div>
        ${host ? `
          <p class="small"><b>📺 Screen only</b>: that device just shows the player's cards with numbers
            (for example, shared on a video call). They say a number and you click it here, without seeing their cards.</p>
          <div class="row"><button class="secondary" id="add-bot" ${list.length >= MAX_PLAYERS ? 'disabled' : ''}>+ Computer</button></div>
          <label class="check"><input type="checkbox" id="teaching" ${teaching ? 'checked' : ''}> Teaching mode (hints and explanations)</label>
          <button class="primary big" id="start" ${list.length < 2 ? 'disabled' : ''}>Deal the loot</button>
          ${list.length < 2 ? '<p class="small">Waiting for at least one more adventurer…</p>' : ''}`
        : `<p>Waiting for the host to begin…</p>`}
        ${ui.message ? `<p class="error">${esc(ui.message)}</p>` : ''}
        <button class="link" id="leave">Leave room</button>
      </div>`;

    document.getElementById('copy').addEventListener('click', (e) => {
      const selectIt = () => app.querySelector('.link-box').select();
      if (!navigator.clipboard) return selectIt();
      navigator.clipboard.writeText(link).then(() => { e.target.textContent = 'Copied!'; }, selectIt);
    });
    document.getElementById('leave').addEventListener('click', () => renderTitle());
    if (!host) return;
    app.querySelectorAll('[data-remove]').forEach((el) => el.addEventListener('click', () => {
      const seat = lobby[+el.dataset.remove];
      if (seat.conn && seat.conn.open) {
        seat.conn.send({ t: 'kicked' });
        const c = seat.conn;
        setTimeout(() => c.close(), 300);
      }
      lobby.splice(+el.dataset.remove, 1);
      hostTick();
    }));
    app.querySelectorAll('[data-relay]').forEach((el) => el.addEventListener('click', () => {
      const seat = lobby[+el.dataset.relay];
      seat.relay = !seat.relay;
      hostTick();
    }));
    document.getElementById('add-bot').addEventListener('click', () => {
      lobby.push({ name: freeBotName(lobby), isBot: true });
      hostTick();
    });
    document.getElementById('teaching').addEventListener('change', (e) => { teaching = e.target.checked; broadcast(); });
    document.getElementById('start').addEventListener('click', startOnlineGame);
  }

  // ---------- The table ----------

  function guideHtml() {
    const rows = [
      ['rogue', 'Rogue · Wizard · Barbarian', 'Adventurers: 3 · 2 · 1 points. Triple on a Potion (9 · 6 · 3).', '10 · 5 · 5'],
      ['potion', 'Potion', 'Your next Adventurer goes on it (one each). Empty Potions score nothing.', '6'],
      ['scroll', 'Spell Scroll', 'Each set of 3 scores 10. One or two alone score nothing.', '14'],
      ['boots', 'Adventurer Boots', 'Each pair scores 5. A single Boot scores nothing.', '14'],
      ['weapon', 'Weapon', '1 → 1, 2 → 3, 3 → 6, 4 → 10, 5 or more → 15.', '14'],
      ['gem2', 'Magic Gems (1, 2 or 3)', 'Most gems in the round: 6. Second most: 3. Ties split the points.', '6 · 12 · 8'],
      ['hoard', 'Dragon Hoard', 'Kept all game. At the end, most: +6, fewest: −6 (no penalty with 2 players).', '10'],
      ['bag', 'Bag of Holding', 'On a later turn, take 2 cards. Then put the Bag back in your hand to pass on.', '4'],
    ];
    return `
      <details class="guide" ${storageGet('loot.guideClosed') ? '' : 'open'}>
        <summary>📜 Card reference</summary>
        <table>
          <thead><tr><th>Card</th><th>Scoring</th><th>In the deck</th></tr></thead>
          <tbody>${rows.map(([t, name, text, n]) => `<tr><td class="nowrap">${PL.CARDS[t].icon} ${esc(name)}</td><td>${esc(text)}</td><td>${n}</td></tr>`).join('')}</tbody>
        </table>
      </details>`;
  }

  function eventHtml(ev, viewer) {
    if (!ev) return '';
    const secret = viewer !== null && ev.private[viewer];
    return `<div class="event-text">${esc(ev.text)}</div>
      ${secret ? `<div class="event-secret">🤫 Only you: ${esc(secret)}</div>` : ''}`;
  }

  function statusText(viewer) {
    if (game.phase !== 'pick') return '';
    const w = waiting().filter((i) => i !== viewer);
    if (!w.length) return '';
    const names = w.map((i) => `${isRelay(i) ? '📺 ' : ''}${nameOf(i)}`).join(', ');
    return `Waiting for ${names} to choose…`;
  }

  function renderTable(hideHand = false) {
    keys = null;
    const display = isDisplay();
    const viewer = hideHand ? null : ui.viewer;
    const online = mode === 'host' || mode === 'client';
    const seatInfo = online ? (isHost() ? publicLobby() : lobby) : null;
    const controls = pickControls(viewer, display);
    const live = PL.scoreRound(game);
    const fresh = freshIds();

    const chip = (p, i) => {
      const away = seatInfo && seatInfo[i] && !seatInfo[i].connected;
      // The host can hand any guest's seat to a computer at any time (a drop-out
      // doesn't always show), and give it back.
      const guest = isHost() && lobby[i] && !lobby[i].isHost && !lobby[i].isBot && !isRelay(i) && game.phase !== 'gameOver';
      let replaceBtn = '';
      if (guest && lobby[i].replaced) {
        replaceBtn = `<button class="tiny" data-unreplace="${i}" title="${nameOf(i)} plays again">↩ Back to ${nameOf(i)}</button>`;
      } else if (guest) {
        replaceBtn = `<button class="tiny" data-replace="${i}">🤖 Let a computer play</button>`;
      }
      const chosen = game.phase === 'pick' && game.picks[i];
      const pickTag = game.phase !== 'pick' ? ''
        : chosen ? `<span class="tag done-tag">✔ chosen${chosen.length === 2 ? ' 2' : ''}</span>` : '<span class="tag">choosing…</span>';
      const loot = tableauHtml(game.table[i], game.hoards[i].length, fresh);
      return `
        <div class="pchip ${chosen ? 'picked' : ''} ${away ? 'away' : ''} ${i === viewer ? 'me' : ''}">
          <div class="pname"><span class="seatno" title="Seat number">${seatNumber(i)}</span>
            ${p.isBot ? '🤖 ' : ''}${isRelay(i) ? '📺 ' : ''}${nameOf(i)}${mode !== 'local' && i === me ? ' (you)' : ''}${away ? ' 📴' : ''}</div>
          <div class="wealth">
            <span class="score" title="Points from finished rounds">⭐ ${game.totals[i]}</span>
            <span class="live" title="What the cards in front of them would score if the round ended now">+${live[i].total} this round</span>
          </div>
          <div class="tags">${pickTag}<span class="tag" title="Cards in hand">🂠 ${game.hands[i].length}</span></div>
          <div class="playarea">${loot || '<span class="small">No loot yet</span>'}</div>
          ${replaceBtn}
        </div>`;
    };

    const screenButtons = mode === 'local'
      ? relaySeats().map((i) => `<button class="link" data-open-screen="${i}">📺 ${nameOf(i)}'s screen</button>`).join('')
      : '';
    const log = game.log.slice().reverse();
    const status = statusText(viewer);
    const where = game.phase === 'gameOver' ? 'Game over' : `Round ${game.round} of ${PL.ROUNDS} · Turn ${game.turn}`;

    app.innerHTML = `
      <div class="table">
        <header class="topbar">
          <div><b>${LOGO} ${TITLE}</b> · ${where}${roomCode && online ? ` · Room ${esc(roomCode)}` : ''}</div>
          <div class="top-actions">
            ${screenButtons}
            <button class="link" data-rules>Rules</button>
            ${mode === 'local' || isHost() ? `<button class="link" id="teach-toggle">${game.teaching ? 'Teaching: on' : 'Teaching: off'}</button>` : ''}
            ${mode !== 'screen' ? `<button class="link" id="quit">${online ? 'Leave' : 'Quit'}</button>` : ''}
          </div>
        </header>
        <div class="players">${game.players.map(chip).join('')}</div>
        <p class="pass-dir small">Hands pass to the left: ${game.players.map((p, i) => nameOf(i)).join(' → ')} → ${nameOf(0)}</p>
        ${status ? `<div class="status">${status}</div>` : ''}
        <div class="event">${eventHtml(game.lastEvent, viewer)}</div>
        ${ui.message ? `<div class="message">${esc(ui.message)}</div>` : ''}
        ${controls.html}
        ${controls.showsHand ? '' : handHtml(viewer, display)}
        ${log.length > 1 ? `
          <details class="log" ${storageGet('loot.logOpen') ? 'open' : ''}>
            <summary>📖 What happened (${log.length})</summary>
            <ol reversed>${log.map((ev) => `<li>${eventHtml(ev, viewer)}</li>`).join('')}</ol>
          </details>` : ''}
        ${guideHtml()}
      </div>`;

    app.querySelector('[data-rules]').addEventListener('click', showRules);
    app.querySelector('.guide').addEventListener('toggle', (e) => storageSet('loot.guideClosed', e.target.open ? '' : '1'));
    // The "What happened" list stays open (or closed) the way you left it.
    const logBox = app.querySelector('.log');
    if (logBox) logBox.addEventListener('toggle', (e) => storageSet('loot.logOpen', e.target.open ? '1' : ''));
    app.querySelectorAll('[data-open-screen]').forEach((el) => el.addEventListener('click', () => openScreen(+el.dataset.openScreen)));
    const toggle = document.getElementById('teach-toggle');
    if (toggle) toggle.addEventListener('click', () => {
      game.teaching = !game.teaching;
      teaching = game.teaching;
      rerender();
    });
    const quit = document.getElementById('quit');
    if (quit) quit.addEventListener('click', () => {
      const question = isHost() ? 'Leave? This ends the game for everyone.' : online ? 'Leave this game?' : 'Quit this game?';
      if (confirm(question)) renderTitle();
    });
    app.querySelectorAll('[data-replace]').forEach((el) => el.addEventListener('click', () => {
      const i = +el.dataset.replace;
      if (lobby[i].conn && lobby[i].conn.open && !confirm(`Let a computer play for ${game.players[i].name}? They can rejoin to take their seat back.`)) return;
      lobby[i].replaced = true;
      game.players[i].isBot = true;
      hostTick();
    }));
    app.querySelectorAll('[data-unreplace]').forEach((el) => el.addEventListener('click', () => {
      const i = +el.dataset.unreplace;
      lobby[i].replaced = false;
      game.players[i].isBot = false;
      hostTick();
    }));

    controls.bind();
  }

  // The viewer's own hand, when they aren't choosing from it right now.
  function handHtml(viewer, display) {
    if (game.phase === 'gameOver') return '';
    if (viewer === null) return '<div class="hand-hidden">Cards are hidden 🔒</div>';
    const hand = game.hands[viewer];
    if (!hand.length) return '';
    const chosen = game.picks[viewer] || [];
    return `
      <div class="hand-label">${mode !== 'local' ? 'Your hand' : `${nameOf(viewer)}'s hand`} (secret)</div>
      <div class="hand">${hand.map((card, k) => cardHtml(card, {
        badge: display ? slotNumber(k) : '',
        extraClass: chosen.includes(card.id) ? 'selected' : 'dim',
        tag: chosen.includes(card.id) ? 'Chosen' : '',
      })).join('')}</div>`;
  }

  // ---------- Choosing cards ----------

  // Returns { html, bind, showsHand }. `seeing` means the player can see their
  // own cards on this screen; `blind` means this device enters a remote
  // player's choice without seeing their cards.
  function pickControls(viewer, display) {
    const empty = { html: '', bind: () => {}, showsHand: false };
    if (game.phase !== 'pick') return empty;
    const w = waiting();
    const seeing = viewer !== null && w.includes(viewer);
    const relay = !seeing && !display ? w.find((i) => isRelay(i) && i !== viewer) : undefined;
    if (!seeing && relay === undefined) {
      if (viewer === null || !game.picks[viewer]) return empty;
      const chosen = game.picks[viewer].map((id) => game.hands[viewer].find((c) => c.id === id)).filter(Boolean);
      return {
        html: `<div class="box"><h3>✔ ${display ? 'You chose' : 'You kept'} ${chosen.map((c) => label(c.type)).join(' and ')}</h3>
          <p class="small">Everyone reveals once the last adventurer has chosen.</p></div>`,
        bind: () => {},
        showsHand: false,
      };
    }
    const i = seeing ? viewer : relay;
    const blind = !seeing;
    const hand = game.hands[i];
    const bagOk = canBag(i);
    if (!ui.sel || ui.sel.player !== i) ui.sel = { player: i, ids: [], bag: false };
    const sel = ui.sel;
    sel.ids = sel.ids.filter((id) => hand.some((c) => c.id === id));
    if (!bagOk) sel.bag = false;
    const need = sel.bag ? 2 : 1;

    let heading;
    if (seeing && display) heading = '🎯 Choose a card to keep: say its <b>number</b>.';
    else if (seeing) heading = '🎯 Choose a card to keep. The rest of your hand passes to the left.';
    else heading = `📺 ${nameOf(i)} is choosing: click the number they say`;
    let bagHtml = '';
    if (bagOk && display) {
      bagHtml = '<p class="say-more">🎒 You have a Bag of Holding: say <b>“Bag of Holding”</b> and <b>two numbers</b> to take 2 cards.</p>';
    } else if (bagOk) {
      bagHtml = `<button class="bag-btn ${sel.bag ? 'on' : ''}" id="bag">🎒 ${sel.bag ? 'Using' : 'Use'} Bag of Holding: take 2 cards${blind ? ' <span class="small">(B key)</span>' : ''}</button>
        ${sel.bag ? '<p class="small">The Bag goes back into your hand and is passed on with it.</p>' : ''}`;
    }
    const cards = hand.map((card, k) => {
      const picked = sel.ids.includes(card.id);
      const attrs = `data-pick="${k}" role="button" tabindex="0"`;
      const order = picked && need === 2 ? (sel.ids.indexOf(card.id) === 0 ? '1st' : '2nd') : picked ? 'Keep' : '';
      if (blind) return backHtml({ number: slotNumber(k), extraClass: `playable${picked ? ' selected' : ''}`, attrs });
      return cardHtml(card, {
        extraClass: display ? '' : `playable${picked ? ' selected' : ''}`,
        attrs: display ? '' : attrs,
        badge: display ? slotNumber(k) : '',
        tag: display ? '' : order,
      });
    }).join('');
    const ready = sel.ids.length === need;
    const confirmBtn = display ? '' : `<button class="primary big" id="pick-done" ${ready ? '' : 'disabled'}>${need === 2 ? `Keep these 2 cards (${sel.ids.length}/2)` : 'Keep this card'}</button>`;
    const html = `
      <div class="box">
        <h3>${heading}</h3>
        ${bagHtml}
        <div class="hand">${cards}</div>
        ${confirmBtn}
        ${seeing && !display ? pickHint(i) : ''}
        ${blind && hand.length ? `<p class="small">You can also type the number${hand.length >= 10 ? ' (0 for 10)' : ''}, then press Enter.</p>` : ''}
      </div>`;

    const toggle = (k) => {
      const id = hand[k].id;
      let ids = sel.ids.slice();
      if (ids.includes(id)) ids = ids.filter((x) => x !== id);
      else if (ids.length < need) ids.push(id);
      else if (need === 1) ids = [id];
      else ids = [ids[1], id];
      sel.ids = ids;
      rerender();
    };
    const toggleBag = () => {
      sel.bag = !sel.bag;
      if (!sel.bag) sel.ids = sel.ids.slice(0, 1);
      rerender();
    };
    const finish = () => { if (sel.ids.length === need) act({ type: 'pick', player: i, cardIds: sel.ids }); };
    const bind = () => {
      if (display) return;
      app.querySelectorAll('[data-pick]').forEach((el) => {
        el.addEventListener('click', () => toggle(+el.dataset.pick));
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(+el.dataset.pick); } });
      });
      const bag = document.getElementById('bag');
      if (bag) bag.addEventListener('click', toggleBag);
      document.getElementById('pick-done').addEventListener('click', finish);
      if (blind) {
        keys = Object.fromEntries(hand.map((card, k) => [slotKey(k), () => toggle(k)]));
        keys.Enter = finish;
        if (bagOk) keys.b = toggleBag;
      }
    };
    return { html, bind, showsHand: seeing || !display };
  }

  // Teaching hint: what a computer would keep, and why.
  function pickHint(player) {
    if (!game.teaching) return '';
    const a = Bots.advice(game, player);
    let text = `💡 Hint: a computer adventurer would keep <b>${label(a.card.type)}</b>, because ${esc(a.why)}.`;
    if (a.second) text += ` With the Bag of Holding it would also take <b>${label(a.second.card.type)}</b>, because ${esc(a.second.why)}.`;
    const left = game.hands[player].length - 1;
    text += left > 0 ? ` <span class="small">(${plural(left, 'more card')} to choose this round after this one.)</span>` : '';
    return `<p class="hint">${text}</p>`;
  }

  // ---------- End of the game ----------

  function renderGameOver() {
    if (mode === 'local' && multiHuman()) ui.viewer = null;
    renderTable(true);
    const order = game.players.map((p) => p.id).sort((a, b) => game.totals[b] - game.totals[a] || game.final.hoards[b] - game.final.hoards[a]);
    const won = game.winners;
    let buttons = '';
    if (mode === 'local') {
      buttons = '<button class="primary big" id="again">Play again</button><button class="secondary big" id="new">New setup</button>';
    } else if (isHost()) {
      buttons = '<button class="primary big" id="again">Play again</button><button class="secondary big" id="lobby">Back to the room</button>';
    } else if (mode === 'client') {
      buttons = '<p>Waiting for the host…</p><button class="secondary big" id="new">Leave</button>';
    }
    const tieNote = won.length === 1 && order.filter((i) => game.totals[i] === game.totals[won[0]]).length > 1
      ? '<p class="small">Tied on points, so the most Dragon Hoards wins.</p>' : '';
    showOverlay(`
      <h2 class="crown big-crown">👑 ${won.map(nameOf).join(' and ')} ${won.length > 1 ? 'share the win' : 'wins'}!</h2>
      ${tieNote}
      <div class="score-wrap"><table class="scores">
        <thead><tr><th>Adventurer</th>${game.roundScores.map((r, k) => `<th>Round ${k + 1}</th>`).join('')}<th>🐉 Hoards</th><th>Total</th></tr></thead>
        <tbody>${order.map((i, place) => `
          <tr class="${won.includes(i) ? 'winner' : ''}">
            <td class="nowrap"><b>${won.includes(i) ? '👑' : `#${place + 1}`} ${nameOf(i)}</b></td>
            ${game.roundScores.map((r) => `<td>${r[i].total}</td>`).join('')}
            ${scoreCell(`${game.final.hoardPts[i] > 0 ? '+' : ''}${game.final.hoardPts[i]}`, `(${game.final.hoards[i]})`)}
            <td class="total-pts">${game.totals[i]}</td>
          </tr>`).join('')}</tbody>
      </table></div>
      <p class="small">Dragon Hoards: most +6, fewest −6${game.players.length === 2 ? ' (no penalty with 2 players)' : ''}. Ties split the points.</p>
      <div class="row">${buttons}</div>`);
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('again', mode === 'local' ? startLocalGame : startOnlineGame);
    on('new', () => (mode === 'local' ? renderSetup() : renderTitle()));
    on('lobby', () => { game = null; hostTick(); });
  }

  // ---------- Rules (its own layer, so the game keeps running underneath) ----------

  function showRules() {
    rulesLayer.innerHTML = `
      <div class="panel">
        <h2>How to play ${TITLE}</h2>
        <div class="rules">
          <p><b>Goal:</b> have the most points after 3 rounds.</p>
          <p><b>Setup:</b> the 108 cards are shuffled and everyone is dealt a secret hand: 10 cards with 2 players,
            9 with 3, 8 with 4 and 7 with 5.</p>
          <p><b>Each turn:</b> everyone secretly chooses 1 card from their hand to keep. When everyone has chosen, the cards
            are revealed and placed face up in front of their owners. Then everyone passes the rest of their hand to the
            player on their <b>left</b>, and chooses again from the new, smaller hand.</p>
          <p><b>End of a round:</b> when only 1 card is left in each hand, it is passed on and simply placed. Then the round
            is scored, and everything except Dragon Hoards is discarded. A new hand is dealt for the next round.</p>
          <h3>Special cards</h3>
          <ul>
            <li><b>🧪 Potion:</b> if you take an Adventurer while you have an empty Potion in front of you, the Adventurer goes on
              top of it and scores <b>triple</b>. Only 1 Adventurer per Potion. A Potion with no Adventurer scores nothing.</li>
            <li><b>🎒 Bag of Holding:</b> once you have one in front of you, on a <b>later</b> turn you may take 2 cards instead
              of 1. Afterwards the Bag goes back into your hand and is passed on, so someone else can take it. Only 1 Bag per turn.
              It scores nothing itself.</li>
          </ul>
          <h3>Scoring each round</h3>
          <ul>
            <li><b>💎 Magic Gems:</b> add up the gems on your cards (1, 2 or 3 per card). The most gems scores 6 and the second
              most scores 3. If players tie for the most, they split the 6 (ignoring any remainder) and nobody gets second.
              If players tie for second, they split the 3. You need at least 1 gem to score.</li>
            <li><b>👢 Adventurer Boots:</b> each pair scores 5. A single Boot scores nothing.</li>
            <li><b>📜 Spell Scrolls:</b> each set of 3 scores 10. One or two alone score nothing.</li>
            <li><b>⚔️ Weapons:</b> 1 → 1 point, 2 → 3, 3 → 6, 4 → 10, 5 or more → 15.</li>
            <li><b>Adventurers:</b> 🗡️ Rogue 3 (9 on a Potion), 🧙 Wizard 2 (6 on a Potion), 🪓 Barbarian 1 (3 on a Potion).</li>
          </ul>
          <h3>End of the game</h3>
          <p><b>🐉 Dragon Hoards</b> are kept through all 3 rounds. At the end, the most Dragon Hoards scores 6 (ties split it) and
            the fewest, including none, loses 6 (ties split the loss). If everyone has the same number, nobody scores for them.
            With 2 players, nobody loses points for them.</p>
          <p>The most points wins. If there's a tie, the tied player with the most Dragon Hoards wins.</p>
          <p><b>📺 Remote players</b> see their cards numbered 1, 2… and say the number of the card they want
            (or “Bag of Holding” and two numbers).</p>
        </div>
        <button class="primary" id="close-rules">Close</button>
      </div>`;
    rulesLayer.classList.remove('hidden');
    document.getElementById('close-rules').addEventListener('click', () => {
      rulesLayer.classList.add('hidden');
      rulesLayer.innerHTML = '';
    });
  }

  // Start: a remote screen tab, an invite link, or the title screen.
  const params = new URLSearchParams(location.search);
  if (params.has('screen')) startScreen(+params.get('screen'));
  else if (params.get('join')) renderJoin();
  else renderTitle();
})();
