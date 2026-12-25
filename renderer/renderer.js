// UI for Simbah Launcher. All data comes from the main process through window.api.
let state = { settings: {}, apps: [] };
let selected = localStorage.getItem('selected') || '';
let formFor = '';   // id + config the settings form was built for (rebuilt only when that changes)
const $ = s => document.querySelector(s);

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'width') e.style.width = v; // CSSOM: allowed by the page's CSP, unlike style="..."
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
// Session time: how long the current run has gone on, e.g. 0:05:12 or 3:41:09 (ticks every second, see below).
const fmtSession = since => { const t = Math.max(0, Math.floor((Date.now() - since) / 1000)); return Math.floor(t / 3600) + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
setInterval(() => document.querySelectorAll('[data-since]').forEach(e => { e.textContent = fmtSession(+e.dataset.since); }), 1000);
const fmtTime = s => s < 60 ? (s ? 'under a minute' : 'never played') : s < 90 ? '1 minute' : s < 3600 ? Math.round(s / 60) + ' minutes' : (s / 3600).toFixed(1) + ' hours';
const fmtDate = t => !t ? 'never' : new Date(t).toDateString() === new Date().toDateString() ? 'today ' + new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date(t).toLocaleDateString();
const app = () => state.apps.find(a => a.id === selected);
const initials = n => (n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const iconEl = (a, cls) => a.icon ? el('img', { class: cls, src: a.icon, alt: '' }) : el('div', { class: cls + ' fallback', 'aria-hidden': 'true', text: initials(a.name) });

const DONE_RX = /is (updated|installed)$/;
function progressEl(p, id = '') {
  return el('div', { class: 'progress', 'data-pid': id || null, role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': p.percent == null ? null : String(p.percent), 'aria-label': p.label },
    el('div', { class: 'progress-top' }, el('span', { class: 'p-label', text: p.label }), el('span', { class: 'p-pct', text: p.percent == null ? '' : p.percent + '%' })),
    el('div', { class: 'bar' + (p.percent == null ? ' indeterminate' : '') + (DONE_RX.test(p.label) ? ' done' : '') }, el('div', { class: 'fill', width: p.percent == null ? null : p.percent + '%' })),
    el('div', { class: 'progress-detail' + (p.detail ? '' : ' hidden'), text: p.detail || '' }));
}
// Progress comes many times a second: the bars on screen are updated where they are, nothing is rebuilt, so the
// Pause and Restart buttons next to them stay put and every click lands. false: nothing to update in place.
function patchProgress(id, p) {
  const boxes = document.querySelectorAll(`.progress[data-pid="${CSS.escape(id)}"]`);
  if (!p || !boxes.length) return false;
  for (const box of boxes) {
    box.querySelector('.p-label').textContent = p.label;
    box.querySelector('.p-pct').textContent = p.percent == null ? '' : p.percent + '%';
    box.setAttribute('aria-label', p.label);
    if (p.percent == null) box.removeAttribute('aria-valuenow'); else box.setAttribute('aria-valuenow', String(p.percent));
    const bar = box.querySelector('.bar');
    bar.classList.toggle('indeterminate', p.percent == null); bar.classList.toggle('done', DONE_RX.test(p.label));
    bar.querySelector('.fill').style.width = p.percent == null ? '' : p.percent + '%';
    const d = box.querySelector('.progress-detail');
    d.textContent = p.detail || ''; d.classList.toggle('hidden', !p.detail);
  }
  const badge = document.querySelector(`.app-row[data-id="${CSS.escape(id)}"] .row-badge.busy`);
  if (badge) badge.textContent = p.percent == null ? '...' : p.percent + '%';
  renderStatus();
  return true;
}

// Draws a part of the page again; the keyboard focus stays on the same button or switch (or goes to the first button when
// that one is gone: LAUNCH became STOP). Nothing in the part had the focus: nothing gets it.
const focusName = e => e.dataset.key || e.title || e.textContent;
function redraw(box, ...kids) {
  const had = box.contains(document.activeElement) ? focusName(document.activeElement) : null;
  box.replaceChildren(...kids);
  if (had !== null) ([...box.querySelectorAll('button, input')].find(e => focusName(e) === had) || box.querySelector('button'))?.focus({ preventScroll: true });
}

// A setting that shows at once. Until the main process has it, a state that was on its way already must not bring the old
// value back: the next click on the same button would then do nothing.
const unsaved = new Map(); // key -> value
function setNow(patch) {
  for (const [k, v] of Object.entries(patch)) { state.settings[k] = v; unsaved.set(k, v); }
  renderList();
  api.saveSettings(patch).finally(() => { for (const [k, v] of Object.entries(patch)) if (unsaved.get(k) === v) unsaved.delete(k); });
}

// ---------- sidebar ----------
// Library order: newest installed first (apps not installed here last), A-Z, or the user's own (drag rows).
const isRowDrag = e => e.dataTransfer.types.includes('application/x-app-id');
// Apps not installed on this PC always come last, also when the order is reversed.
function baseOrder() {
  const o = state.settings.libraryOrder, az = (x, y) => x.name.localeCompare(y.name);
  if (o === 'az') return az;
  if (o === 'custom') {
    const ids = (state.settings.customOrder || '').split(','), pos = a => { const i = ids.indexOf(a.id); return i < 0 ? 1e9 : i; };
    return (x, y) => pos(x) - pos(y) || az(x, y); // new apps go last
  }
  const t = a => a.installedAt || a.addedAt || 0;
  return (x, y) => t(y) - t(x) || az(x, y);
}
function orderBy() {
  const base = baseOrder(), dir = state.settings.orderReverse ? -1 : 1;
  return (x, y) => (!!x.notInstalled - !!y.notInstalled) || dir * base(x, y);
}
function moveApp(e, toId) {
  e.preventDefault(); e.stopPropagation();
  const fromId = e.dataTransfer.getData('application/x-app-id');
  if (!fromId || fromId === toId) return;
  const ids = [...state.apps].sort(orderBy()).map(a => a.id), to = ids.indexOf(toId);
  ids.splice(ids.indexOf(fromId), 1); ids.splice(to, 0, fromId); // lands where the target was: after it when moving down, before it when moving up
  if (state.settings.orderReverse) ids.reverse(); // stored top-down for the normal direction
  setNow({ customOrder: ids.join(',') });
}
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const custom = state.settings.libraryOrder === 'custom';
  $('#order').value = state.settings.libraryOrder || 'installed';
  $('#order-reverse').classList.toggle('on', !!state.settings.orderReverse);
  $('#hide-missing').classList.toggle('on', !!state.settings.hideNotInstalled);
  const list = $('#app-list');
  const focused = document.activeElement?.closest?.('.app-row')?.dataset.id; // keyboard focus stays on its row after the redraw
  const shown = state.apps.filter(a => (!q || a.name.toLowerCase().includes(q)) && !(state.settings.hideNotInstalled && a.notInstalled && a.id !== selected));
  if (!shown.length && state.apps.length) return list.replaceChildren(el('li', { class: 'muted small no-match', text: q ? 'No app has this name.' : 'Every app is hidden: none is installed on this PC.' }));
  list.replaceChildren(...shown.sort(orderBy())
    .map(a => el('li', { class: 'app-row' + (a.id === selected ? ' sel' : ''), role: 'option', 'aria-selected': String(a.id === selected), 'data-id': a.id, tabindex: '0', onclick: () => select(a.id), draggable: custom ? 'true' : null,
      onkeydown: e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(a.id); }
        const to = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.key === 'ArrowUp' ? e.currentTarget.previousElementSibling || $('#search') : null;
        if (to) { e.preventDefault(); to.focus(); }
      },
      oncontextmenu: e => { e.preventDefault(); api.appMenu(a.id); },
      ondragstart: e => { e.dataTransfer.setData('application/x-app-id', a.id); e.dataTransfer.effectAllowed = 'move'; },
      ondragover: e => e.preventDefault(), ondrop: e => isRowDrag(e) ? moveApp(e, a.id) : dropUpdate(e, a.id) },
      iconEl(a, 'row-icon'),
      el('span', { class: 'row-name', text: a.name }),
      a.busy ? el('span', { class: 'row-badge busy', text: a.busy.percent == null ? '...' : a.busy.percent + '%' })
        : a.queued ? el('span', { class: 'row-badge', text: a.queuePaused ? 'Paused' : 'Queued' })
        : a.update ? el('span', { class: 'row-badge upd', text: 'Update' })
        : a.running ? el('span', { class: 'row-dot' + (a.status && a.status.state !== 'ok' ? ' ' + a.status.state : ''), title: a.status ? a.status.text : 'Running' }) : null)));
  if (focused) list.querySelector(`.app-row[data-id="${CSS.escape(focused)}"]`)?.focus();
}

