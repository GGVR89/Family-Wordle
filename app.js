// Leave both values blank for local-only play. The anon key is public; never put a service-role key here.
const SUPABASE_URL = 'https://czgozyhjabsgdrntoibs.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_0FJYhP47FIDsvrsDt5Zstg_qlCUYjkM';
// Convenience gate only, not a secret or database access control. See README.
const FAMILY_PIN = '';

const $ = id => document.getElementById(id);
const STORAGE = 'family-wordle-v1';
const BADGES = [
  ['first', 'First Solve', 'Solve your first puzzle'],
  ['one', 'Hole in One', 'Solve in one guess'],
  ['two', 'Two-Guess Wizard', 'Solve in two guesses'],
  ['clutch', 'Clutch Save', 'Solve on the sixth guess'],
  ['speed', 'Speed Demon', 'Solve in under 30 seconds'],
  ['hard', 'Hardcore Victor', 'Solve in hard mode'],
  ['spark', '3-Day Spark', 'Solve three days in a row'],
  ['flame', '7-Day Flame', 'Solve seven days in a row'],
  ['unstoppable', '30-Day Unstoppable', 'Solve 30 days in a row'],
  ['champion', 'Family Champion', 'Lead today with at least two family players'],
  ['early', 'Early Bird', 'Solve before 8 AM local time'],
  ['night', 'Night Owl', 'Solve at or after 10 PM local time']
];
const defaults = { settings: { contrast: false, hard: false, light: false, timer: true }, player: null, games: {}, badges: {}, dismissed: false, pending: [] };
let saved;
try {
  const raw = JSON.parse(localStorage.getItem(STORAGE) || '{}');
  saved = { ...defaults, ...raw, settings: { ...defaults.settings, ...raw.settings } };
} catch (error) {
  saved = structuredClone(defaults);
  console.error('Could not read saved game:', error);
  setTimeout(() => toast('Saved data could not be read.'), 0);
}
let game, date, currentWord, puzzleNumber, source, tick, pendingInstall;
let familyScores = [], familyBadges = [], syncPromise = null, badgeToastQueue = [], badgeToastTimer;
const cloudEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function persist() {
  try { localStorage.setItem(STORAGE, JSON.stringify(saved)); }
  catch (error) { console.error('Could not save game:', error); toast('Could not save on this device.'); }
}
function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toast.timeout);
  toast.timeout = setTimeout(() => node.classList.remove('show'), 2600);
}
function dayInToronto() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function dayNumber(day) { return Math.floor((Date.parse(`${day}T00:00:00Z`) - Date.parse('2021-06-19T00:00:00Z')) / 86400000); }
function timeText(seconds) { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function openModal(title, html) {
  $('modal-title').textContent = title;
  $('modal-content').innerHTML = html;
  if (!$('modal').open) $('modal').showModal();
  $('modal-content').scrollTop = 0;
}
function evaluate(guess, answer) {
  const result = Array(5).fill('absent');
  const remaining = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === answer[i]) result[i] = 'correct';
    else remaining[answer[i]] = (remaining[answer[i]] || 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (result[i] === 'absent' && remaining[guess[i]]) {
      result[i] = 'present';
      remaining[guess[i]]--;
    }
  }
  return result;
}
function hardError(guess) {
  for (const previous of game.guesses) {
    const marks = evaluate(previous, currentWord);
    const required = {};
    for (let i = 0; i < 5; i++) {
      if (marks[i] === 'correct' && guess[i] !== previous[i]) return `Position ${i + 1} must be ${previous[i]}.`;
      if (marks[i] !== 'absent') required[previous[i]] = (required[previous[i]] || 0) + 1;
    }
    for (const [letter, count] of Object.entries(required)) {
      if ([...guess].filter(char => char === letter).length < count) return `Use ${count > 1 ? count + ' ' : ''}${letter}.`;
    }
  }
  return '';
}
function render(revealLast = false) {
  document.body.classList.toggle('light', saved.settings.light);
  document.body.classList.toggle('contrast', saved.settings.contrast);
  $('timer').hidden = !saved.settings.timer;
  $('player-label').textContent = saved.player ? `Hi, ${saved.player.name}` : 'Choose your player in Settings';
  $('puzzle-label').textContent = `#${puzzleNumber} · ${date} · ${source === 'official' ? 'Daily' : 'Fallback'}`;
  $('install-banner').hidden = saved.dismissed || matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const board = $('board');
  board.replaceChildren();
  for (let row = 0; row < 6; row++) {
    const word = game.guesses[row] || (row === game.guesses.length ? game.input : '');
    const marks = row < game.guesses.length ? evaluate(word, currentWord) : [];
    for (let col = 0; col < 5; col++) {
      const tile = document.createElement('div');
      tile.className = `tile ${word[col] ? 'filled' : ''} ${marks[col] || ''} ${revealLast && row === game.guesses.length - 1 ? 'reveal' : ''}`;
      tile.textContent = word[col] || '';
      tile.setAttribute('aria-label', `Row ${row + 1}, letter ${col + 1}: ${word[col] || 'empty'}${marks[col] ? ', ' + marks[col] : ''}`);
      board.append(tile);
    }
  }
  const levels = { absent: 1, present: 2, correct: 3 }, keys = {};
  game.guesses.forEach(word => evaluate(word, currentWord).forEach((mark, i) => {
    if (!keys[word[i]] || levels[mark] > levels[keys[word[i]]]) keys[word[i]] = mark;
  }));
  $('keyboard').replaceChildren();
  for (const row of ['QWERTYUIOP', 'ASDFGHJKL', 'ENTER ZXCVBNM BACK']) {
    const div = document.createElement('div'); div.className = 'key-row';
    const letters = row.includes(' ') ? ['ENTER', ...'ZXCVBNM', 'BACK'] : [...row];
    letters.forEach(letter => {
      const button = document.createElement('button');
      button.className = `key ${letter.length > 1 ? 'wide' : ''} ${keys[letter] || ''}`;
      button.textContent = letter === 'BACK' ? '⌫' : letter;
      button.setAttribute('aria-label', letter === 'BACK' ? 'Backspace' : letter);
      button.addEventListener('click', () => input(letter));
      div.append(button);
    });
    $('keyboard').append(div);
  }
  $('game-message').textContent = game.finished ? (game.won ? 'Nicely done! Open Stats to share.' : `The word was ${currentWord}.`) : (source === 'fallback' ? 'Offline fallback puzzle' : 'Six guesses. One family.');
  updateTimer();
}
function updateTimer() {
  const seconds = game.finished ? game.seconds : Math.max(0, Math.floor((Date.now() - game.started) / 1000));
  $('timer').textContent = timeText(seconds);
}
function input(key) {
  if (!game || game.finished || $('modal').open) return;
  if (dayInToronto() !== date) { toast('A new puzzle is ready. Reloading…'); setTimeout(() => location.reload(), 1200); return; }
  if (navigator.vibrate) navigator.vibrate(15);
  if (key === 'BACK') game.input = game.input.slice(0, -1);
  else if (key === 'ENTER') { submit(); return; }
  else if (/^[A-Z]$/.test(key) && game.input.length < 5) game.input += key;
  persist(); render();
}
function submit() {
  const guess = game.input;
  if (guess.length !== 5) { toast('Not enough letters'); return; }
  if (!VALID_WORDS.has(guess) && guess !== currentWord) { toast('Not in the built-in dictionary'); return; }
  if (game.hard) { const error = hardError(guess); if (error) { toast(error); return; } }
  game.guesses.push(guess);
  game.input = '';
  if (guess === currentWord || game.guesses.length === 6) {
    game.finished = true;
    game.won = guess === currentWord;
    game.seconds = Math.max(0, Math.floor((Date.now() - game.started) / 1000));
    game.finishedAt = new Date().toISOString();
    game.localHour = new Date().getHours();
    recordGame();
  }
  persist(); render(true);
  if (game.finished) { showStats(); sync(); }
}
function completedGames() {
  return Object.values(saved.games).filter(item => item.finished).sort((a, b) => a.date.localeCompare(b.date));
}
function calculateStats(games) {
  const won = games.filter(item => item.won), distribution = [0, 0, 0, 0, 0, 0];
  won.forEach(item => distribution[item.guesses.length - 1]++);
  let streak = 0, max = 0, previous = null;
  for (const item of games) {
    if (item.won) {
      streak = previous && dayNumber(item.date) === dayNumber(previous) + 1 ? streak + 1 : 1;
      max = Math.max(max, streak);
    } else streak = 0;
    previous = item.date;
  }
  if (previous && dayNumber(date) - dayNumber(previous) > 1) streak = 0;
  return { played: games.length, wins: won.length, streak, max, distribution };
}
function unlock(id) {
  if (saved.badges[id]) return;
  saved.badges[id] = new Date().toISOString();
  if (game.finished) (game.unlocked ||= []).push(id);
  badgeToastQueue.push(`🏆 ${BADGES.find(b => b[0] === id)[1]} unlocked!`);
  showBadgeToast();
  if (saved.player) queue('achievements', { player_id: saved.player.id, player_name: saved.player.name, badge: id, unlocked_at: saved.badges[id] });
}
function showBadgeToast() {
  if (badgeToastTimer || !badgeToastQueue.length) return;
  toast(badgeToastQueue.shift());
  badgeToastTimer = setTimeout(() => { badgeToastTimer = null; showBadgeToast(); }, 2800);
}
function recordGame() {
  if (game.won) {
    unlock('first');
    if (game.guesses.length === 1) unlock('one');
    if (game.guesses.length === 2) unlock('two');
    if (game.guesses.length === 6) unlock('clutch');
    if (game.seconds < 30) unlock('speed');
    if (game.hard) unlock('hard');
    if (game.localHour < 8) unlock('early');
    if (game.localHour >= 22) unlock('night');
    const stats = calculateStats(completedGames());
    if (stats.streak >= 3) unlock('spark');
    if (stats.streak >= 7) unlock('flame');
    if (stats.streak >= 30) unlock('unstoppable');
  }
  if (saved.player) queueScore(game);
}
function queueScore(item) {
  queue('scores', { player_id: saved.player.id, player_name: saved.player.name, puzzle_date: item.date, puzzle_source: item.source, won: item.won, guesses: item.guesses.length, seconds: item.seconds, hard: item.hard, finished_at: item.finishedAt });
}
function queue(table, row) {
  if (!cloudEnabled) return;
  const fields = table === 'scores' ? ['player_id', 'puzzle_date', 'puzzle_source'] : ['player_id', 'badge'];
  saved.pending = saved.pending.filter(item => item.table !== table || fields.some(field => item.row[field] !== row[field]));
  saved.pending.push({ table, row });
}
async function request(table, options = {}) {
  const response = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${table}`, {
    ...options,
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json', ...options.headers }
  });
  if (!response.ok) throw new Error(`${table}: HTTP ${response.status}`);
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}
async function fetchAll(table, order) {
  const rows = [];
  let batch;
  do {
    batch = await request(`${table}?select=*&order=${order}&limit=1000&offset=${rows.length}`);
    rows.push(...batch);
  } while (batch.length === 1000);
  return rows;
}
function sync() {
  if (!cloudEnabled) return;
  if (syncPromise) return syncPromise;
  syncPromise = syncNow().finally(() => { syncPromise = null; });
  return syncPromise;
}
async function syncNow() {
  try {
    while (saved.pending.length) {
      const item = saved.pending[0];
      await request(item.table, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(item.row) });
      const index = saved.pending.indexOf(item);
      if (index !== -1) saved.pending.splice(index, 1);
      persist();
    }
    [familyScores, familyBadges] = await Promise.all([fetchAll('scores', 'puzzle_date.desc,player_id.asc,puzzle_source.asc'), fetchAll('achievements', 'player_id.asc,badge.asc')]);
    const today = rankToday();
    if (saved.player && game.finished && game.won && today.length >= 2 && today[0].player_id === saved.player.id) {
      const wasUnlocked = saved.badges.champion;
      unlock('champion'); persist();
      if (!wasUnlocked) {
        const item = saved.pending.find(entry => entry.table === 'achievements' && entry.row.badge === 'champion');
        if (item) {
          await request(item.table, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(item.row) });
          saved.pending.splice(saved.pending.indexOf(item), 1); persist();
          familyBadges.push(item.row);
        }
      }
    }
    if (saved.pending.length) return syncNow();
  } catch (error) {
    console.error('Family sync failed:', error);
    toast('Family sync unavailable; saved locally.');
  }
}
function rankToday() {
  return familyScores.filter(row => row.puzzle_date === date && row.puzzle_source === source)
    .sort((a, b) => Number(b.won) - Number(a.won) || a.guesses - b.guesses || a.seconds - b.seconds || a.finished_at.localeCompare(b.finished_at));
}
function localScore() {
  return completedGames().map(item => ({ player_id: saved.player?.id || 'local', player_name: saved.player?.name || 'You', puzzle_date: item.date, puzzle_source: item.source, won: item.won, guesses: item.guesses.length, seconds: item.seconds, hard: item.hard, finished_at: item.finishedAt }));
}
function showStats() {
  const stats = calculateStats(completedGames()), max = Math.max(1, ...stats.distribution);
  const badgeNames = Object.keys(saved.badges).map(id => BADGES.find(b => b[0] === id)?.[1]).filter(Boolean);
  openModal('Your stats', `${game.finished ? `<h3>${game.won ? 'Well played!' : 'Better luck tomorrow!'}</h3><p>${game.won ? `Solved in ${game.guesses.length}/6` : `The word was ${escapeHtml(currentWord)}`} · ${timeText(game.seconds)}</p>` : '<p>Finish today’s game to share your result.</p>'}
    <div class="stats-grid"><div><strong>${stats.played}</strong><span>Played</span></div><div><strong>${stats.played ? Math.round(stats.wins / stats.played * 100) : 0}</strong><span>Win %</span></div><div><strong>${stats.streak}</strong><span>Streak</span></div><div><strong>${stats.max}</strong><span>Max streak</span></div></div>
    <h3>Guess distribution</h3><div class="distribution">${stats.distribution.map((n, i) => `<div class="bar-row">${i + 1}<div class="bar" style="width:${Math.max(8, n / max * 90)}%">${n}</div></div>`).join('')}</div>
    ${game.unlocked?.length ? `<h3>Unlocked this game</h3><p>${game.unlocked.map(id => escapeHtml(BADGES.find(b => b[0] === id)[1])).join(' · ')}</p>` : ''}
    <h3>Your badges</h3><p>${badgeNames.length ? badgeNames.map(escapeHtml).join(' · ') : 'Your first trophy awaits!'}</p>
    ${game.finished ? '<button class="primary" id="share-result">Share result</button>' : ''}`);
  if (game.finished) $('share-result').onclick = () => shareText(resultText());
}
function resultText() {
  const symbols = saved.settings.contrast ? { correct: '🟧', present: '🟦', absent: '⬛' } : { correct: '🟩', present: '🟨', absent: '⬛' };
  return `Family Wordle #${puzzleNumber} ${game.won ? game.guesses.length : 'X'}/6${game.hard ? '*' : ''} · ${timeText(game.seconds)}${source === 'fallback' ? ' (fallback)' : ''}\n\n${game.guesses.map(word => evaluate(word, currentWord).map(mark => symbols[mark]).join('')).join('\n')}`;
}
async function shareText(text) {
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error('Native share failed:', error);
  }
  try {
    if (navigator.clipboard) { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); return; }
  } catch (error) { console.error('Clipboard copy failed:', error); }
  openModal('Copy and share', `<p>Select and copy the text below.</p><textarea readonly style="width:100%;height:160px">${escapeHtml(text)}</textarea>`);
}
function showSettings() {
  const s = saved.settings;
  openModal('Settings', `
    <label class="setting">High contrast <input id="contrast-setting" type="checkbox" ${s.contrast ? 'checked' : ''}></label>
    <label class="setting">Hard mode <input id="hard-setting" type="checkbox" ${game.hard ? 'checked' : ''} ${game.guesses.length ? 'disabled' : ''}></label>
    <p class="note">Hard mode uses revealed hints and locks after your first guess.</p>
    <label class="setting">Light theme <input id="light-setting" type="checkbox" ${s.light ? 'checked' : ''}></label>
    <label class="setting">Show live timer <input id="timer-setting" type="checkbox" ${s.timer ? 'checked' : ''}></label>
    <h3>Player profile</h3><p class="note">One player per device. Scores stay on this device and, if configured, sync with the family.</p>
    <label for="player-name">Display name</label><input id="player-name" type="text" maxlength="24" autocomplete="nickname" value="${escapeHtml(saved.player?.name || '')}" placeholder="Your name">
    ${FAMILY_PIN ? '<label for="player-pin">Family PIN</label><input id="player-pin" type="password" maxlength="64" autocomplete="off" placeholder="Family PIN">' : ''}
    <button class="primary" id="save-profile">Save player</button>
    <p class="note">${cloudEnabled ? 'Shared leaderboard is configured.' : 'Local demo mode: only this phone’s scores are available.'}</p>`);
  for (const name of ['contrast', 'light', 'timer']) {
    $(`${name}-setting`).onchange = event => { saved.settings[name] = event.target.checked; persist(); render(); };
  }
  $('hard-setting').onchange = event => { game.hard = saved.settings.hard = event.target.checked; persist(); render(); };
  $('save-profile').onclick = () => {
    const name = $('player-name').value.trim().replace(/\s+/g, ' ');
    if (!name) { toast('Enter a display name'); return; }
    if (FAMILY_PIN && $('player-pin').value !== FAMILY_PIN) { toast('Incorrect family PIN'); return; }
    const id = saved.player?.id || crypto.randomUUID();
    saved.player = { id, name };
    for (const item of completedGames()) queueScore(item);
    for (const [badge, unlocked_at] of Object.entries(saved.badges)) queue('achievements', { player_id: id, player_name: name, badge, unlocked_at });
    persist(); render(); toast('Player saved'); sync();
  };
}
async function showLeaderboard() {
  openModal('Family leaderboard', '<p>Loading scores…</p>');
  await sync();
  const all = cloudEnabled ? familyScores.slice() : localScore();
  if (cloudEnabled) {
    for (const row of localScore()) {
      if (!all.some(other => other.player_id === row.player_id && other.puzzle_date === row.puzzle_date && other.puzzle_source === row.puzzle_source)) all.push(row);
    }
  }
  const today = all.filter(row => row.puzzle_date === date && row.puzzle_source === source)
    .sort((a, b) => Number(b.won) - Number(a.won) || a.guesses - b.guesses || a.seconds - b.seconds || a.finished_at.localeCompare(b.finished_at));
  const players = new Map();
  for (const row of all) {
    const player = players.get(row.player_id) || { name: row.player_name, played: 0, wins: 0, guesses: 0, seconds: 0 };
    player.played++; if (row.won) { player.wins++; player.guesses += row.guesses; player.seconds += row.seconds; }
    players.set(row.player_id, player);
  }
  const standings = [...players.values()].sort((a, b) => b.wins - a.wins || (a.wins ? a.guesses / a.wins : Infinity) - (b.wins ? b.guesses / b.wins : Infinity) || a.seconds - b.seconds);
  if ($('modal-title').textContent !== 'Family leaderboard' || !$('modal').open) return;
  $('modal-content').innerHTML = `<p class="note">${cloudEnabled ? 'Shared family scores' : 'Local demo mode — configure Supabase to share.'} · ${source === 'official' ? 'Daily puzzle' : 'Fallback puzzle'}</p>
    <h3>Today’s leaderboard</h3>${today.length ? today.map((row, i) => `<div class="rank"><strong>${i + 1}</strong><div class="details">${escapeHtml(row.player_name)} ${row.hard ? '🔥' : ''}<small>${row.won ? `${row.guesses}/6 · ${timeText(row.seconds)}` : 'Not solved'}</small></div><span>${familyBadges.filter(b => b.player_id === row.player_id).length ? '🏆' : ''}</span></div>`).join('') : '<p>No games finished yet.</p>'}
    <h3>All-time standings</h3><p class="note">Ranked by wins, then average guesses, then total solve time. Includes fallback games.</p>${standings.length ? standings.map((player, i) => `<div class="rank"><strong>${i + 1}</strong><div class="details">${escapeHtml(player.name)}<small>${player.wins} wins · ${player.played} played${player.wins ? ` · ${(player.guesses / player.wins).toFixed(1)} avg guesses` : ''}</small></div></div>`).join('') : '<p>No scores yet.</p>'}
    <button id="refresh-family" class="secondary">Refresh</button>`;
  $('refresh-family').onclick = showLeaderboard;
}
async function showTrophies() {
  openModal('Family trophies', '<p>Loading trophies…</p>');
  await sync();
  const players = new Map();
  if (saved.player) players.set(saved.player.id, { name: saved.player.name, badges: { ...saved.badges } });
  for (const row of familyScores) if (!players.has(row.player_id)) players.set(row.player_id, { name: row.player_name, badges: {} });
  for (const row of familyBadges) {
    if (!players.has(row.player_id)) players.set(row.player_id, { name: row.player_name, badges: {} });
    players.get(row.player_id).badges[row.badge] = row.unlocked_at;
  }
  if (!players.size) players.set('local', { name: 'You', badges: saved.badges });
  if ($('modal-title').textContent !== 'Family trophies' || !$('modal').open) return;
  $('modal-content').innerHTML = [...players.values()].map(player => `<h3>${escapeHtml(player.name)}</h3><div class="badge-grid">${BADGES.map(([id, name, description]) => `<div class="badge ${player.badges[id] ? '' : 'locked'}">${player.badges[id] ? '🏆' : '🔒'} <strong>${escapeHtml(name)}</strong><small>${escapeHtml(description)}</small></div>`).join('')}</div>`).join('');
}
function showInvite() {
  const url = new URL('./', location.href).href;
  openModal('Invite your family', `<p>Share this link or scan the code on another phone.</p><div id="qr" aria-label="QR code for the game"></div><input id="invite-link" type="text" readonly value="${escapeHtml(url)}"><button id="share-invite" class="primary">Share invite</button>`);
  try { new QRCode($('qr'), { text: url, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M }); }
  catch (error) { console.error('Could not generate QR code:', error); $('qr').textContent = 'QR code unavailable. Share the link below.'; }
  $('share-invite').onclick = () => shareText(`Play Family Wordle with me! ${url}`);
}
function showInstall() {
  openModal('Install on your phone', `<h3>iPhone or iPad · Safari</h3><p>Open this page in Safari, tap Share, then choose <strong>Add to Home Screen</strong>.</p><h3>Android · Chrome</h3><p>Open this page in Chrome, tap the three-dot menu, then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>${pendingInstall ? '<button id="install-now" class="primary">Install app</button>' : ''}<button id="install-invite" class="secondary">Invite family</button>`);
  if (pendingInstall) $('install-now').onclick = async () => { await pendingInstall.prompt(); pendingInstall = null; };
  $('install-invite').onclick = showInvite;
}
function showHelp() {
  openModal('How to play', '<p>Guess the five-letter word in six tries. Each guess must be in the built-in dictionary.</p><p>🟩 Right letter, right place.<br>🟨 Right letter, different place.<br>⬛ Letter not used here.</p><p>A new puzzle starts at midnight in Toronto. If the daily word is unavailable, everyone gets a deterministic fallback puzzle instead. Fallback scores are ranked separately for the day.</p><button id="help-install" class="secondary">Install on your phone</button>');
  $('help-install').onclick = showInstall;
}
async function loadPuzzle() {
  date = dayInToronto();
  puzzleNumber = dayNumber(date);
  const existing = saved.games[date];
  if (existing) {
    game = existing; currentWord = game.answer; source = game.source;
    return;
  }
  source = 'fallback';
  currentWord = FALLBACK_WORDS[((puzzleNumber % FALLBACK_WORDS.length) + FALLBACK_WORDS.length) % FALLBACK_WORDS.length];
  try {
    const response = await fetch('./data/daily.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const daily = await response.json();
    const answer = atob(daily.solution).toUpperCase();
    if (daily.date !== date || !/^[A-Z]{5}$/.test(answer) || daily.number !== puzzleNumber) throw new Error('Daily puzzle is stale or invalid');
    currentWord = answer; source = 'official';
  } catch (error) { console.info('Using fallback puzzle:', error.message); }
  game = { date, answer: currentWord, source, guesses: [], input: '', started: Date.now(), finished: false, hard: saved.settings.hard };
  saved.games[date] = game;
  persist();
}
async function start() {
  if (Boolean(SUPABASE_URL) !== Boolean(SUPABASE_ANON_KEY)) toast('Set both Supabase URL and anon key.');
  await loadPuzzle();
  render(); tick = setInterval(updateTimer, 1000);
  setInterval(() => {
    if ($('modal').open && $('modal-title').textContent === 'Family leaderboard') showLeaderboard();
  }, 30000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(error => { console.error('Service worker registration failed:', error); toast('Offline installation unavailable.'); });
  sync();
}
$('close-modal').onclick = () => $('modal').close();
$('modal').addEventListener('click', event => { if (event.target === $('modal')) $('modal').close(); });
$('settings-button').onclick = showSettings;
$('stats-button').onclick = showStats;
$('leaderboard-button').onclick = showLeaderboard;
$('trophies-button').onclick = showTrophies;
$('invite-button').onclick = showInvite;
$('help-button').onclick = showHelp;
$('install-info').onclick = showInstall;
$('dismiss-install').onclick = () => { saved.dismissed = true; persist(); render(); };
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); pendingInstall = event; });
window.addEventListener('online', sync);
document.addEventListener('keydown', event => {
  if ($('modal').open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Backspace') { event.preventDefault(); input('BACK'); }
  else if (event.key === 'Enter') input('ENTER');
  else if (/^[a-z]$/i.test(event.key)) input(event.key.toUpperCase());
});
start().catch(error => { console.error('Could not start game:', error); $('game-message').textContent = 'Could not start the game. Please reload.'; });
