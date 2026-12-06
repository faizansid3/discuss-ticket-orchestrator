'use strict';
// Live view of the ticket loop. Every fact shown comes from the server snapshot (state.json + events.jsonl).
// Nothing is mocked: a stage is "done" only when the backend's stageIndex is past it. No HTML string injection anywhere:
// all text goes through textContent, so ticket text and gate messages can never inject markup.

const STAGES = ['brainstorm', 'spec', 'build', 'review', 'prove', 'pr', 'merge', 'done'];
const LABEL = { brainstorm: 'Brainstorm', spec: 'Spec', build: 'Build', review: 'Review', prove: 'Prove', pr: 'PR', merge: 'Merge', done: 'Done' };
// Descriptions of what each stage's gate asks for (documentation of the process, not live status).
const GOAL = {
  brainstorm: 'Agree the plan with you', spec: 'Write acceptance criteria and test cases', build: 'Failing test first, then the code',
  review: 'Review the diff before proof', prove: 'Prove every test case in the browser', pr: 'Open the PR with security notes',
  merge: 'Merge only when you say so', done: 'Ticket finished',
};
const PATHS = {
  brainstorm: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  spec: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6',
  build: 'M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12', review: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  prove: 'M9 3h6M10 3v6L5 19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2l-5-10V3M7.5 14h9',
  pr: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  merge: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', done: 'M5 21V4M5 4h12l-2 4 2 4H5', check: 'M5 12l5 5 9-9',
  alert: 'M12 8v5M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  pulse: 'M3 12h4l3-8 4 16 3-8h4', arrow: 'M5 12h14M13 6l6 6-6 6', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
};

function h(tag, cls, text, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  for (const k of kids) if (k) e.append(k);
  return e;
}
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name] ?? PATHS.bolt); s.append(p);
  return s;
}
const $ = (id) => document.getElementById(id);
const time = (iso, sec) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) }) : '');
const dateTime = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-');
function dur(ms) {
  if (ms == null || Number.isNaN(ms) || ms < 0) return '-';
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60), hh = Math.floor(m / 60);
  if (hh) return `${hh}h ${String(m % 60).padStart(2, '0')}m`;
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

// ---- status of one ticket: the single place that decides the words and colours ----
function statusOf(t) {
  if (t.corrupt) return { text: 'State unreadable', tone: 'bad' };
  if (t.stage === 'done') return { text: 'Done', tone: 'ok' };
  if (t.waitingOnYou) return { text: 'Waiting on you', tone: 'warn' };
  if (t.summary.outstanding) return { text: 'Blocked', tone: 'bad' };
  return { text: 'In progress', tone: 'accent' };
}

// ---- persistent shell, built once and patched on every snapshot (so animations are not restarted) ----
const R = {};
let snap = null, selected = null, feedTicket = null, firstPaint = true;
const feedEls = new Map();
let view = null; // 'loading' | 'empty' | 'ticket'