// ---------- detail ----------
function select(id) {
  if (id !== selected && $('#detail').contains(document.activeElement)) document.activeElement.blur(); // its edit is saved to the app it belongs to; then the form is redrawn for the new one
  if (id && id !== selected) $('#main').scrollTop = 0; // another app starts at its top
  if (id) showView('library'); selected = id; localStorage.setItem('selected', id); formFor = ''; render(); }

const stopSetupBtn = a => el('button', { class: 'ghost small danger', title: 'It takes longer than it should. It may wait for something it cannot show, or an antivirus may hold it.', onclick: () => api.queue(a.id, 'stop-setup') }, /^Uninstalling/.test(a.busy.label) ? 'Stop uninstalling...' : 'Stop setup...');
function heroButtons(a) {
  if (a.busy) return [progressEl(a.busy, a.id), a.busy.canStop ? stopSetupBtn(a) : null];
  if (a.notInstalled && !a.running) return a.installFile
    ? [el('button', { class: 'big update', onclick: () => api.installApp(a.id) }, 'INSTALL')]
    : [el('button', { class: 'ghost', onclick: async () => { const p = await api.pickPath('file'); if (p) api.saveApp(a.id, { target: p }); } }, 'Choose program file...')];
  const out = [];
  if (a.update && !a.running) out.push(el('button', { class: 'big update', onclick: () => api.installUpdate(a.id) }, 'UPDATE'));
  if (a.runningUltra) out.push(el('button', { class: 'big play', title: 'Opens the app\'s window. It keeps working, nothing restarts.', onclick: () => api.launch(a.id) }, '▶  OPEN APP'));
  if (a.running) out.push(el('button', { class: 'big stop', onclick: () => api.stop(a.id) }, 'STOP'));
  else if (!a.update) out.push(el('button', { class: 'big play', disabled: a.missing, onclick: () => api.launch(a.id) }, '▶  LAUNCH'));
  else out.push(el('button', { class: 'ghost', onclick: () => api.launch(a.id) }, 'Launch without updating'));
  if (a.ultraStart && !a.running) out.push(el('button', { class: 'big ultra', disabled: a.missing, title: 'Starts only what the app does (bots, trading), without its window and animations, with low priority. For gaming at the same time.', onclick: () => api.launch(a.id, { ultra: true }) }, '⚡ ULTRA START'));
  if (a.update && a.running) out.push(el('button', { class: 'big update', onclick: () => api.installUpdate(a.id) }, 'UPDATE'));
  if (a.running && a.canRestart) out.push(el('button', { class: 'ghost', title: 'Stops the app and starts it again the same way (Ultra stays Ultra). For when something is wrong.', onclick: () => api.restart(a.id) }, '↻ Restart application'));
  return out;
}

function renderHero(a) {
  const status = a.busy ? a.busy.label : a.running ? (a.runningOutside ? 'Running (started outside the launcher)' : a.runningUltra ? 'Running (Ultra)' : 'Running') : a.notInstalled ? 'Not installed on this PC' : 'Ready';
  return el('div', { class: 'hero' },
    el('div', { class: 'hero-top' },
      iconEl(a, 'hero-icon'),
      el('div', { class: 'hero-title' },
        el('h1', { text: a.name }),
        el('div', { class: 'muted' }, a.version ? 'Version ' + a.version : 'Version unknown', a.update ? el('span', { class: 'new' }, '  •  ' + a.update.version + ' available') : null))),
    el('div', { class: 'hero-actions' }, el('div', { class: 'hero-buttons' }, ...heroButtons(a)),
      el('div', { class: 'stats' },
        stat('STATUS', status), a.running && a.runningSince ? sessionStat(a.runningSince) : null, stat('PLAY TIME', fmtTime(a.playSeconds || +a.running)), stat('LAST PLAYED', fmtDate(a.lastPlayed)), a.checked ? stat('UPDATES', a.checked) : null)),
    a.status ? el('div', { class: 'live ' + a.status.state, title: a.status.text }, el('span', { class: 'live-dot' }), el('b', { text: 'Status: ' }), el('span', { class: 'live-text', text: a.status.text })) : null,
    a.error ? el('div', { class: 'error' }, a.error) : null,
    a.update && a.update.notes ? el('div', { class: 'notes' }, el('b', {}, "What's new in " + a.update.version), el('pre', { text: a.update.notes })) : null);
}
const sessionStat = since => el('div', { class: 'stat' }, el('div', { class: 'stat-k', text: 'SESSION' }), el('div', { class: 'stat-v', 'data-since': since, text: fmtSession(since) }));
const stat = (k, v) => el('div', { class: 'stat' }, el('div', { class: 'stat-k', text: k }), el('div', { class: 'stat-v', text: v }));

