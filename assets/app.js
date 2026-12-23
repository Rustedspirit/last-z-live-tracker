/* Last Z live tracker — Ranking, Changes, Members, Member profile & history.
   Reads the JSON files that scripts/pull.py writes into data/. */
(() => {
  'use strict';

  const STATS = [
    ['power', 'Power'], ['kills', 'Kills'], ['hero', 'Hero power'], ['build', 'Buildings'], ['research', 'Research'],
    ['troops', 'Troops'], ['vehicle', 'Vehicles'], ['hq', 'HQ level'], ['lost', 'Troops lost'], ['won', 'Battles won'],
    ['blost', 'Battles lost'], ['vip', 'VIP level'], ['likes', 'Likes'], ['scouts', 'Scouts sent'], ['max_power', 'Peak power']
  ];
  const LABEL = Object.fromEntries(STATS);
  const COLORS = { power: '#2F6FED', kills: '#B42318', hero: '#1F3B7A', build: '#7FA6F5', research: '#2E9C8A', troops: '#E3A92B',
    vehicle: '#9AA5B5', hq: '#7A5AF8', lost: '#6B7280', won: '#0B7A43', blost: '#C2410C', vip: '#B7791F', likes: '#DB2777', scouts: '#0891B2', max_power: '#2F6FED' };
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const app = document.getElementById('app');
  const S = { cfg: null, index: { days: [] }, latest: null, snaps: {}, hist: {} };
  const UI = {
    rank: { stat: 'power', asOf: 'live', since: null },
    ch: { mode: 'week', stat: 'all', week: '', day: '', from: '', to: '', sort: '' },
    mem: { sort: 'rank', q: '' },
    prof: { tab: 'overview', cat: 'all' }
  };

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  function fmt(v) {
    v = num(v); if (v === null) return '—';
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (a >= 1e4) return (v / 1e3).toFixed(1) + 'K';
    return v.toLocaleString('en-US');
  }
  const full = v => num(v) === null ? '—' : v.toLocaleString('en-US');
  function sfmt(v) { v = num(v); if (v === null) return '—'; if (v === 0) return '0'; return (v > 0 ? '+' : '−') + fmt(Math.abs(v)); }
  const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
  function initials(n) {
    const w = String(n || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return String(n || '?').slice(0, 2).toUpperCase();
    return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase();
  }
  const d2 = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const iso = d => d.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = d2(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const dayName = s => DAYS[d2(s).getUTCDay()];
  const nice = s => { const d = d2(s); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
  const monday = s => { const d = d2(s); const k = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - k); return iso(d); };
  function ago(t) {
    if (!t) return '';
    const s = (Date.now() - new Date(typeof t === 'number' ? t * 1000 : t).getTime()) / 1000;
    if (s < 90) return 'just now'; if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago'; return Math.round(s / 86400) + 'd ago';
  }
  let ME = ''; try { ME = localStorage.getItem('lzt_me') || ''; } catch (e) {}
  const isMe = uid => !!ME && String(uid) === ME;
  const setMe = uid => { ME = uid || ''; try { uid ? localStorage.setItem('lzt_me', uid) : localStorage.removeItem('lzt_me'); } catch (e) {} };
  const PAL = [['#DBEAFE','#1E40AF'],['#FCE7F3','#9D174D'],['#DCFCE7','#166534'],['#FEF3C7','#92400E'],['#EDE9FE','#5B21B6'],['#CFFAFE','#155E75'],['#FFE4E6','#9F1239'],['#E0E7FF','#3730A3'],['#FFEDD5','#9A3412'],['#D1FAE5','#065F46']];
  const avc = n => { let h = 0; for (const c of String(n)) h = (h * 31 + c.codePointAt(0)) >>> 0; const [b, f] = PAL[h % PAL.length]; return `background:${b};color:${f};border-color:${b}`; };
  const av = (n, cls = 'av') => `<span class="${cls}" style="${avc(n)}">${esc(initials(n))}</span>`;
  const credit = () => `<section class="credit"><div><b>Want to see more?</b><p>Live world map, State vs State attendance and every state, all on Last Z Radar. All data here comes from them.</p></div>
    <div class="credit-btns"><a class="btn" href="https://lastzradar.com/map?server=273" target="_blank" rel="noopener">World map ↗</a><a class="btn" href="https://lastzradar.com/svs" target="_blank" rel="noopener">SvS ↗</a><a class="btn alt" href="https://lastzradar.com/" target="_blank" rel="noopener">Visit Last Z Radar ↗</a></div></section>`;
  function countUp(root) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.querySelectorAll('[data-count]').forEach(el => {
      const end = Number(el.dataset.count); if (!isFinite(end)) return;
      const t0 = performance.now(), dur = 700;
      const tick = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(Math.round(end * e)); if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
  }

  async function getJSON(url, fresh) {
    const r = await fetch(url + (fresh ? '?t=' + Date.now() : ''), { cache: fresh ? 'no-store' : 'default' });
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r.json();
  }
  async function snap(day) {
    if (day === 'live') return S.latest;
    if (!S.snaps[day]) S.snaps[day] = getJSON('data/snapshots/' + day + '.json').catch(() => null);
    return S.snaps[day];
  }
  async function hist(uid) {
    if (!S.hist[uid]) S.hist[uid] = getJSON('data/members/' + uid + '.json', true).catch(() => ({ entries: [] }));
    return S.hist[uid];
  }
  const byUid = sn => Object.fromEntries(((sn && sn.members) || []).map(m => [String(m.uid), m]));
  const days = () => S.index.days || [];

  // ---------- layout ----------
  function chips(list, cur, attr) {
    return `<div class="chips">${list.map(([id, label, n]) =>
      `<button class="chip${id === cur ? ' on' : ''}" style="--c:${COLORS[id] || '#2F6FED'}" data-${attr}="${id}">${esc(label)}${n != null ? ` <span class="n">${n}</span>` : ''}</button>`).join('')}</div>`;
  }
  function seg(list, cur, attr) {
    return `<div class="seg">${list.map(([id, label]) => `<button class="${id === cur ? 'on' : ''}" data-${attr}="${id}">${label}</button>`).join('')}</div>`;
  }
  function empty(msg) {
    return `<div class="card empty"><p><b>No data yet.</b></p><p class="muted">${msg || 'The first pull runs automatically just after the daily reset (02:05 UTC). You can also start one from the Actions tab on GitHub.'}</p></div>`;
  }

  // ---------- Ranking ----------
  async function renderRanking() {
    const u = UI.rank;
    if (!S.latest) { app.innerHTML = `<h1>Ranking</h1>${empty()}`; return; }
    const ds = days();
    if (u.since == null) u.since = ds.length > 1 ? ds[Math.max(0, ds.length - 8)] : '';
    const cur = await snap(u.asOf), base = u.since ? await snap(u.since) : null;
    const bm = byUid(base);
    const rows = ((cur && cur.members) || []).map(m => ({ m, v: num(m[u.stat]), d: bm[m.uid] && num(m[u.stat]) !== null && num(bm[m.uid][u.stat]) !== null ? m[u.stat] - bm[m.uid][u.stat] : null }))
      .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity));
    const meRow = rows.findIndex(r => isMe(r.m.uid));
    const show = rows.slice(0, 100);
    const asOpts = [['live', 'Latest (' + ago(S.latest.taken_at) + ')']].concat(ds.slice().reverse().map(d => [d, nice(d)]));
    const sinceOpts = [['', 'No comparison']].concat(ds.slice().reverse().map(d => [d, nice(d)]));
    const top = Math.max(1, ...rows.map(r => Math.abs(r.v || 0)));
    const row = (r, i) => {
      const g = i < 3 ? ' g' + (i + 1) : isMe(r.m.uid) ? ' me' : '';
      const sub = [r.m.office, 'R' + (r.m.rank || '?'), 'HQ ' + (r.m.hq ?? '?')].filter(Boolean).join(' · ');
      const dl = r.d === null ? '' : `<span class="dl ${cls(r.d)}">${r.d > 0 ? '▲ ' : r.d < 0 ? '▼ ' : ''}${r.d === 0 ? 'no change' : sfmt(r.d)}</span>`;
      return `<a class="row anim${g}" style="--i:${Math.min(i, 20)}" href="#m/${r.m.uid}"><span class="medal">${i + 1}</span>
        <span class="who">${av(r.m.name)}<span style="min-width:0;flex:1"><span class="nm">${esc(r.m.name)}</span><span class="ds">${esc(sub)}${isMe(r.m.uid) ? ' · You' : ''}</span><span class="rbar"><i style="width:${((Math.abs(r.v || 0)) * 100 / top).toFixed(1)}%;background:${COLORS[u.stat]}"></i></span></span></span>
        <span class="val"><b>${u.stat === 'hq' || u.stat === 'vip' ? full(r.v) : fmt(r.v)}</b>${dl}</span></a>`;
    };
    app.innerHTML = `<h1 class="pt"><span class="pt-ico" style="background:#FDE68A"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#92400E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg></span>Ranking</h1><p class="sub">${esc(S.cfg.title)} · ${rows.length} members · highest first</p>
      ${chips(STATS, u.stat, 'rstat')}
      <div class="grid2 mt">
        <label class="field">As of<select id="asOf">${asOpts.map(([v, l]) => `<option value="${v}"${v === u.asOf ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">Change since<select id="since">${sinceOpts.map(([v, l]) => `<option value="${v}"${v === u.since ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="rk-head"><span>RANK</span><span>COMMANDER</span><span>${esc(LABEL[u.stat].toUpperCase())}</span></div>
      <div class="rk">${show.map(row).join('')}${meRow >= 100 ? `<p class="muted" style="text-align:center">· · ·</p>${row(rows[meRow], meRow)}` : ''}</div>${credit()}`;
    app.querySelectorAll('[data-rstat]').forEach(b => b.onclick = () => { u.stat = b.dataset.rstat; renderRanking(); });
    app.querySelector('#asOf').onchange = e => { u.asOf = e.target.value; renderRanking(); };
    app.querySelector('#since').onchange = e => { u.since = e.target.value; renderRanking(); };
  }

  // ---------- Changes ----------
  // A game day D starts at the snapshot for D and ends at the snapshot for D+1
  // (or the latest pull, for the day in progress).
  async function dayEnds(d) {
    const ds = days();
    const start = ds.includes(d) ? await snap(d) : null;
    const next = addDays(d, 1);
    const end = ds.includes(next) ? await snap(next) : (S.latest && S.latest.day === d ? S.latest : null);
    return { start, end };
  }
  async function renderChanges() {
    const u = UI.ch;
    if (!S.latest) { app.innerHTML = `<h1>Changes</h1>${empty()}`; return; }
    const ds = days();
    const first = ds[0] || S.latest.day, last = S.latest.day;
    if (!u.day) u.day = last; if (!u.from) u.from = first; if (!u.to) u.to = last;
    const weeks = []; for (let w = monday(last); w >= monday(first); w = addDays(w, -7)) weeks.push(w);
    if (!u.week) u.week = weeks[0];
    let a, b;
    if (u.mode === 'week') { a = u.week; b = addDays(u.week, 6); }
    else if (u.mode === 'day') { a = b = u.day; }
    else { a = u.from <= u.to ? u.from : u.to; b = u.from <= u.to ? u.to : u.from; }
    if (b > last) b = last;
    const span = []; for (let d = a; d <= b; d = addDays(d, 1)) span.push(d);
    const perDay = {};
    for (const d of span) { const { start, end } = await dayEnds(d); perDay[d] = { s: byUid(start), e: byUid(end), ok: !!(start && end) }; }
    const aa = ds.find(d => d >= a && d <= b);
    const startSnap = aa ? byUid(await snap(aa)) : null;
    const endD = addDays(b, 1);
    const endSnap = ds.includes(endD) ? byUid(await snap(endD)) : (S.latest.day === b || b === last ? byUid(S.latest) : null);
    const diff = (x, y, k) => x && y && num(x[k]) !== null && num(y[k]) !== null ? y[k] - x[k] : null;
    const single = u.stat !== 'all';
    const cols = !single ? STATS.map(([k, l]) => ({ key: k, label: l.toUpperCase() }))
      : (span.length === 1 ? [{ key: 'tot', label: (dayName(a) + ' ' + d2(a).getUTCDate()).toUpperCase() }]
        : span.map(d => ({ key: 'd:' + d, label: dayName(d).toUpperCase() + ' ' + d2(d).getUTCDate() })).concat([{ key: 'tot', label: u.mode === 'week' ? 'WEEK' : 'TOTAL' }]));
    const sortKey = cols.some(c => c.key === u.sort) ? u.sort : (single ? 'tot' : 'kills');
    const members = (S.latest.members || []);
    const val = (m, key) => {
      if (!single) return diff(startSnap && startSnap[m.uid], endSnap && endSnap[m.uid], key);
      if (key === 'tot') return diff(startSnap && startSnap[m.uid], endSnap && endSnap[m.uid], u.stat);
      const p = perDay[key.slice(2)]; return p && p.ok ? diff(p.s[m.uid], p.e[m.uid], u.stat) : null;
    };
    const rows = members.map(m => ({ m, c: Object.fromEntries(cols.map(c => [c.key, val(m, c.key)])) }))
      .sort((x, y) => (y.c[sortKey] ?? -Infinity) - (x.c[sortKey] ?? -Infinity));
    const noData = !startSnap || !endSnap;
    const colMax = Object.fromEntries(cols.map(c => [c.key, Math.max(1, ...rows.map(r => Math.abs(r.c[c.key] || 0)))]));
    const heat = (v, k) => { if (!v) return ''; const a = (0.08 + 0.32 * Math.abs(v) / colMax[k]).toFixed(2); return v > 0 ? `background:rgba(16,185,129,${a})` : `background:rgba(239,68,68,${a})`; };
    const when = (aa && aa !== a ? 'since ' : '') + (a === b ? nice(aa || a) : `${nice(aa || a)} – ${nice(b)}`);
    const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`).join('');
    app.innerHTML = `<h1 class="pt"><span class="pt-ico" style="background:#BBF7D0"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#166534" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg></span>Changes</h1><p class="sub">Each day runs reset to reset (02:00 UTC)</p>
      ${seg([['week', 'Week'], ['day', 'Day'], ['range', 'Date range']], u.mode, 'mode')}
      <div class="mt">${u.mode === 'week' ? `<label class="field">Week<select id="wk">${opt(weeks.map(w => [w, nice(w) + ' – ' + nice(addDays(w, 6))]), u.week)}</select></label>`
        : u.mode === 'day' ? `<label class="field">Day<input type="date" id="dy" min="${first}" max="${last}" value="${u.day}"></label>`
        : `<div class="grid2"><label class="field">From<input type="date" id="fr" min="${first}" max="${last}" value="${u.from}"></label><label class="field">To<input type="date" id="to" min="${first}" max="${last}" value="${u.to}"></label></div>`}</div>
      <div class="mt">${chips([['all', 'All stats']].concat(STATS), u.stat, 'cstat')}</div>
      <p class="sub" style="margin-top:6px">Ranked by <b>${esc(single ? LABEL[u.stat] : LABEL[sortKey])}</b>${single && sortKey !== 'tot' ? ' on ' + esc(cols.find(c => c.key === sortKey).label) : ''}, ${esc(when)}, highest first. Tap a column to rank by it.</p>
      ${noData ? `<div class="card empty"><p class="muted">Not enough snapshots for ${esc(when)} yet. Changes need a pull at the start and end of the period.</p></div>` : `
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th class="sticky" scope="col">MEMBER</th>${cols.map(c => `<th scope="col"><button class="colbtn${c.key === sortKey ? ' on' : ''}" data-col="${c.key}">${esc(c.label)}${c.key === sortKey ? ' ↓' : ''}</button></th>`).join('')}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="anim" style="--i:${Math.min(i, 20)}"><th class="sticky" scope="row"><a href="#m/${r.m.uid}"><span class="pos${i < 3 ? ' p' + (i + 1) : ''}">${i + 1}</span><span class="tn">${esc(r.m.name)}</span></a></th>${cols.map(c => { const v = r.c[c.key]; return `<td class="${cls(v)}${c.key === sortKey ? ' on' : ''}" style="${heat(v, c.key)}">${sfmt(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`}${credit()}`;
    app.querySelectorAll('[data-mode]').forEach(x => x.onclick = () => { u.mode = x.dataset.mode; u.sort = ''; renderChanges(); });
    app.querySelectorAll('[data-cstat]').forEach(x => x.onclick = () => { u.stat = x.dataset.cstat; u.sort = ''; renderChanges(); });
    app.querySelectorAll('[data-col]').forEach(x => x.onclick = () => { u.sort = x.dataset.col; renderChanges(); });
    const on = (id, k) => { const el = app.querySelector(id); if (el) el.onchange = e => { if (e.target.value) { u[k] = e.target.value; renderChanges(); } }; };
    on('#wk', 'week'); on('#dy', 'day'); on('#fr', 'from'); on('#to', 'to');
  }

  // ---------- Members ----------
  function renderMembers() {
    const u = UI.mem;
    if (!S.latest) { app.innerHTML = `<h1>Members</h1>${empty()}`; return; }
    const A = S.latest.alliance || {};
    const all = S.latest.members || [];
    const leaders = all.filter(m => m.office || (m.rank || 0) >= 4).sort((a, b) => (b.rank || 0) - (a.rank || 0) || (b.office ? 1 : 0) - (a.office ? 1 : 0) || (b.power || 0) - (a.power || 0));
    const sorters = { rank: (a, b) => (b.rank || 0) - (a.rank || 0) || (b.power || 0) - (a.power || 0), power: (a, b) => (b.power || 0) - (a.power || 0),
      kills: (a, b) => (b.kills || 0) - (a.kills || 0), hq: (a, b) => (b.hq || 0) - (a.hq || 0) || (b.power || 0) - (a.power || 0) };
    const q = u.q.trim().toLowerCase();
    const list = all.slice().sort(sorters[u.sort]).map((m, i) => ({ m, i })).filter(x => !q || String(x.m.name).toLowerCase().includes(q));
    app.innerHTML = `<div class="card ally">
        <svg width="52" height="60" viewBox="0 0 84 96" aria-hidden="true"><path d="M42 4 L78 16 V48 C78 70 62 84 42 92 C22 84 6 70 6 48 V16 Z" fill="#1F3B7A"/><path d="M42 14 L68 23 V48 C68 64 57 75 42 81 C27 75 16 64 16 48 V23 Z" fill="#2F6FED"/><text x="42" y="57" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="19" fill="#fff">${esc((A.tag || S.cfg.tag).slice(0, 4))}</text></svg>
        <div style="min-width:0"><h1 style="font-size:20px">[${esc(A.tag || S.cfg.tag)}] ${esc(A.name || '')}</h1>
        <p class="sub" style="margin:0">${fmt(A.power)} power · State ${esc(A.server || S.cfg.state)}<br>${A.member_count ?? all.length} / ${A.max_members ?? 100} members</p>
        <div class="credit-btns" style="margin-top:10px"><a class="btn sm" href="https://lastzradar.com/map?server=273" target="_blank" rel="noopener">World map ↗</a><a class="btn sm" href="https://lastzradar.com/svs" target="_blank" rel="noopener">SvS ↗</a></div></div></div>
      <h2 class="sec">Leadership</h2>
      <div class="lead">${leaders.map((m, i) => `<a class="anim ${m.rank === 5 ? 'r5' : ''}" style="--i:${i}" href="#m/${m.uid}">${av(m.name)}<span style="min-width:0"><span class="t">${esc(m.office || 'R' + m.rank)}${m.rank === 5 && m.office ? ' · R5' : ''}</span><span class="nm">${esc(m.name)}</span></span></a>`).join('')}</div>
      <h2 class="sec">Members <span class="muted">${all.length}</span></h2>
      <label class="search"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5B6576" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="q" placeholder="Search member…" aria-label="Search member" value="${esc(u.q)}"></label>
      ${chips([['rank', 'Rank'], ['power', 'Power'], ['kills', 'Kills'], ['hq', 'HQ']], u.sort, 'msort')}
      <div class="card mlist">${list.map(({ m, i }, j) => `<a href="#m/${m.uid}" class="anim${isMe(m.uid) ? ' me' : ''}" style="--i:${Math.min(j, 20)}"><span class="i">${i + 1}</span>${av(m.name)}
        <span style="min-width:0"><span class="nm">${esc(m.name)}</span><span class="meta"><span class="badge r${m.rank}">R${m.rank ?? '?'}</span>${esc([m.office, 'HQ ' + (m.hq ?? '?'), isMe(m.uid) ? 'You' : ''].filter(Boolean).join(' · '))}</span></span>
        <b style="font-variant-numeric:tabular-nums">${u.sort === 'kills' ? fmt(m.kills) : fmt(m.power)}</b></a>`).join('') || '<p class="muted pad" style="text-align:center">No match</p>'}</div>${credit()}`;
    app.querySelectorAll('[data-msort]').forEach(b => b.onclick = () => { u.sort = b.dataset.msort; renderMembers(); });
    const qi = app.querySelector('#q');
    qi.oninput = e => { u.q = e.target.value; const p = qi.selectionStart; renderMembers(); const n = app.querySelector('#q'); n.focus(); n.setSelectionRange(p, p); };
  }

  // ---------- Member profile ----------
  async function renderMember(uid) {
    const u = UI.prof;
    if (!S.latest) { app.innerHTML = empty(); return; }
    const m = (S.latest.members || []).find(x => String(x.uid) === String(uid));
    const h = await hist(uid);
    if (!m && !(h.entries || []).length) { app.innerHTML = `<a class="back" href="#members">← Members</a>${empty('This member is not in the alliance data.')}`; return; }
    const cur = m || h.entries[h.entries.length - 1];
    const all = S.latest.members || [];
    const rankIn = k => { const v = num(cur[k]); if (v === null) return null; return 1 + all.filter(x => num(x[k]) !== null && x[k] > v).length; };
    const pill = (k) => { const r = rankIn(k); return r ? `<span class="pill${r <= 3 ? ' gold' : ''}">#${r} in alliance</span>` : ''; };
    const head = `<a class="back" href="#members">← Members</a>
      <div class="card hero"><div class="bigav" style="${avc(cur.name)}">${esc(initials(cur.name))}</div><h1>${esc(cur.name)}</h1>
      <p class="sub" style="margin:2px 0 0">${esc(['R' + (cur.rank ?? '?'), cur.office, cur.country].filter(Boolean).join(' · '))}${m ? '' : ' · <b>left the alliance</b>'}</p>
      <p class="sub" style="margin:2px 0 14px">Updated ${ago(S.latest.taken_at)}${m && m.previous_names && m.previous_names.length ? ' · was ' + esc(m.previous_names.map(p => p.name || p).join(', ')) : ''}</p>
      ${seg([['overview', 'Overview'], ['history', 'History']], u.tab, 'ptab')}
      <button class="meb" id="meb">${isMe(uid) ? '✓ This is me · undo' : 'This is me'}</button></div>`;
    let body = '';
    if (u.tab === 'overview') {
      const pb = [['build', 'Buildings', '#2F6FED'], ['research', 'Research', '#7FA6F5'], ['troops', 'Troops', '#E3A92B'], ['hero', 'Heroes', '#1F3B7A'], ['vehicle', 'Vehicles', '#9AA5B5']];
      const tot = pb.reduce((s, [k]) => s + (num(cur[k]) || 0), 0) || 1;
      const sq = (m && m.squads) || [];
      const won = num(cur.won), lost = num(cur.blost);
      body = `<div class="tiles mt">
        <div class="card tile" style="--c:${COLORS.power}"><div class="l">Power</div><div class="v" data-count="${cur.power}">${fmt(cur.power)}</div><div class="s">${full(cur.power)}</div>${pill('power')}</div>
        <div class="card tile" style="--c:${COLORS.kills}"><div class="l">Kills</div><div class="v" data-count="${cur.kills}">${fmt(cur.kills)}</div><div class="s">${full(cur.kills)}</div>${pill('kills')}</div>
        <div class="card tile" style="--c:${COLORS.hero}"><div class="l">Hero power</div><div class="v" data-count="${cur.hero}">${fmt(cur.hero)}</div><div class="s">${m && m.top_hero ? 'Top hero ' + esc(m.top_hero.name) + ' · ' + fmt(m.top_hero.power) : '&nbsp;'}</div>${pill('hero')}</div>
        <div class="card tile" style="--c:${COLORS.hq}"><div class="l">HQ level</div><div class="v">${cur.hq ?? '—'}</div><div class="s">VIP ${cur.vip ?? '—'}</div>${pill('hq')}</div></div>
        <div class="card kv mt">
          <div><span>Peak power</span><b>${full(cur.max_power)}</b></div>
          <div><span>Battles won</span><b>${full(won)}${won !== null && lost !== null && won + lost > 0 ? ` <span class="up">(${Math.round(won * 100 / (won + lost))}%)</span>` : ''}</b></div>
          <div><span>Battles lost</span><b>${full(lost)}</b></div>
          <div><span>Troops lost</span><b>${full(cur.lost)}</b></div>
          <div><span>Scouts sent</span><b>${full(cur.scouts)}</b></div>
          <div><span>Likes</span><b>${full(cur.likes)}</b></div>
          ${m && m.x != null ? `<div><span>Coordinates</span><b>X ${m.x} · Y ${m.y}</b></div>` : ''}
          ${m && m.shield ? `<div><span>Shield</span><b>${m.shield.active ? 'Active' : 'None'}</b></div>` : ''}
          ${m && m.playing_since ? `<div><span>Playing since</span><b>${new Date(m.playing_since * 1000).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>` : ''}
          ${m && m.joined_at ? `<div><span>In alliance since</span><b>${new Date(m.joined_at * 1000).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>` : ''}
          ${m && m.seen_on_map_at ? `<div><span>Last seen on map</span><b>${ago(m.seen_on_map_at)}</b></div>` : ''}
        </div>
        <h2 class="sec">Power breakdown</h2>
        <div class="card" style="padding:16px 14px"><div class="bar">${pb.map(([k, , c]) => `<div style="width:${((num(cur[k]) || 0) * 100 / tot).toFixed(1)}%;background:${c}"></div>`).join('')}</div>
        <div class="legend">${pb.map(([k, l, c]) => `<div><i style="background:${c}"></i><span>${l}</span><b>${fmt(cur[k])}</b></div>`).join('')}</div></div>
        ${sq.length ? `<h2 class="sec">Squads</h2><div style="display:flex;flex-direction:column;gap:8px">${sq.map((s, i) => `<div class="card squad${s.strongest ? ' best' : ''}"><span><b>Squad ${i + 1}</b>${s.strongest ? ' <span style="color:#2F6FED;font-size:12px;font-weight:700">★ Strongest</span>' : ''}<br><small>${esc((s.heroes || []).map(h => h.name + (h.level ? ' ' + h.level : '')).join(', '))}</small>${s.troop_types && s.troop_types.length ? `<br><small>${esc(s.troop_types.map(t => `${t.count} ${t.name} T${t.tier}`).join(', '))}</small>` : ''}</span><b>${fmt(s.power)}</b></div>`).join('')}</div>` : ''}`;
    } else {
      const E = (h.entries || []).slice();
      if (m && E.length && S.latest.day === E[E.length - 1].day && S.latest.taken_at) E.push({ ...m, day: 'live', live: true });
      const keys = STATS.map(s => s[0]).filter(k => k !== 'max_power');
      const events = [];
      for (let i = E.length - 1; i > 0; i--) {
        const a = E[i - 1], b = E[i];
        const items = keys.map(k => ({ k, a: num(a[k]), b: num(b[k]) })).filter(x => x.a !== null && x.b !== null && x.a !== x.b);
        if (a.name && b.name && a.name !== b.name) items.unshift({ k: 'name', a: a.name, b: b.name });
        if (items.length) events.push({ when: b.live ? 'Today so far' : nice(b.day), sub: b.live ? ago(S.latest.taken_at) : 'since ' + nice(a.day), items });
      }
      const counts = { all: events.length };
      events.forEach(e => e.items.forEach(x => counts[x.k] = (counts[x.k] || 0) + 1));
      const cats = [['all', 'All changes', counts.all]].concat(STATS.filter(([k]) => counts[k]).map(([k, l]) => [k, l, counts[k]]));
      if (counts.name) cats.push(['name', 'Name', counts.name]);
      const shown = events.map(e => ({ ...e, items: e.items.filter(x => u.cat === 'all' || x.k === u.cat) })).filter(e => e.items.length);
      const firstE = (h.entries || [])[0], lastE = m || E[E.length - 1];
      const pch = firstE && lastE && num(firstE.power) !== null ? lastE.power - firstE.power : null;
      body = `<div class="stat3 mt"><div class="card"><b>${(h.entries || []).length}</b><span>SNAPSHOTS</span></div>
        <div class="card"><b>${firstE ? nice(firstE.day).replace(/^\w+ /, '') : '—'}</b><span>TRACKED SINCE</span></div>
        <div class="card"><b class="${cls(pch)}">${sfmt(pch)}</b><span>POWER CHANGE</span></div></div>
        <div class="mt">${chips(cats, u.cat, 'pcat')}</div>
        ${shown.length ? `<div class="mt">${shown.map(e => `<div class="tl"><div class="rail"><span class="dot"></span><span class="ln"></span></div><div class="body">
          <div><b style="font-size:15px">${esc(e.when)}</b> <span class="muted" style="font-size:12px">${esc(e.sub)}</span></div>
          <div class="card" style="margin-top:8px;padding:4px 12px">${e.items.map(x => x.k === 'name'
            ? `<div class="ev"><span class="k"><i style="background:#7A5AF8"></i>Name changed</span><b></b><small>${esc(x.a)} → ${esc(x.b)}</small><span></span></div>`
            : `<div class="ev"><span class="k"><i style="background:${COLORS[x.k]}"></i>${esc(LABEL[x.k])}</span><b class="${cls(x.b - x.a)}">${sfmt(x.b - x.a)}</b><small>${fmt(x.a)} → ${fmt(x.b)}</small><span></span></div>`).join('')}</div></div></div>`).join('')}</div>`
          : `<div class="card empty mt"><p class="muted">No changes recorded yet. History builds up with each daily pull.</p></div>`}`;
    }
    app.innerHTML = head + body + credit();
    countUp(app);
    const mb = app.querySelector('#meb'); if (mb) mb.onclick = () => { setMe(isMe(uid) ? '' : String(uid)); renderMember(uid); };
    app.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => { u.tab = b.dataset.ptab; renderMember(uid); });
    app.querySelectorAll('[data-pcat]').forEach(b => b.onclick = () => { u.cat = b.dataset.pcat; renderMember(uid); });
  }

  // ---------- State ----------
  function renderState() {
    if (!S.latest) { app.innerHTML = `<h1>State</h1>${empty()}`; return; }
    const A = S.latest.alliance || {}, st = A.server || S.cfg.state;
    const ar = A.ranks || [];
    const boards = {};
    (S.latest.members || []).forEach(m => (m.state_ranks || []).forEach(r => {
      if (!r || !r.pos) return; (boards[r.board] = boards[r.board] || { label: r.label || r.board, rows: [] }).rows.push({ m, pos: r.pos, value: r.value });
    }));
    const bl = Object.values(boards).map(b => ({ ...b, rows: b.rows.sort((x, y) => x.pos - y.pos).slice(0, 10) }));
    const tint = ['#2F6FED', '#B42318', '#7A5AF8', '#0B7A43', '#E3A92B'];
    app.innerHTML = `<h1 class="pt"><span class="pt-ico" style="background:#C7D2FE"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#3730A3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6"/></svg></span>State #${esc(st)}</h1>
      <p class="sub">How ${esc(S.cfg.title)} and its members stand in the state</p>
      <div class="tiles">${ar.map((r, i) => `<div class="card tile anim" style="--i:${i};--c:${tint[i % tint.length]}"><div class="l">${esc(r.label)}</div><div class="v">#${r.pos}</div><div class="s">${fmt(r.value)} in State ${esc(st)}</div></div>`).join('')}
        <div class="card tile anim" style="--i:${ar.length};--c:#0B7A43"><div class="l">Members</div><div class="v">${A.member_count ?? '—'}</div><div class="s">of ${A.max_members ?? 100}</div></div></div>
      ${bl.length ? bl.map(b => `<h2 class="sec">Our members · ${esc(b.label)} in state</h2>
        <div class="card mlist">${b.rows.map((r, j) => `<a class="anim" style="--i:${j}" href="#m/${r.m.uid}"><span class="i">#${r.pos}</span>${av(r.m.name)}<span style="min-width:0"><span class="nm">${esc(r.m.name)}</span><span class="meta">${esc(['R' + (r.m.rank ?? '?'), r.m.office].filter(Boolean).join(' · '))}</span></span><b style="font-variant-numeric:tabular-nums">${fmt(r.value)}</b></a>`).join('')}</div>`).join('')
        : `<div class="card empty mt"><p class="muted">Members' state rankings appear after the next daily pull.</p></div>`}
      <section class="credit" style="margin-top:20px"><div><b>President, court and the full state picture</b><p>The President, court officials, commander count, HQ spread and state-wide rankings live on Last Z Radar's state page. They aren't part of their API, so open them there.</p></div>
        <div class="credit-btns"><a class="btn alt" href="https://lastzradar.com/state?server=${encodeURIComponent(st)}" target="_blank" rel="noopener">State #${esc(st)} on Last Z Radar ↗</a><a class="btn" href="https://lastzradar.com/map?server=${encodeURIComponent(st)}" target="_blank" rel="noopener">Live map ↗</a><a class="btn" href="https://lastzradar.com/svs" target="_blank" rel="noopener">SvS ↗</a></div></section>`;
  }

  // ---------- router ----------
  let lastUid = null;
  async function route() {
    const hsh = location.hash.replace(/^#/, '') || 'ranking';
    const [r, arg] = hsh.split('/');
    document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.dataset.r === (r === 'm' ? 'members' : r)));
    if (r === 'm' && arg !== lastUid) { UI.prof.tab = 'overview'; UI.prof.cat = 'all'; lastUid = arg; }
    try {
      if (r === 'changes') await renderChanges();
      else if (r === 'members') renderMembers();
      else if (r === 'state') renderState();
      else if (r === 'm') await renderMember(arg);
      else await renderRanking();
    } catch (e) { console.error(e); app.innerHTML = `<div class="card empty"><p>Something went wrong loading the data.</p><p class="muted">${esc(e.message)}</p></div>`; }
    if (r !== 'm') window.scrollTo(0, 0);
  }

  async function boot() {
    try { S.cfg = await getJSON('data/config.json', true); } catch (e) { S.cfg = { title: 'Alliance', tag: '', state: '' }; }
    document.getElementById('brand').innerHTML = `[${esc(S.cfg.tag)}] <b>Tracker</b>`;
    document.title = `[${S.cfg.tag}] Tracker`;
    try { S.index = await getJSON('data/index.json', true); } catch (e) { S.index = { days: [] }; }
    try { S.latest = await getJSON('data/latest.json', true); } catch (e) { S.latest = null; }
    document.getElementById('foot').innerHTML = S.latest
      ? `Data from <a href="https://lastzradar.com" target="_blank" rel="noopener">Last Z Radar</a> · updated ${ago(S.latest.taken_at)} · pulled daily just after reset`
      : `Data from <a href="https://lastzradar.com" target="_blank" rel="noopener">Last Z Radar</a>`;
    window.addEventListener('hashchange', route);
    route();
  }
  boot();
})();