function buildTicketView() {
  const c = $('content'); c.replaceChildren();
  R.badge = h('span', 'badge'); R.title = h('h1', null, ''); R.sub = h('div', 'o-sub');
  R.pct = h('div', 'm-value'); R.barFill = h('i'); R.started = h('div', 'm-value'); R.total = h('div', 'm-value');
  const bar = h('div', 'bar'); bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'Overall progress'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.append(R.barFill); R.bar = bar;
  const overview = h('section', 'card overview', null,
    h('div', 'o-icon', null, icon('layers')),
    h('div', null, null, h('div', 'o-title', null, R.title, R.badge), R.sub),
    h('div', 'o-metrics', null,
      h('div', 'metric', null, h('div', 'm-label', 'Progress'), R.pct, bar),
      h('div', 'metric', null, h('div', 'm-label', 'Started'), R.started),
      h('div', 'metric', null, h('div', 'm-label', 'Duration'), R.total)));
  R.steps = STAGES.map((s) => {
    const node = h('div', 'node', null, icon(s)); const name = h('div', 's-name', LABEL[s]);
    const status = h('div', 's-status'); const t = h('div', 's-time');
    const li = h('li', 'step', null, node, name, status, t);
    return { s, li, node, status, t };
  });
  const ol = h('ol', 'steps'); R.steps.forEach((x) => ol.append(x.li));
  const life = h('section', 'card life', null, ol); life.setAttribute('aria-label', 'Lifecycle');
  R.execIcon = h('div', 'p-icon', null, icon('bolt')); R.execSub = h('div', 'p-sub'); R.execRows = h('div', 'rows');
  const exec = h('section', 'card panel', null, h('div', 'p-head', null, R.execIcon, h('div', null, null, h('h2', 'p-title', 'Current execution'), R.execSub)), R.execRows);
  R.feed = h('ol', 'feed'); R.feedEmpty = h('div', 'empty-note', 'No events recorded for this ticket yet.');
  const feed = h('section', 'card panel', null, h('div', 'p-head', null, h('div', 'p-icon', null, icon('pulse')), h('h2', 'p-title', 'Live activity'), h('span', 'live-tag', 'Streaming', null)), R.feed, R.feedEmpty);
  R.tiles = [['check', 'Stages completed'], ['clock', 'Total duration'], ['bolt', 'Current stage time'], ['user', 'Waiting on you']].map(([ic, lab]) => {
    const val = h('div', 't-val'); return { val, el: h('div', 'card tile', null, h('div', 't-ic', null, icon(ic)), h('div', null, null, val, h('div', 't-lab', lab))) };
  });
  const tiles = h('div', 'tiles'); R.tiles.forEach((x) => tiles.append(x.el));
  c.append(overview, life, h('div', 'grid', null, exec, feed), tiles);
  feedEls.clear(); feedTicket = null; view = 'ticket';
}

function showLoading() { view = 'loading'; const c = $('content'); c.replaceChildren(h('div', 'skel'), h('div', 'skel'), h('div', 'skel')); c.setAttribute('aria-busy', 'true'); }
function showEmpty() {
  view = 'empty'; const c = $('content'); c.removeAttribute('aria-busy');
  const e = h('section', 'card empty', null, h('div', null, null, icon('layers')), h('h2', null, 'No ticket started'), h('p', null, 'Run '), );
  e.lastChild.append(h('code', null, '/ticket QUAL-1234'), document.createTextNode(' in Claude and it will appear here.'));
  c.replaceChildren(e); $('crumb').textContent = 'No ticket';
}