function toggle(a, key, title, help) {
  return el('label', { class: 'toggle' },
    el('input', { type: 'checkbox', 'data-key': key, checked: a[key], onchange: e => api.saveApp(a.id, { [key]: e.target.checked }) }),
    el('span', { class: 'switch' }),
    el('span', {}, el('div', { text: title }), el('div', { class: 'muted small', text: help })));
}
function field(a, key, label, opts = {}) {
  const input = el('input', { type: 'text', 'data-key': key, value: a[key] || '', placeholder: opts.placeholder || '', onchange: e => api.saveApp(a.id, { [key]: e.target.value }) });
  const browse = opts.browse ? el('button', { class: 'ghost small', onclick: async () => {
    const p = await api.pickPath(opts.browse, a[key]);
    if (p) { input.value = p; api.saveApp(a.id, { [key]: p }); }
  } }, 'Browse') : null;
  return el('div', { class: 'field' }, el('label', { text: label }), el('div', { class: 'field-row' }, input, browse), opts.help ? el('div', { class: 'muted small', text: opts.help }) : null);
}

function renderSettings(a) {
  return el('div', { class: 'cards' },
    el('div', { class: 'card' }, el('h3', { text: 'Behavior' }),
      toggle(a, 'runHidden', 'Run in the background', 'Start without a window. Use Stop here or in the tray menu to close it.'),
      toggle(a, 'runAsAdmin', 'Run as administrator', 'Starts with a Windows prompt (UAC). Stop also asks once. On automatically for programs that require it.'),
      toggle(a, 'startWithWindows', 'Start when the computer starts', 'The launcher starts with Windows (in the tray) and starts this app, in Ultra mode if that is how it was last started. Only on this PC.'),
      toggle(a, 'autoRestart', 'Restart if it crashes', 'Starts it again after a crash (at most 5 times in 10 minutes). Only on this PC.'),
      state.oneDrive ? toggle(a, 'sendSettings', 'Sync settings', 'Send this app\'s own settings from this PC to OneDrive. Only for this PC. Works for apps that support it.') : null,
      state.oneDrive ? toggle(a, 'receiveSettings', 'Receive settings', 'Use the app settings another PC sent. Only for this PC. Nothing changes unless that PC has Sync settings on.') : null),
    el('div', { class: 'card' }, el('h3', { text: 'Updates' }),
      field(a, 'installerName', 'Setup file name', { placeholder: a.name + ' Setup', help: 'New setup files with this name and a higher version are offered as updates.' }),
      field(a, 'installerArgs', 'Setup options', { placeholder: 'e.g. /silent /progress {progressFile}', help: 'Leave empty: the launcher installs silently by itself (NSIS /S, Inno Setup, MSI, otherwise /silent /progress).' }),
      field(a, 'packageName', 'Update package name (apps without a setup file)', { placeholder: 'e.g. DonutTrader', help: 'The "app" name in update packages. Filled in by the first package you install.' }),
      field(a, 'updateFolder', 'Look for update files in', { browse: 'folder', placeholder: 'Default: the launcher setting (Downloads)' }),
      field(a, 'githubRepo', 'GitHub repo (optional)', { placeholder: 'SimonSohlberg/simbah-pc-optimizer', help: state.github.token ? 'Updates come from this repo\'s latest GitHub release.' : 'Updates come from this repo\'s latest GitHub release. A private repo needs the GitHub token in Settings.' }),
      field(a, 'feedUrl', 'Online update feed (optional)', { placeholder: 'https://example.com/myapp/update.json', help: 'The launcher downloads new versions from here with a progress bar.' }),
      el('div', { class: 'btn-row' },
        el('button', { class: 'ghost', onclick: () => api.checkUpdates(a.id) }, 'Check now'),
        el('button', { class: 'ghost', onclick: () => api.pickUpdate(a.id) }, 'Install update from file...'))),
    el('div', { class: 'card' }, el('h3', { text: 'Program' }),
      field(a, 'name', 'Name'),
      field(a, 'target', 'Program file', { browse: 'file' }),
      field(a, 'args', 'Launch options', { placeholder: 'e.g. --fullscreen' }),
      field(a, 'cwd', 'Install folder', { browse: 'folder', placeholder: 'Default: the program file\'s folder', help: 'Updates are installed into this folder.' }),
      field(a, 'version', 'Installed version'),
      field(a, 'stopSeconds', 'Seconds Stop waits before forcing it closed', { placeholder: '5', help: a.appStopSeconds || a.gracefulStop
        ? `The app needs at least ${Math.max(a.appStopSeconds || 0, a.gracefulStop ? 20 : 0)} s to close safely: Stop never waits less.` : 'Most apps close at once. Raise it for apps that log out or save before they close.' })),
    el('div', { class: 'card' }, el('h3', { text: 'Manage' }),
      el('div', { class: 'btn-row' },
        a.notInstalled ? null : el('button', { class: 'ghost', onclick: () => api.openFolder(a.id) }, 'Open install folder'),
        el('button', { class: 'ghost', title: 'What the app printed the last time the launcher started it. Helps when it stops with an error.', onclick: () => api.openLog(a.id) }, 'Open log'),
        el('button', { class: 'ghost', title: 'Old setups and update files of this app go to the Recycle Bin. The newest is kept.', onclick: () => api.cleanOld(a.id) }, 'Clean up old versions'),
        a.notInstalled ? null : el('button', { class: 'ghost', title: 'Installs the app again with its setup, for when something is broken. Settings and data are kept.', onclick: () => api.repair(a.id) }, 'Repair...'),
        a.uninstallString && !a.notInstalled ? el('button', { class: 'ghost danger', onclick: () => api.uninstallApp(a.id) }, 'Uninstall...') : null,
        el('button', { class: 'ghost danger', onclick: async () => { if (await api.removeApp(a.id)) select(''); } }, 'Remove from library'))));
}

const CONFIG_KEYS = ['name', 'target', 'args', 'cwd', 'version', 'packageName', 'feedUrl', 'updateFolder', 'installerName', 'installerArgs', 'runHidden', 'runAsAdmin', 'startWithWindows', 'autoRestart', 'ultraStart', 'sendSettings', 'receiveSettings', 'githubRepo', 'uninstallString', 'stopSeconds', 'appStopSeconds', 'gracefulStop'];
function renderDetail() {
  const a = app();
  $('#empty').classList.toggle('hidden', state.apps.length > 0);
  const d = $('#detail');
  d.classList.toggle('hidden', !a);
  if (!a) { formFor = ''; return; }
  const key = a.id + JSON.stringify([...CONFIG_KEYS.map(k => a[k]), a.notInstalled, !!state.oneDrive, !!state.github.token]); // what the form shows
  if (!d.firstChild) d.append(el('div', { id: 'hero' }), el('div', { id: 'form' }));
  redraw(d.querySelector('#hero'), renderHero(a));
  const typing = document.activeElement && d.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'text';
  if (key !== formFor && !typing) { formFor = key; redraw(d.querySelector('#form'), renderSettings(a)); }
}

// ---------- downloads view (a queue: one install at a time, like Steam) ----------
function renderDownloads() {
  const items = state.apps.filter(a => a.busy || a.update || a.queued || a.active);
  $('#dl-count').textContent = items.length;
  $('#dl-count').classList.toggle('hidden', !items.length);
  const box = $('#downloads');
  if (!items.length) return box.replaceChildren(el('p', { class: 'muted', text: 'Everything is up to date.' }));
  const rank = a => a.active || a.busy ? 0 : a.queued ? a.queued : 1e6;
  items.sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name));
  const idle = items.filter(a => a.update && !a.active && !a.queued && !a.busy);
  const q = (a, action, text, title, cls = 'ghost small') => el('button', { class: cls, title, 'data-key': a.id + action, onclick: () => api.queue(a.id, action) }, text);
  const row = a => {
    const controls = a.active
      ? (a.downloading || /^Downloading/.test(a.busy?.label || '') ? [q(a, 'pause', 'Pause', 'Stops the download. It goes on from where it was.'), q(a, 'restart', 'Restart', 'Downloads it again from the start.')]
        : [el('span', { class: 'muted small', text: 'Installing - finishes first' }), a.busy?.canStop ? stopSetupBtn(a) : null])
      : a.queued ? [
          a.queuePaused ? q(a, 'resume', 'Resume', '', 'primary small') : q(a, 'pause', 'Pause', 'Stays in the queue but waits.'),
          q(a, 'top', '⤒', 'Next in line'), q(a, 'up', '▲', 'Up'), q(a, 'down', '▼', 'Down'), q(a, 'remove', '✕', 'Remove from the queue')]
      : a.update ? [el('button', { class: 'primary', onclick: () => api.installUpdate(a.id) }, 'Update')] : [];
    const sub = a.busy ? progressEl(a.busy, a.id)
      : a.queued ? el('div', { class: 'muted small', text: a.queuePaused ? 'Paused' : state.setupRuns ? 'Waits for the setup that runs now' : a.queued === 1 && !state.apps.some(x => x.active) ? 'Starting...' : `Queued (#${a.queued})` })
      : el('div', { class: 'muted small', text: a.error || 'Ready to install' });
    return el('div', { class: 'dl-row' + (a.active ? ' active' : '') }, iconEl(a, 'row-icon dl-icon'),
      el('div', { class: 'dl-main' }, el('div', { class: 'dl-name' }, a.name, el('span', { class: 'muted', text: '  ' + (a.version || '?') + (a.update ? ' → ' + a.update.version : '') })), sub),
      el('div', { class: 'dl-controls' }, ...controls));
  };
  redraw(box,
    idle.length > 1 ? el('button', { class: 'primary', onclick: () => api.updateAll(idle.map(a => a.id)) }, 'Update all') : '',
    el('p', { class: 'muted small', text: 'One update at a time. The others wait in the queue in this order.' }),
    ...items.map(row));
}

// The main process sends the state every few seconds while an app reports its status. Nothing new: nothing is
// redrawn, so buttons are not replaced under the mouse and the window stays light. (age changes on every state.)
let drawn = '', loaded = false;
// percent and detail of a bar are drawn in place (patchProgress): a state that only moves a bar redraws nothing
const sigOf = () => JSON.stringify([state, selected, $('#search').value], (k, v) => k === 'icon' ? (v ? v.length : 0) : k === 'age' ? undefined : k === 'busy' && v ? [v.label, !!v.canStop] : v);
function render() {
  const sig = sigOf();
  if (sig === drawn) return;
  drawn = sig;
  if (selected && !app() && loaded) selected = ''; // before the first state nothing is known yet: keep the selection
  if (!selected && state.apps.length) selected = [...state.apps].sort(orderBy())[0].id;
  renderList(); renderDetail(); renderDownloads();
  renderSelfUpdate();
  document.body.classList.toggle('perf', !!state.perf);
  renderFull(); renderNotice();
  if (live && !$('#modal').classList.contains('hidden')) live();
  renderStatus();
}
let suLoad = null; // the download of the launcher's setup, while it runs: a state that comes meanwhile must not switch the button on for a moment
function renderSelfUpdate() {
  const su = $('#btn-self-update'), u = state.launcherUpdate;
  su.classList.toggle('hidden', !u);
  if (u) su.textContent = suLoad ? suLoad.label + (suLoad.percent != null ? ` ${suLoad.percent}%` : '...') : u.running ? 'Updating the launcher...' : u.queued ? 'Launcher update waits for the app updates to finish' : 'Update launcher to ' + u.version;
  su.disabled = !!suLoad || !!u?.queued || !!u?.running;
  su.title = state.launcherError || su.textContent; // the whole text: the button can be cut short in a narrow window
}
function renderStatus() {
  const on = state.apps.filter(a => a.running).length, busyApp = state.apps.find(a => a.busy);
  $('#status-left').textContent = (state.perf ? 'Performance mode' + (state.perfAuto && !state.settings.performanceMode ? ' (game running)' : '') + ' • ' : '') + (busyApp ? busyApp.busy.label + (busyApp.busy.detail ? ' - ' + busyApp.busy.detail : '') : 'Ready.');
  $('#status-right').textContent = `${state.apps.length} app${state.apps.length === 1 ? '' : 's'}  \u2022  ${on} running  \u2022  Launcher ${state.version || ''}`;
}