// ---- patching ----
function patchTicket(t) {
  const st = statusOf(t), done = t.stage === 'done';
  $('crumb').textContent = t.ticket;
  R.title.textContent = t.ticket;
  R.badge.className = `badge ${st.tone}`; R.badge.textContent = st.text;
  R.sub.textContent = t.corrupt ? 'state.json cannot be read; the loop will rebuild it from the spec folder.' : `Stage: ${LABEL[t.stage]}${t.hasEvidence ? ' | evidence.html ready' : ''}`;
  const completed = t.corrupt ? 0 : done ? STAGES.length : t.stageIndex;
  const pct = Math.round((completed / STAGES.length) * 100);
  R.pct.textContent = `${pct}%`; R.barFill.style.width = `${pct}%`; R.bar.setAttribute('aria-valuenow', String(pct));
  R.started.textContent = dateTime(t.summary.startedAt);

  R.steps.forEach((x, i) => {
    const isDone = !t.corrupt && (done || i < t.stageIndex), isNow = !t.corrupt && !done && i === t.stageIndex;
    x.li.className = `step${isDone ? ' done' : ''}${isNow ? ' now' : ''}${isNow && t.waitingOnYou ? ' wait' : ''}${isNow && !t.waitingOnYou && t.summary.outstanding ? ' blocked' : ''}`;
    if (isNow) x.li.setAttribute('aria-current', 'step'); else x.li.removeAttribute('aria-current');
    x.node.replaceChildren(icon(isDone ? 'check' : x.s));
    x.status.textContent = isDone ? 'Done' : isNow ? (t.waitingOnYou ? 'Needs your yes' : t.summary.outstanding ? 'Blocked' : 'In progress') : 'Pending';
  });

  // Current execution: completed notes of this stage, what is happening now, what blocks, what is next.
  const rows = [];
  const s = t.summary;
  if (!t.corrupt && !done) {
    const stageEvents = t.events.filter((e) => e.type === 'activity' && e.stage === t.stage);
    const nowSeq = s.nowDoing ? stageEvents.at(-1)?.seq : null;
    for (const e of stageEvents) if (e.seq !== nowSeq) rows.push(row('done', e.text, null, time(e.ts)));
    if (s.nowDoing) rows.push(row('now', s.nowDoing.text, 'Now', time(s.nowDoing.ts)));
    if (s.outstanding) for (const it of s.outstanding.items) rows.push(row('issue', it, 'Outstanding at last check', time(s.outstanding.ts)));
    if (t.waitingOnYou) rows.push(row('wait', `Waiting for your yes: ${LABEL[t.stage].toLowerCase()}`, 'Claude is stopped here until you reply in chat'));
    const next = STAGES[t.stageIndex + 1];
    if (next) rows.push(row('next', `Next: ${LABEL[next]}`, GOAL[next], 'Next'));
    if (t.pendingJira) rows.push(row('wait', `Jira move pending: ${t.pendingJira}`, 'Claude makes this move, then clears it'));
  }
  R.execIcon.replaceChildren(icon(t.stage && !done ? t.stage : 'check'));
  R.execSub.replaceChildren(done ? 'Ticket finished' : t.corrupt ? 'Waiting for a readable state' : (() => { const f = document.createDocumentFragment(); const b = document.createElement('b'); b.textContent = LABEL[t.stage]; f.append(b, ` - ${GOAL[t.stage]}`); return f; })());
  if (!rows.some((r) => r.classList.contains('now') || r.classList.contains('issue') || r.classList.contains('wait')) && !done && !t.corrupt) {
    rows.splice(rows.length - (STAGES[t.stageIndex + 1] ? 1 : 0), 0, h('div', 'empty-note', 'No live note for this stage yet. Claude posts one with "orch note" as it works.'));
  }
  R.execRows.replaceChildren(...rows);

  patchFeed(t);
  tick(t);
}

function row(kind, text, meta, side) {
  const ico = h('span', 'r-ico', null, kind === 'done' ? icon('check') : kind === 'issue' || kind === 'wait' ? icon(kind === 'issue' ? 'alert' : 'user') : null);
  const main = h('div', 'r-main', null, h('div', 'r-text', text), meta ? h('div', 'r-meta', meta) : null);
  return h('div', `row ${kind}`, null, ico, main, side ? h('span', 'r-side', side) : null);
}

function patchFeed(t) {
  if (feedTicket !== t.ticket) { feedEls.clear(); R.feed.replaceChildren(); feedTicket = t.ticket; firstPaint = true; }
  const evs = t.events;
  R.feedEmpty.hidden = evs.length > 0;
  const fresh = [];
  for (const e of evs) {
    if (feedEls.has(e.seq)) continue;
    const body = h('div', 'f-body', null, h('div', 'f-text', e.text));
    if (e.detail?.length) { const ul = h('ul', 'f-detail'); e.detail.slice(0, 4).forEach((d) => ul.append(h('li', null, d))); if (e.detail.length > 4) ul.append(h('li', null, `+${e.detail.length - 4} more`)); body.append(ul); }
    const li = h('li', `f-item ${e.type}${firstPaint ? '' : ' enter'}`, null, h('span', 'f-dot'), h('time', 'f-time', time(e.ts, true)), body);
    li.querySelector('time').dateTime = e.ts;
    feedEls.set(e.seq, li); fresh.push([e.seq, li]);
  }
  // newest first: insert in descending order at the top
  fresh.sort((a, b) => a[0] - b[0]).forEach(([, li]) => R.feed.prepend(li));
  firstPaint = false;
}