// ---------- full screen ----------
function renderFull() {
  const on = !!state.settings.fullScreen, b = $('#btn-full');
  document.body.classList.toggle('full', on);
  b.title = on ? 'Back to a window (F11 or Esc)' : 'Full screen (F11)'; b.setAttribute('aria-label', b.title);
  const box = $('#set-full'); if (box) box.checked = on; // Settings is open
}
function setFull(on) { setNow({ fullScreen: on }); renderFull(); }
// What is easy to miss: a library that cannot be saved, a launcher update that did not start, a GitHub token that is
// missing on this PC or that GitHub no longer accepts.
function renderNotice() {
  const g = state.github || {}, need = !g.token && state.apps.filter(a => /This PC has no GitHub token/.test(a.error || '')).length;
  const [text, button, onclick] = state.closing ? ['Closing your apps. The launcher quits when they are done.']
    : state.saveError ? ['Your library cannot be saved right now. The launcher keeps trying. ' + state.saveError]
    : state.launcherError ? ['Launcher update: ' + state.launcherError, 'Try again', () => api.updateLauncher()]
    : g.error ? [g.error, g.token ? 'Replace the token' : 'Add the token', openToken]
    : need ? [`${need} app${need > 1 ? 's' : ''} cannot be installed or updated here: this PC has no GitHub token yet.`, 'Add the token', openToken] : [];
  $('#notice').classList.toggle('hidden', !text);
  if (text) { $('#notice-text').textContent = text; const b = $('#notice-btn'); b.classList.toggle('hidden', !button); b.textContent = button || ''; b.onclick = onclick || null; }
}

// ---------- modals ----------
// The page behind is inert while a modal is open (Tab and Enter stay in the card), and focus goes back afterwards.
const PAGE = ['.topbar', '.body', '.statusbar'];
let lastFocus = null;
let live = null; // draws the open modal again when the state changes (the Getting started guide)
function modal(...content) {
  onClose = live = null; $('#modal-card').replaceChildren(...content.filter(Boolean));
  if ($('#modal').classList.contains('hidden')) lastFocus = document.activeElement;
  $('#modal').classList.remove('hidden'); $('#modal-card').scrollTop = 0; // the card is the same element every time: a new page starts at its top
  for (const s of PAGE) $(s).inert = true;
  ($('#modal-card').querySelector('input, select, button') || $('#modal-card')).focus({ preventScroll: true });
  api.dim(true);
}
let onClose = null; // runs once when the open modal closes (Done, Escape or a click outside)
function closeModal() {
  if ($('#modal').classList.contains('hidden')) return;
  $('#modal').classList.add('hidden'); api.dim(false);
  for (const s of PAGE) $(s).inert = false;
  lastFocus?.focus?.(); lastFocus = null;
  const f = onClose; onClose = null; if (f) f();
}
// only a click that starts and ends outside the card closes it (selecting text past the card's edge does not)
let downOutside = false;
$('#modal').addEventListener('mousedown', e => { downOutside = e.target.id === 'modal'; });
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && downOutside) closeModal(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const open = !$('#modal').classList.contains('hidden') || !$('#add-menu').classList.contains('hidden');
    closeModal(); $('#add-menu').classList.add('hidden');
    if (!open && state.settings.fullScreen && !/^(INPUT|SELECT)$/.test(document.activeElement?.tagName)) setFull(false);
  }
  else if (e.key === 'F11') { e.preventDefault(); if (!e.repeat) setFull(!state.settings.fullScreen); }
  else if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName))) { e.preventDefault(); showView('library'); $('#search').focus(); $('#search').select(); } // Ctrl+F: search the library
  else if (e.key === 'F5') { e.preventDefault(); $('#btn-check').click(); } // F5: check for updates
});

function openSettings() {
  const s = state.settings;
  const t = (key, title, help) => el('label', { class: 'toggle' },
    el('input', { type: 'checkbox', id: key === 'fullScreen' ? 'set-full' : null, checked: s[key], onchange: e => (key === 'fullScreen' ? setFull(e.target.checked) : api.saveSettings({ [key]: e.target.checked })) }), el('span', { class: 'switch' }),
    el('span', {}, el('div', { text: title }), el('div', { class: 'muted small', text: help })));
  const folder = el('input', { type: 'text', value: s.updateFolder || '', placeholder: 'Downloads', onchange: e => api.saveSettings({ updateFolder: e.target.value }) });
  modal(el('h2', { text: 'Launcher settings' }),
    t('fullScreen', 'Full screen', 'Off: a normal window you can move and resize. F11 switches too. The launcher opens the same way next time.'),
    t('launchAtLogin', 'Start the launcher with Windows', 'It also starts when any app has "Start when the computer starts" on.'),
    t('startMinimized', 'Start in the tray', 'Open without showing the window.'),
    t('closeToTray', 'Close to the tray', 'The X button keeps the launcher running in the tray, so your apps keep running. Quit (or the X with this off) closes every app.'),
    t('minimizeOnLaunch', 'Hide the launcher when an app starts', ''),
    t('checkUpdatesOnStart', 'Check for updates when the launcher starts', 'It also checks every 15 minutes.'),
    state.oneDrive ? t('syncLibrary', 'Sync my library with my other PCs', state.syncPath ? 'Through OneDrive: ' + state.syncPath : 'Through OneDrive. Apps that are not on a PC get an Install button there.') : null,
    t('autoInstallUpdates', 'Install updates automatically', 'Apps and the launcher update by themselves, one at a time (for example at night). A running app closes safely and starts again the same way: Ultra stays Ultra and its session goes on. An update that needs your OK (administrator rights) waits until you are at the PC.'),
    t('performanceMode', 'Performance mode', 'For gaming: your apps keep running with low priority, and the launcher checks less often. Updates and OneDrive sync still finish. Also in the tray menu.'),
    el('div', { class: 'field' }, el('label', { text: 'Turn on performance mode while these run' }),
      el('input', { type: 'text', value: s.performanceAuto || '', placeholder: 'e.g. cs2.exe, VALORANT.exe, FortniteClient-Win64-Shipping.exe', onchange: e => api.saveSettings({ performanceAuto: e.target.value }) }),
      el('div', { class: 'muted small', text: 'Program names, separated by commas. Performance mode is on while any of them runs.' })),
    el('div', { class: 'field' }, el('label', { text: 'Look for update files in' }),
      el('div', { class: 'field-row' }, folder, el('button', { class: 'ghost small', onclick: async () => { const p = await api.pickPath('folder', s.updateFolder); if (p) { folder.value = p; api.saveSettings({ updateFolder: p }); } } }, 'Browse'))),
    el('h3', { text: 'GitHub token' }), githubBox(),
    el('h3', { text: 'Other PCs' }), el('div', { class: 'muted small', text: 'Bring your apps and settings to another PC, with OneDrive or with a .json file. Every step is explained.' }),
    el('div', { class: 'btn-row steps-btn' }, el('button', { class: 'ghost small', onclick: () => go(openTransfer) }, 'Move my library...')),
    el('div', { class: 'btn-row right' }, el('span', { class: 'muted small', text: 'Version ' + state.version }), el('button', { class: 'ghost', title: 'Starts, stops, installs and errors. Helps when something went wrong.', onclick: () => api.openLauncherLog() }, 'Open the launcher\'s log'), el('button', { class: 'primary', onclick: closeModal }, 'Done')));
}
const go = open => { closeModal(); open(); }; // from one modal to the next: what the first does on closing is done
const small = text => el('div', { class: 'muted small', text });
const btn = (text, onclick, cls = 'ghost small') => el('button', { class: cls, onclick }, text);
const say = (box, text, ok) => { box.className = 'msg small ' + (ok ? 'ok' : 'bad'); box.textContent = text; };
const doneRow = () => el('div', { class: 'btn-row right' }, btn('Done', closeModal, 'primary'));
// The GitHub token: a read-only key for updates from private GitHub releases. Shown masked, stored encrypted.
// Three steps: GitHub's page opens filled in, the user copies the token there, and the launcher takes it from the clipboard.
function githubBox() {
  const box = el('div'), msg = el('div');
  const input = el('input', { type: 'password', placeholder: 'github_pat_...', autocomplete: 'off', 'aria-label': 'GitHub token' });
  const run = async (e, call) => {
    e.target.disabled = true; say(msg, 'Testing...', true);
    const r = await call().catch(() => ({ error: 'Something went wrong. Try again.' }));
    takeState(await api.state()); draw(); render();
    say(msg, r.ok ? r.note : r.error, r.ok && !r.warn); if (r.ok) input.value = '';
    box.querySelector('button')?.focus();
  };
  const draw = () => {
    const g = state.github;
    // apps removed from the library are not added again by the GitHub scan: this brings them back (on every PC)
    const hidden = String(state.settings.hiddenRepos || '').split(',').filter(Boolean).length;
    box.replaceChildren(...[
      small(g.token ? `Saved on this PC: ${g.token}. Follow the steps again to replace it.` : 'Your apps are in private GitHub repos. This read-only token lets the launcher download them. Do this once on every PC.'),
      g.error ? el('div', { class: 'msg small bad', text: g.error }) : null,
      el('ol', { class: 'steps small' },
        el('li', {}, 'Open GitHub and sign in as SimonSohlberg. The page is already filled in.', el('div', { class: 'btn-row' }, btn('Create a token on GitHub', () => api.newTokenPage()))),
        el('li', {}, 'On that page, under "Repository access", choose "All repositories". Click "Generate token" at the bottom, then the copy button next to the new token.'),
        el('li', {}, 'Come back here. The launcher takes the copied token, tests it and saves it.', el('div', { class: 'btn-row' }, btn('Paste and save', e => run(e, () => api.pasteToken()), 'primary small'),
          g.token ? btn('Remove', e => run(e, async () => ({ ...await api.githubToken(''), note: 'Removed from this PC.' })), 'ghost small danger') : null))),
      msg,
      el('details', { class: 'more' }, el('summary', { text: 'Type or paste it yourself' }), el('div', { class: 'field-row' }, input,
        btn('Test and save', e => (input.value.trim() ? run(e, () => api.githubToken(input.value)) : say(msg, 'Paste a token first.', false))))),
      el('p', { class: 'muted small', text: 'Keys that belong to an app (trading, bots) are typed in that app, not here. The launcher never sees them.' }),
      hidden ? el('div', { class: 'field-row' }, el('span', { class: 'muted small', text: `${hidden} removed GitHub app${hidden > 1 ? 's are' : ' is'} not added again.` }),
        btn('Show them again', async e => { e.target.disabled = true; await api.saveSettings({ hiddenRepos: '', hiddenReposCleared: String(Date.now()) }); api.checkUpdates(); e.target.textContent = 'Done'; })) : null].filter(Boolean));
  };
  draw();
  return box;
}
function openToken() { modal(el('h2', { text: 'GitHub token' }), githubBox(), doneRow()); }

// ---------- the library on another PC: OneDrive, or a .json file ----------
function openTransfer() {
  const msg = el('div'), pw = el('input', { type: 'password', placeholder: 'Password, at least 8 characters', autocomplete: 'new-password', 'aria-label': 'Password for the token' });
  const pwRow = el('div', { class: 'hidden' }, pw, small('You type it again on the other PC. It is not saved anywhere: without it only the token is lost, not your apps.'));
  const withToken = el('input', { type: 'checkbox', onchange: e => { pwRow.classList.toggle('hidden', !e.target.checked); if (e.target.checked) pw.focus(); } });
  const exportIt = async e => {
    if (withToken.checked && pw.value.length < 8) { say(msg, 'Choose a password with at least 8 characters.', false); return pw.focus(); }
    e.target.disabled = true;
    const r = await api.exportLibrary(withToken.checked ? pw.value : '');
    e.target.disabled = false;
    if (!r) return; // cancelled
    if (r.error) return say(msg, r.error, false);
    say(msg, `Saved ${r.apps} app${r.apps === 1 ? '' : 's'}${r.token ? ' and the locked token' : ''} in: ${r.file}`, true);
    msg.append(el('div', { class: 'btn-row steps-btn' }, btn('Show the file', () => api.showFile('exported'))));
  };
  modal(el('h2', { text: 'Use your library on another PC' }),
    small('Your apps, their settings and icons come along. The programs themselves are installed again with one click.'),
    el('h3', { text: 'Way 1: OneDrive (by itself)' }),
    state.syncPath ? el('div', {}, small('On. Sign in to the same OneDrive on the other PC and the library appears there. It is in this file:'), el('div', { class: 'path small', text: state.syncPath }), el('div', { class: 'btn-row steps-btn' }, btn('Show the file', () => api.showFile('sync'))))
      : state.oneDrive ? el('div', {}, small('OneDrive is here, but the library sync is off.'), el('div', { class: 'btn-row steps-btn' }, btn('Turn on library sync', async () => { await api.saveSettings({ syncLibrary: true }); takeState(await api.state()); go(openTransfer); })))
        : small('OneDrive was not found on this PC. Sign in to OneDrive in Windows and restart the launcher, or use way 2.'),
    el('h3', { text: 'Way 2: a .json file' }),
    el('ol', { class: 'steps small' },
      el('li', {}, 'On the PC that has your apps: open this page and click Export. Save the file where you find it again, for example on the Desktop.',
        state.github.token ? el('label', { class: 'check' }, withToken, el('span', { text: 'Take my GitHub token along, locked with a password' })) : null, pwRow,
        el('div', { class: 'btn-row' }, el('button', { class: 'primary small', disabled: !state.apps.length, onclick: exportIt }, 'Export library...')), msg),
      el('li', {}, 'Copy the file to the other PC. Right-click it and choose Copy, then paste it on a USB stick, in OneDrive or in Google Drive. You can also mail it to yourself.'),
      el('li', {}, 'On the other PC: install Simbah Launcher, open this page (the ? button at the top, step 3) and click Import. Or drop the .json file on the launcher window.',
        el('div', { class: 'btn-row' }, btn('Import library...', () => api.importLibrary(), 'primary small'))),
      el('li', {}, 'Click Install on each app there.')),
    el('details', { class: 'more' }, el('summary', { text: 'Where is my library on this PC?' }), el('div', { class: 'path small', text: state.libraryPath }),
      el('div', { class: 'btn-row steps-btn' }, btn('Show the file', () => api.showFile('library'))), small('That file can be imported too, if you only have a copy of an old PC\'s files.')),
    doneRow());
}
function showImported(r) {
  const msg = el('div'), pw = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'off', 'aria-label': 'Password for the token', onkeydown: e => { if (e.key === 'Enter') unlock(); } });
  const open = btn('Unlock the token', () => unlock(), 'primary small');
  const unlock = async () => {
    open.disabled = true; say(msg, 'Testing...', true);
    const a = await api.unlockToken(pw.value);
    open.disabled = false; say(msg, a.ok ? a.note : a.error, a.ok && !a.warn);
    if (a.ok) tokenBox.replaceChildren(msg);
  };
  const tokenBox = el('div', {}, small('The file has your GitHub token, locked. Type the password you chose when you exported it.'), el('div', { class: 'field-row steps-btn' }, pw, open), msg);
  const text = [r.added ? `${r.added} new app${r.added > 1 ? 's' : ''}` : '', r.updated ? `${r.updated} already here, now with the settings from the file` : ''].filter(Boolean).join(', ');
  closeModal();
  modal(el('h2', { text: 'Library imported' }), el('p', { text: (text || 'No apps in the file') + '.' }),
    r.token ? tokenBox : state.github.token ? null : el('div', {}, small('This PC has no GitHub token yet. Apps from private repos need it before they can be installed.'), el('div', { class: 'btn-row steps-btn' }, btn('Add the token...', () => go(openToken)))),
    el('div', { class: 'btn-row right' }, btn('Install the apps...', () => go(openGuide), 'ghost'), btn('Done', closeModal, 'primary')));
}