// Durations tick locally once a second from recorded timestamps; they stop at doneAt for a finished ticket.
function tick(t) {
  if (!t || view !== 'ticket') return;
  const s = t.summary, end = s.doneAt ? Date.parse(s.doneAt) : Date.now();
  const total = s.startedAt ? end - Date.parse(s.startedAt) : null;
  R.total.textContent = dur(total);
  const cur = s.stageTimes[t.stage];
  const curMs = cur && !t.corrupt && t.stage !== 'done' ? Date.now() - Date.parse(cur.start) : null;
  const completed = t.corrupt ? 0 : t.stage === 'done' ? STAGES.length : t.stageIndex;
  R.tiles[0].val.textContent = `${completed} / ${STAGES.length}`;
  R.tiles[1].val.textContent = dur(total);
  R.tiles[2].val.textContent = curMs == null ? '-' : dur(curMs);
  R.tiles[3].val.textContent = t.waitingOnYou ? LABEL[t.waitingOnYou] : 'Nothing';
  R.steps.forEach((x) => {
    const tm = s.stageTimes[x.s];
    x.t.textContent = !tm ? '' : tm.end ? dur(Date.parse(tm.end) - Date.parse(tm.start)) : t.stage === x.s ? dur(Date.now() - Date.parse(tm.start)) : '';
  });
}

// ---- sidebar ----
function patchList() {
  const nav = $('tickets'); nav.replaceChildren();
  for (const t of snap.tickets) {
    const st = statusOf(t);
    const b = h('button', 't-item', null, h('span', 't-key', t.ticket), h('span', `chip ${st.tone}`, t.corrupt ? 'error' : t.stage === 'done' ? 'done' : LABEL[t.stage]));
    b.type = 'button'; b.setAttribute('aria-current', String(t.ticket === selected));
    b.onclick = () => { location.hash = t.ticket; };
    nav.append(b);
  }
}

function render() {
  if (!snap) return;
  if (!snap.tickets.length) { if (view !== 'empty') showEmpty(); patchList(); return; }
  const want = (location.hash || '').slice(1);
  selected = snap.tickets.some((t) => t.ticket === want) ? want : snap.active && snap.tickets.some((t) => t.ticket === snap.active) ? snap.active : snap.tickets[0].ticket;
  if (view !== 'ticket') { buildTicketView(); $('content').removeAttribute('aria-busy'); }
  patchList();
  patchTicket(snap.tickets.find((t) => t.ticket === selected));
}

// ---- connection ----
function setConn(on, text) {
  $('livePill').className = `pill ${on ? 'on' : 'off'}`; $('liveText').textContent = on ? 'Live' : text;
  $('sideFoot').className = `side-foot ${on ? 'on' : 'off'}`; $('footText').textContent = on ? 'Server online' : text;
  const b = $('banner');
  if (on) b.hidden = true; else { b.hidden = false; b.textContent = snap ? 'Connection lost. Showing the last known state; retrying...' : 'Cannot reach the pipeline server. Is "node orchestrator/ui/server.mjs" running? Retrying...'; }
}
function connect() {
  const es = new EventSource('/events');
  es.onopen = () => setConn(true);
  es.onerror = () => setConn(false, 'Reconnecting'); // EventSource retries by itself
  es.onmessage = (m) => { try { snap = JSON.parse(m.data); } catch { return; } setConn(true); render(); };
}

$('brandMark').append(icon('bolt'));
window.addEventListener('hashchange', render);
setInterval(() => { if (snap && view === 'ticket') tick(snap.tickets.find((t) => t.ticket === selected)); }, 1000);
showLoading();
connect();