async function openInstalled() {
  const wait = el('p', { class: 'muted', text: 'Reading installed programs...' });
  modal(el('h2', { text: 'Add an installed program' }), wait);
  const progs = await api.listInstalled();
  if (!wait.isConnected || $('#modal').classList.contains('hidden')) return; // closed while it was read
  const search = el('input', { type: 'search', placeholder: 'Search' });
  const list = el('div', { class: 'pick-list tall' });
  const draw = () => {
    const hits = progs.filter(p => p.name.toLowerCase().includes(search.value.trim().toLowerCase()));
    list.replaceChildren(...(hits.length ? hits.map(p =>
      el('button', { class: 'pick', onclick: async () => { const id = await api.importProgram(p); if (id) { closeModal(); select(id); } } },
        el('b', { text: p.name }), el('span', { class: 'muted small', text: [p.version, p.publisher].filter(Boolean).join('  •  ') }))) : [small('No installed program has this name. Close this and use + Add > Add files to choose its program file.')]));
  };
  search.addEventListener('input', draw);
  draw();
  modal(el('h2', { text: 'Add an installed program' }), search, progs.length ? list : el('p', { class: 'muted', text: 'No installed programs found.' }),
    el('div', { class: 'btn-row right' }, el('button', { class: 'ghost', onclick: closeModal }, 'Cancel')));
}

async function installNew() {
  $('#add-menu').classList.add('hidden');
  const found = await api.installNew();
  if (!found) return;
  if (found.length === 1) { const id = await api.importProgram(found[0]); if (id) select(id); return; }
  modal(el('h2', { text: found.length ? 'Which app did you install?' : 'Installed' }),
    found.length ? el('div', { class: 'pick-list' }, ...found.map(p => el('button', { class: 'pick', onclick: async () => { const id = await api.importProgram(p); if (id) { closeModal(); select(id); } } }, el('b', { text: p.name }), el('span', { class: 'muted small', text: p.version || '' }))))
      : el('p', { class: 'muted', text: 'The launcher could not see which program was installed. Choose its program file instead.' }),
    el('div', { class: 'btn-row right' }, el('button', { class: 'ghost', onclick: closeModal }, 'Cancel'),
      el('button', { class: 'primary', onclick: async () => { closeModal(); const id = await api.addFile(); if (id) select(id); } }, 'Choose program file...')));
}

// ---------- drag and drop ----------
function dropUpdate(e, id) {
  e.preventDefault(); e.stopPropagation(); dragDepth = 0; $('#drop').classList.add('hidden');
  const paths = [...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean);
  if (paths.length) (paths.length > 1 ? api.dropFiles(paths) : api.installUpdate(id, paths[0])).then(nid => typeof nid === 'string' && select(nid)); // a program, not a setup: added as a new app
}
let dragDepth = 0;
window.addEventListener('dragenter', e => { e.preventDefault(); if (isRowDrag(e)) return; if (++dragDepth === 1) $('#drop').classList.remove('hidden'); });
window.addEventListener('dragleave', e => { if (isRowDrag(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.add('hidden'); } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', async e => {
  e.preventDefault(); dragDepth = 0; $('#drop').classList.add('hidden');
  const paths = [...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  const id = await api.dropFiles(paths); if (id) select(id);
});
$('#drop').addEventListener('dragover', e => e.preventDefault());

// ---------- wiring ----------
function showView(view) {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.view === view));
  $('#view-library').classList.toggle('hidden', view !== 'library');
  $('#view-downloads').classList.toggle('hidden', view !== 'downloads');
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
const flip = key => setNow({ [key]: !state.settings[key] });
$('#order-reverse').addEventListener('click', () => flip('orderReverse'));
$('#hide-missing').addEventListener('click', () => flip('hideNotInstalled'));
$('#btn-add').addEventListener('click', e => { e.stopPropagation(); $('#add-menu').classList.toggle('hidden'); });
document.addEventListener('click', () => $('#add-menu').classList.add('hidden'));
$('#add-menu').addEventListener('click', async e => {
  const kind = e.target.dataset.add;
  $('#add-menu').classList.add('hidden');
  if (kind === 'file') { const id = await api.addFile(); if (id) select(id); }
  if (kind === 'installed') openInstalled();
  if (kind === 'setup') installNew();
  if (kind === 'json') openTransfer();
});
$('#search').addEventListener('input', renderList);
$('#search').addEventListener('keydown', e => {
  const first = $('#app-list .app-row');
  if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
  else if (e.key === 'Enter' && first) select(first.dataset.id);
  else if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.stopPropagation(); e.target.value = ''; renderList(); }
});
// Text is saved when its field loses the focus. A window that goes to the tray is freed later, and Quit closes it: what
// was typed is saved first.
const saveTyped = () => { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) document.activeElement.blur(); };
api.onHide(saveTyped); window.addEventListener('beforeunload', saveTyped);
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-full').addEventListener('click', () => setFull(!state.settings.fullScreen));
$('#empty-transfer').addEventListener('click', () => openTransfer());
$('#order').addEventListener('change', e => {
  const patch = { libraryOrder: e.target.value };
  if (e.target.value === 'custom' && !state.settings.customOrder) patch.customOrder = [...state.apps].sort(orderBy()).map(a => a.id).join(','); // start from what is shown now
  setNow(patch);
});

// ---------- getting started (first start on a new PC) ----------
// Each step shows whether it is done on this PC, so the guide also works as a checklist later.
function openGuide() {
  const box = el('div');
  modal(el('h2', { text: 'Getting started' }), box, el('div', { class: 'btn-row right' }, el('button', { class: 'primary', onclick: closeModal }, 'Done')));
  live = () => redraw(box, ...guideSteps());
  live();
  onClose = () => { if (!state.settings.guideSeen) { state.settings.guideSeen = true; api.saveSettings({ guideSeen: true }); } }; // Escape or a click outside also counts
}
function guideSteps() {
  const s = state.settings, apps = state.apps, missing = apps.filter(a => a.notInstalled), ready = missing.filter(a => a.installFile && !a.busy && !a.queued);
  const step = (done, title, ...body) => el('div', { class: 'guide-step' + (done ? ' done' : '') },
    el('div', { class: 'guide-mark', text: done ? '✓' : '' }), el('div', {}, el('div', { class: 'guide-title', text: title }), ...body));
  const p = text => el('div', { class: 'muted small', text });
  return [
    p('Do these once on every new PC. After that, installs and updates happen here with one click.'),
    step(true, '1. Install Simbah Launcher', p('Done. It updates itself from now on.')),
    step(state.oneDrive, '2. Sign in to OneDrive',
      p(state.oneDrive ? 'OneDrive found. Your library comes over from your other PCs.' : 'Sign in to OneDrive with the same account as on your other PC, wait until it has synced, then restart the launcher.'),
      state.oneDrive && !s.syncLibrary ? el('button', { class: 'ghost small', onclick: () => { api.saveSettings({ syncLibrary: true }); closeModal(); } }, 'Turn on library sync') : null),
    step(apps.length > 0, '3. Get your apps into the library',
      p(apps.length ? `${apps.length} app${apps.length > 1 ? 's' : ''} in the library.` : 'Your apps appear here by themselves: from your GitHub profile, and from your other PC once OneDrive has synced. Anything else: + Add, or drop its setup on this window.'),
      el('button', { class: 'ghost small', onclick: () => go(openTransfer) }, 'Bring them over with a .json file...')),
    step(apps.length > 0 && !missing.length, '4. Install the apps',
      p(missing.length ? 'Click Install. The setup comes from the app\'s GitHub release and installs without its own windows.' : apps.length ? 'All apps are installed.' : 'Comes after step 3.'),
      ready.length > 1 ? el('button', { class: 'primary small', onclick: async () => { for (const a of ready) await api.installApp(a.id); } }, `Install all ${ready.length}`) : null,
      ...missing.map(a => el('div', { class: 'guide-app' }, el('span', { text: a.name }),
        a.busy ? progressEl(a.busy, a.id) : a.queued ? el('span', { class: 'muted small', text: 'Waiting...' }) : a.installFile ? el('button', { class: 'primary small', onclick: () => api.installApp(a.id) }, 'Install')
          : el('span', { class: 'muted small', text: 'No setup found. Set its "GitHub repo", or drop its setup on this window.' })))),
    step(!!state.github.token, '5. GitHub token (only for private repos)',
      p(state.github.token ? 'Saved on this PC: ' + state.github.token : 'Public repos need nothing. For private ones the launcher needs a read-only token, once on every PC. It is stored encrypted and never synced.'),
      state.github.token ? null : el('button', { class: 'ghost small', onclick: () => go(openToken) }, 'Add the token...')),
    step(apps.some(a => a.receiveSettings || a.sendSettings), '6. Same app settings on both PCs (optional)',
      p('Per app, under its settings: turn on "Sync settings" on the PC that has the right settings, and "Receive settings" on this PC. Passwords and API keys are never synced.')),
  ];
}
$('#btn-guide').addEventListener('click', openGuide);

$('#btn-self-update').addEventListener('click', () => api.updateLauncher());
$('#btn-clean').addEventListener('click', () => api.cleanOld(null));
$('#btn-check').addEventListener('click', async () => {
  const b = $('#btn-check'); b.disabled = true; b.textContent = 'Checking...';
  try {
    const r = await api.checkUpdates();
    b.textContent = r.updates ? `${r.updates} update${r.updates > 1 ? 's' : ''} available` : r.launcher ? 'Launcher update available' : r.unknown ? `Up to date (${r.unknown} without version)` : 'Everything is up to date';
  } catch { b.textContent = 'Check failed. Try again.'; }
  setTimeout(() => { b.disabled = false; b.textContent = 'Check for updates'; }, 4000);
});

// Progress comes many times a second (downloads, checking and copying files): redraw at most 5 times a second,
// a full redraw for every step made the window stop responding.
let renderTimer = 0;
const renderSoon = () => { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 200); };
// Icons come only when they changed (they are large): the ones the window already has are kept.
const icons = new Map();
const takeState = s => { for (const a of s.apps) { if ('icon' in a) icons.set(a.id, a.icon); else a.icon = icons.get(a.id) || ''; } Object.assign(s.settings, Object.fromEntries(unsaved)); state = s; loaded = true; };
api.onState(s => { takeState(s); clearTimeout(renderTimer); renderTimer = 0; render(); });
api.onSelect(id => select(id));
api.onImported(showImported);
api.onProgress((id, p) => {
  if (id === 'launcher') { suLoad = p; return renderSelfUpdate(); }
  if (id === 'new') { const box = $('#new-progress'); box.classList.toggle('hidden', !p); if (p) box.replaceChildren(progressEl(p), p.canStop ? el('button', { class: 'ghost small danger', onclick: () => api.queue('new', 'stop-setup') }, 'Stop setup...') : ''); return; }
  const a = state.apps.find(x => x.id === id);
  if (!a) return;
  const before = a.busy;
  a.busy = p;
  // a bar that starts or ends, or a setup that may be stuck (Stop setup), changes the buttons: a full redraw
  if (!(before && p && !!before.canStop === !!p.canStop && patchProgress(id, p))) renderSoon();
});
api.state().then(s => { takeState(s); render(); if (!state.settings.guideSeen) openGuide(); });
