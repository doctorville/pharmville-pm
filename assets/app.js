// 팜빌 협업 관리 — 홈(협력팀 KPI) · 목표설정(OKR·실행전략) · 업무관리 · 보고서 · 관리
// 데이터: 기존 팜빌 PM Supabase DB (sql/02_collab.sql 의 pm_* 테이블)
// 로그인: 별도 창(login.html) — 팜빌 협업 관리(Supabase) / 닥터빌 대시보드(Nhost, 지표 불러오기용)
// 보고서: tf-worklog(https://ojungin.github.io/tf-worklog/) 보고서 방식 그대로 — 초안 → 편집·미리보기 → 저장(이력 자동) → Word
(() => {
'use strict';
const C = window.PV_CONFIG || {};
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pYmd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const TODAY = () => ymd(new Date());
const weekStart = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const fmtDT = v => { if (!v) return '-'; const d = new Date(v); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dot = s => s ? String(s).replace(/-/g, '.') : '';
const md = s => { const d = pYmd(s); return `${d.getMonth() + 1}.${d.getDate()}`; };
const korDate = d => `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
const nf = (v, d = 0) => v == null || !isFinite(v) ? '-' : Number(v).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const lines = t => String(t || '').split('\n').map(x => x.replace(/^\s*(?:[-•·*]|\d+[.)](?!\d)|[①-⑳])\s*/, '').trim()).filter(Boolean);
const STATUS = ['대기', '진행', '완료', '보류'];

// ── Supabase ──────────────────────────────────────────────────
if (!window.supabase) { $('#app').innerHTML = '<div class="gate"><div class="gcard"><div class="gb"><p class="err">DB 연결 모듈을 불러오지 못했습니다. 새로고침 해주세요.</p></div></div></div>'; return; }
const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { storageKey: 'pv-collab-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });

const S = {
  me: null, people: new Map(), teams: [], accounts: [],
  objectives: new Map(), krs: new Map(), strategies: new Map(), works: new Map(), logs: new Map(), outputs: new Map(),
  reports: new Map(), revisions: [], metrics: null,
  view: 'home', year: Number(localStorage.getItem('pv-year')) || C.defaultYear || new Date().getFullYear(),
  homeTeam: '', wf: { team: '', status: '', strategy: '', q: '' }, workSel: null, wTab: 'logs',
  rSel: null, rEdit: null, rPrev: false, rEditBase: null, navOpen: false
};

// ── 공통 UI ──────────────────────────────────────────────────
let toastT;
function toast(m, ms = 3200) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }
function openModal(html, large) {
  $('#modal').innerHTML = `<div class="bg"><div class="dlg ${large ? 'lg' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  $$('#modal [data-close]').forEach(b => b.onclick = closeModal);
  $('#modal .bg').onmousedown = e => { if (e.target.classList.contains('bg')) closeModal(); };
  const f = $('#modal input:not([type=hidden]):not([type=checkbox]), #modal textarea, #modal select'); if (f) setTimeout(() => f.focus(), 30);
}
function closeModal() { $('#modal').innerHTML = ''; }
function confirmBox(title, text, onOk, okLabel = '삭제') {
  openModal(`<div class="mh"><h2>${esc(title)}</h2></div><div class="mb"><p style="margin:0">${esc(text)}</p></div>
    <div class="mf"><span class="sp"></span><button class="btn" data-close>취소</button><button class="btn primary" id="cfOk">${esc(okLabel)}</button></div>`);
  $('#cfOk').onclick = async () => { $('#cfOk').disabled = true; try { await onOk(); } finally { closeModal(); } };
}
async function q(p, okMsg) {
  const r = await p;
  if (r.error) { const m = r.error.message || ''; toast(/row-level security|permission/i.test(m) ? '권한이 없습니다. (관리자 권한 또는 작성자만 가능)' : '저장하지 못했습니다: ' + m, 5000); throw r.error; }
  if (okMsg) toast(okMsg);
  return r.data;
}
const teamChips = (name, sel = []) => `<div class="chips">${S.teams.filter(t => t.active || sel.includes(t.name)).map(t => `<label class="chip ${sel.includes(t.name) ? 'on' : ''}"><input type="checkbox" name="${name}" value="${esc(t.name)}" ${sel.includes(t.name) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}</div>`;
const chipVals = name => $$(`input[name="${name}"]:checked`).map(x => x.value);
const bindChips = () => $$('.chip input').forEach(i => i.onchange = () => i.parentElement.classList.toggle('on', i.checked));
const teamOpts = (sel, all = '') => (all ? `<option value="">${esc(all)}</option>` : '') + S.teams.filter(t => t.active || t.name === sel).map(t => `<option ${t.name === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
const isAdmin = () => !!S.me?.admin;
const nameOf = em => S.people.get(em)?.name || (em ? String(em).split('@')[0] : '-');

// ── 별도 창 로그인 ────────────────────────────────────────────
const loginWait = {};
function openLogin(svc) {
  const w = window.open('login.html?svc=' + svc, 'pvlogin_' + svc, 'width=460,height=640,menubar=no,toolbar=no,location=no,status=no');
  if (!w) {
    openModal(`<div class="mh"><h2>로그인 창이 차단되었습니다</h2></div><div class="mb"><p style="margin:0">브라우저가 팝업을 막았습니다. 아래 버튼으로 로그인 창을 여세요. (주소창 오른쪽의 팝업 차단 아이콘에서 이 사이트를 허용하면 다음부터 바로 열립니다)</p></div>
      <div class="mf"><span class="sp"></span><button class="btn" data-close>닫기</button><a class="btn primary" href="login.html?svc=${svc}" target="pvlogin_${svc}" id="lgOpen">로그인 창 열기</a></div>`);
    $('#lgOpen').onclick = () => setTimeout(closeModal, 100);
  } else w.focus();
  return new Promise(res => { loginWait[svc] = res; });
}
window.addEventListener('message', e => {
  if (e.origin !== location.origin || e.data?.type !== 'pv-login') return;
  const svc = e.data.svc; if (loginWait[svc]) { loginWait[svc](true); delete loginWait[svc]; }
  if (svc === 'pm' && !S.me) boot();
});
window.addEventListener('storage', e => {
  if (e.key === 'pv-collab-auth' && e.newValue && !S.me) boot();
  if (e.key === 'pv-collab.dash.session' && e.newValue && loginWait.dash) { loginWait.dash(true); delete loginWait.dash; }
});

function gate(msg, extra = '') {
  $('#app').innerHTML = `<div class="gate"><div class="gcard"><div class="lg-h"><img class="logo-img" src="assets/pharmville-logo.svg" alt="PharmVille 팜빌"><div><b>${esc(C.title || '팜빌 협업 관리')}</b><span>협력팀 KPI · 목표(OKR) · 업무 · 보고서</span></div></div>
    <div class="gb"><p class="muted" style="margin:0">${msg}</p>${extra}</div></div></div>`;
}
function showLogin() {
  gate('등록된 메일 계정으로 로그인합니다. 버튼을 누르면 <b>별도 로그인 창</b>이 열립니다.', '<button class="btn primary wide" id="gLogin">로그인 창 열기</button><p class="muted" style="font-size:12.5px;margin:0">계정이 없으면 관리자에게 등록을 요청하세요.</p>');
  $('#gLogin').onclick = () => openLogin('pm');
}

// ── 시작 ──────────────────────────────────────────────────────
let booting = false;
async function boot() {
  if (booting) return; booting = true;
  try {
    // [통합 업무 포털] 포털에서 열면 주소 #portal_th=1회용토큰 으로 자동 로그인 (토큰은 바로 지움, 직접 접속은 기존 로그인 창 그대로)
    const pm = /(?:^#|&)portal_th=([^&]+)/.exec(location.hash || '');
    if (pm) {
      history.replaceState(null, '', location.pathname + location.search);
      gate('업무 포털 계정으로 로그인하는 중입니다…');
      const r = await sb.auth.verifyOtp({ token_hash: decodeURIComponent(pm[1]), type: 'magiclink' });
      if (r.error) console.warn('[portal] 자동 로그인 실패', r.error.message);
    }
    const { data } = await sb.auth.getSession();
    if (!data.session) { S.me = null; showLogin(); return; }
    gate('데이터를 불러오는 중입니다…');
    const me = await sb.rpc('pm_me');
    if (me.error) {
      if (/pm_me/.test(me.error.message || '')) return gate('DB 설정이 아직 적용되지 않았습니다. 관리자가 <b>sql/02_collab.sql</b>을 Supabase SQL Editor에서 실행해야 합니다.', '<button class="btn" id="gOut">로그아웃</button>'), ($('#gOut').onclick = logout);
      throw me.error;
    }
    if (!me.data?.member) { gate(`<b>${esc(me.data?.email || '')}</b>은(는) 등록·사용 중인 계정이 아닙니다. 관리자에게 문의하세요.`, '<button class="btn" id="gOut">로그아웃</button>'); $('#gOut').onclick = logout; return; }
    S.me = me.data;
    await loadAll();
    render();
  } catch (e) {
    gate('불러오지 못했습니다: ' + esc(e.message || e), '<button class="btn" id="gRe">다시 시도</button>'); $('#gRe').onclick = boot;
  } finally { booting = false; }
}
async function logout() { await sb.auth.signOut(); S.me = null; showLogin(); }
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && S.me) { S.me = null; showLogin(); } });

const toMap = (rows) => new Map((rows || []).map(r => [r.id, r]));
async function loadAll() {
  const all = await Promise.all([
    sb.from('pm_teams').select('*').order('sort').order('name'),
    sb.from('pm_objectives').select('*').order('year').order('sort').order('created_at'),
    sb.from('pm_key_results').select('*').order('sort').order('created_at'),
    sb.from('pm_strategies').select('*').order('sort').order('created_at'),
    sb.from('pm_works').select('*').order('created_at'),
    sb.from('pm_work_logs').select('*').order('log_date').order('created_at'),
    sb.from('pm_outputs').select('*').order('created_at'),
    sb.from('pm_reports').select('*').order('updated_at', { ascending: false }),
    sb.from('pm_metrics').select('*').eq('key', 'pv').maybeSingle(),
    sb.rpc('pm_people')
  ]);
  const bad = all.find(r => r.error); if (bad) throw bad.error;
  const [tm, ob, kr, st, wk, lg, ou, rp, mt, pp] = all.map(r => r.data);
  S.teams = tm || [];
  S.objectives = toMap(ob); S.krs = toMap(kr); S.strategies = toMap(st); S.works = toMap(wk); S.logs = toMap(lg); S.outputs = toMap(ou); S.reports = toMap(rp);
  S.metrics = mt ? { ...mt.data, syncedAt: mt.updated_at, syncedBy: mt.updated_by } : null;
  S.people = new Map((pp || []).map(p => [p.email, p]));
}
async function reload(msg) { await loadAll(); render(); if (msg) toast(msg); }

// ── 파생 데이터 ───────────────────────────────────────────────
const objOfStr = s => S.objectives.get(s?.objective_id);
const strOfWork = w => S.strategies.get(w?.strategy_id);
const yearOfWork = w => objOfStr(strOfWork(w))?.year;
const isLate = w => w.status !== '완료' && w.due && w.due < TODAY();
const stLabel = w => isLate(w) ? '지연' : w.status;
const logsOf = id => [...S.logs.values()].filter(l => l.work_id === id).sort((a, b) => (a.log_date + a.created_at).localeCompare(b.log_date + b.created_at));
const outsOf = id => [...S.outputs.values()].filter(o => o.work_id === id);
const yearObjs = () => [...S.objectives.values()].filter(o => o.year === S.year).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const strsOf = oid => [...S.strategies.values()].filter(s => s.objective_id === oid).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const krsOf = oid => [...S.krs.values()].filter(k => k.objective_id === oid).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
const worksOfStr = sid => [...S.works.values()].filter(w => w.strategy_id === sid).sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || a.created_at.localeCompare(b.created_at));
const yearWorks = () => [...S.works.values()].filter(w => yearOfWork(w) === S.year);
const objNo = o => [...S.objectives.values()].filter(x => x.year === o.year).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at)).findIndex(x => x.id === o.id) + 1;
const years = () => [...new Set([C.defaultYear, new Date().getFullYear(), ...[...S.objectives.values()].map(o => o.year)])].filter(Boolean).sort();
const progressOf = w => w.status === '완료' ? 100 : (w.progress || 0);

// KR 현재값: 대시보드 지표와 연결된 경우 자동 계산
const METRIC_KEYS = { '': '직접 입력', members_new: '팜빌 신규 회원(연 누계)', members_cum: '팜빌 누적 회원(최근월)', mau: '팜빌 MAU(월평균)', visits: '팜빌 방문수(연 누계)', views: '팜빌 조회수(연 누계)', points_earn: '팜빌 포인트 적립(연 누계)', points_use: '팜빌 포인트 사용(연 누계)' };
function metricValue(key, year) {
  const M = S.metrics; if (!M || !key) return null;
  const src = { members_new: ['members', 'new', 'sum'], members_cum: ['members', 'cum', 'last'], mau: ['activity', 'mau', 'avg'], visits: ['activity', 'visits', 'sum'], views: ['activity', 'views', 'sum'], points_earn: ['points', 'earn', 'sum'], points_use: ['points', 'use', 'sum'] }[key];
  if (!src) return null;
  const vals = []; for (let m = 1; m <= 12; m++) { const v = M[src[0]]?.[`${year}-${pad(m)}`]?.[src[1]]; vals.push(v == null ? null : +v); }
  return agg(vals, src[2]);
}
const krCurrent = k => k.metric_key ? metricValue(k.metric_key, objOfStr({ objective_id: k.objective_id })?.year || S.year) : (k.current == null ? null : +k.current);
function krPct(k) {
  const cur = krCurrent(k), t = k.target == null ? null : +k.target, b = k.baseline == null ? 0 : +k.baseline;
  if (cur == null || t == null || t === b) return null;
  return Math.max(0, Math.min(150, (cur - b) / (t - b) * 100));
}

// ── 화면 틀 ───────────────────────────────────────────────────
const NAV = [['home', '⌂', '홈'], ['goals', '◎', '목표설정'], ['works', '☰', '업무관리'], ['reports', '▤', '보고서']];
function render() {
  if (!S.me) return;
  const nav = [...NAV, ...(isAdmin() ? [['admin', '⚙', '관리']] : [])];
  const y = window.scrollY;
  $('#app').innerHTML = `<div class="shell ${S.navOpen ? 'open' : ''}">
    <aside class="side"><div class="brand"><img class="logo-img" src="assets/pharmville-logo.svg" alt="PharmVille 팜빌"><div><b>${esc(C.title || '팜빌 협업 관리')}</b><span>Collaboration Management</span></div></div>
      <nav class="nav">${nav.map(([k, ic, l]) => `<button data-nav="${k}" aria-current="${S.view === k ? 'page' : 'false'}"><span class="ic">${ic}</span>${l}</button>`).join('')}</nav>
      <div class="me"><b>${esc(S.me.name)}</b>${esc(S.me.team || '')}${S.me.admin ? ' · 관리자' : ''}<br><button class="link" id="logout">로그아웃</button></div></aside>
    <div><div class="mtop"><button id="navT" aria-label="메뉴">☰</button><img class="logo-img" src="assets/pharmville-logo.svg" alt="PharmVille 팜빌"><b style="font-size:13px;color:var(--ink2)">${esc(C.title || '팜빌 협업 관리')}</b></div>
      <main class="main" id="main">${VIEWS[S.view]()}</main></div></div>`;
  $$('[data-nav]').forEach(b => b.onclick = () => { S.view = b.dataset.nav; S.workSel = null; S.navOpen = false; render(); window.scrollTo(0, 0); });
  $('#logout').onclick = logout;
  $('#navT').onclick = () => { S.navOpen = !S.navOpen; render(); };
  $$('[data-year]').forEach(sel => sel.onchange = () => { S.year = +sel.value; localStorage.setItem('pv-year', S.year); render(); });
  (BIND[S.view] || (() => {}))();
  window.scrollTo(0, y);
}
const yearSel = () => `<select class="input" data-year style="width:auto">${years().map(y => `<option value="${y}" ${y === S.year ? 'selected' : ''}>${y}년</option>`).join('')}</select>`;
const VIEWS = {}, BIND = {};

// ════════════════════════════════════════════════════════════
// 홈 — 협력팀별 KPI
// ════════════════════════════════════════════════════════════
function teamStats(team) {
  const ws = yearWorks().filter(w => !team || (w.teams || []).includes(team));
  const n = k => ws.filter(w => stLabel(w) === k).length;
  const avg = ws.length ? Math.round(ws.reduce((a, w) => a + progressOf(w), 0) / ws.length) : 0;
  const lg = [...S.logs.values()].filter(l => ws.some(w => w.id === l.work_id) && (!team || l.team === team)).sort((a, b) => (b.log_date + b.updated_at).localeCompare(a.log_date + a.updated_at));
  return { ws, total: ws.length, prog: n('진행'), done: n('완료'), late: n('지연'), hold: n('보류'), wait: n('대기'), avg, logs: lg, outs: [...S.outputs.values()].filter(o => ws.some(w => w.id === o.work_id) && (!team || o.team === team)).length };
}
function metricHead() {
  const M = S.metrics; if (!M) return null;
  const ms = Object.keys(M.members || {}).sort(), as = Object.keys(M.activity || {}).sort(), ps = Object.keys(M.points || {}).sort();
  const last = (o, ks, f) => { for (let i = ks.length - 1; i >= 0; i--) { const v = o[ks[i]]?.[f]; if (v != null) return { m: ks[i], v: +v, p: i > 0 ? o[ks[i - 1]]?.[f] : null }; } return null; };
  return { cum: last(M.members, ms, 'cum'), nw: last(M.members, ms, 'new'), mau: last(M.activity, as, 'mau'), use: last(M.points, ps, 'use'), earn: last(M.points, ps, 'earn') };
}
const chg = (v, p) => p == null || !p ? '' : `<span class="${v >= p ? 'up' : 'down'}">${v >= p ? '▲' : '▼'} ${Math.abs((v - p) / p * 100).toFixed(1)}%</span> 전월 대비`;
const mLab = m => m ? `${+m.slice(5)}월` : '';
VIEWS.home = () => {
  const T = teamStats(S.homeTeam), H = metricHead();
  const objs = yearObjs(), krs = objs.flatMap(o => krsOf(o.id).filter(k => !S.homeTeam || !k.team || k.team === S.homeTeam));
  const soon = T.ws.filter(w => w.status !== '완료' && w.due && w.due >= TODAY() && w.due <= ymd(addDays(new Date(), 14))).sort((a, b) => a.due.localeCompare(b.due));
  const late = T.ws.filter(isLate).sort((a, b) => a.due.localeCompare(b.due));
  const kpi = (k, v, u, d = '') => `<div class="kpi"><div class="k">${k}</div><div class="v">${v}<small>${u}</small></div><div class="d">${d}</div></div>`;
  const teams = S.teams.filter(t => t.active);
  return `<div class="vhead"><h1>홈</h1><span class="sub">협력팀별 업무 진행 KPI</span><span class="sp"></span>${yearSel()}
      <select class="input" id="hTeam" style="width:auto"><option value="">전체 협력팀</option>${teams.map(t => `<option ${t.name === S.homeTeam ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      <button class="btn" id="hRe">새로고침</button></div>
    <div class="kpis">
      ${kpi('전체 업무', nf(T.total), '건', `${S.year}년 실행전략 하위 업무`)}
      ${kpi('진행 중', nf(T.prog), '건', `대기 ${T.wait} · 보류 ${T.hold}`)}
      ${kpi('완료', nf(T.done), '건', T.total ? `완료율 ${Math.round(T.done / T.total * 100)}%` : '')}
      ${kpi('지연', nf(T.late), '건', '종료일 경과·미완료')}
      ${kpi('평균 진척도', nf(T.avg), '%', `<div class="bar" style="margin-top:6px"><i style="width:${T.avg}%"></i></div>`)}
      ${kpi('업무 기록 · 결과물', nf(T.logs.length), '건', `결과물 ${nf(T.outs)}건`)}
    </div>
    <div class="g2" style="margin-bottom:14px;align-items:start">
      <section class="panel"><div class="ph"><h2>핵심 결과(KR) 달성률</h2><span class="sp"></span><button class="btn sm" data-goto="goals">목표설정</button></div><div class="pb">
        ${krs.length ? krs.map(k => { const p = krPct(k), cur = krCurrent(k); return `<div class="krrow"><div><div class="t">${esc(k.title)}${k.team ? ` <span class="tag">${esc(k.team)}</span>` : ''}</div><div class="n">현재 ${nf(cur)}${esc(k.unit)} / 목표 ${nf(k.target == null ? null : +k.target)}${esc(k.unit)}${k.metric_key ? ' · 대시보드 연동' : ''}</div></div><div class="bar ${p != null && p < 40 ? 'bad' : p != null && p < 70 ? 'warn' : ''}"><i style="width:${Math.min(100, p || 0)}%"></i></div><div class="p">${p == null ? '-' : Math.round(p) + '%'}</div></div>`; }).join('') : `<div class="empty">${S.year}년 핵심 결과(KR)가 없습니다. 목표설정에서 등록하세요.</div>`}
      </div></section>
      <section class="panel"><div class="ph"><h2>팜빌 지표</h2><span class="muted" style="font-size:12px">${S.metrics ? '갱신 ' + fmtDT(S.metrics.syncedAt) : ''}</span><span class="sp"></span><button class="btn sm" id="mSync">대시보드에서 불러오기</button></div><div class="pb">
        ${H ? `<div class="mgrid">
          ${H.cum ? kpi(`누적 회원 (${mLab(H.cum.m)})`, nf(H.cum.v), '명', chg(H.cum.v, H.cum.p)) : ''}
          ${H.nw ? kpi(`신규 회원 (${mLab(H.nw.m)})`, nf(H.nw.v), '명', chg(H.nw.v, H.nw.p)) : ''}
          ${H.mau ? kpi(`MAU (${mLab(H.mau.m)})`, nf(H.mau.v), '명', chg(H.mau.v, H.mau.p)) : ''}
          ${H.use ? kpi(`포인트 사용 (${mLab(H.use.m)})`, nf(H.use.v), 'P', chg(H.use.v, H.use.p)) : ''}
        </div><p class="muted" style="font-size:12px;margin:8px 0 0">출처: 닥터빌 대시보드 팜빌 회원정보·활동성·포인트 (월별 집계, 진행 중인 달은 부분 수치)</p>`
        : '<div class="empty">아직 불러온 지표가 없습니다. <b>대시보드에서 불러오기</b>를 누르면 별도 창에서 대시보드 계정으로 로그인한 뒤 지표를 가져옵니다.</div>'}
      </div></section>
    </div>
    <section class="panel" style="margin-bottom:14px"><div class="ph"><h2>협력팀별 진행 현황</h2><span class="muted" style="font-size:12px">카드를 누르면 해당 팀 업무만 봅니다</span></div><div class="pb">
      <div class="teams">${teams.map(t => { const s = teamStats(t.name), l = s.logs[0]; return `<div class="tcard" data-team="${esc(t.name)}">
        <div class="th"><b>${esc(t.name)}</b><span class="sp"></span><span class="muted" style="font-size:12px">진척 ${s.avg}%</span></div>
        <div class="bar ${s.late ? 'warn' : ''}"><i style="width:${s.avg}%"></i></div>
        <div class="nums"><div><b>${s.total}</b><span>전체</span></div><div><b>${s.prog}</b><span>진행</span></div><div><b>${s.done}</b><span>완료</span></div><div><b style="color:${s.late ? 'var(--bad)' : 'inherit'}">${s.late}</b><span>지연</span></div></div>
        <div class="last">${l ? `<span class="muted">${dot(l.log_date)} · ${esc(clip(S.works.get(l.work_id)?.title, 24))}</span>\n${esc(clip(l.done || l.todo, 80))}` : '<span class="muted">최근 기록 없음</span>'}</div></div>`; }).join('') || '<div class="empty">협력팀이 없습니다.</div>'}</div>
    </div></section>
    <div class="g2" style="align-items:start">
      <section class="panel"><div class="ph"><h2>지연 업무</h2><span class="tag">${late.length}</span></div><div class="pb" style="padding:0">${workTable(late, '지연 업무가 없습니다.')}</div></section>
      <section class="panel"><div class="ph"><h2>2주 내 종료 예정</h2><span class="tag">${soon.length}</span></div><div class="pb" style="padding:0">${workTable(soon, '2주 안에 종료 예정인 업무가 없습니다.')}</div></section>
    </div>`;
};
const workTable = (ws, empty) => ws.length ? `<div class="tblwrap"><table class="tbl"><thead><tr><th>업무</th><th>실행팀</th><th>종료일</th><th>상태</th></tr></thead><tbody>${ws.map(w => `<tr class="click" data-work="${w.id}"><td>${esc(w.title)}<div class="muted" style="font-size:11.5px">${esc(strOfWork(w)?.title || '')}</div></td><td>${(w.teams || []).map(esc).join(', ')}</td><td class="mono">${dot(w.due)}</td><td><span class="st ${stLabel(w)}">${stLabel(w)}</span></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${empty}</div>`;
const bindWorkLinks = () => $$('[data-work]').forEach(r => r.onclick = () => { S.view = 'works'; S.workSel = r.dataset.work; S.wTab = 'logs'; render(); window.scrollTo(0, 0); });
BIND.home = () => {
  $('#hTeam').onchange = e => { S.homeTeam = e.target.value; render(); };
  $('#hRe').onclick = () => reload('새로 불러왔습니다.');
  $('#mSync').onclick = syncMetrics;
  $$('[data-goto]').forEach(b => b.onclick = () => { S.view = b.dataset.goto; render(); });
  $$('[data-team]').forEach(c => c.onclick = () => { S.view = 'works'; S.wf.team = c.dataset.team; S.workSel = null; render(); });
  bindWorkLinks();
};

// ════════════════════════════════════════════════════════════
// 목표설정 — 연도별 OKR(Objective · Key Result) + 실행전략
// ════════════════════════════════════════════════════════════
VIEWS.goals = () => {
  const objs = yearObjs(), A = isAdmin();
  return `<div class="vhead"><h1>목표설정</h1><span class="sub">${S.year}년 목표(OKR)와 실행전략</span><span class="sp"></span>${yearSel()}${A ? '<button class="btn primary" id="oNew">+ 목표(Objective) 등록</button>' : ''}</div>
    ${A ? '' : '<div class="banner info">목표와 실행전략은 관리자가 등록·수정합니다. 직접 입력하는 KR의 현재값은 누구나 갱신할 수 있습니다.</div>'}
    <div class="stack">${objs.length ? objs.map((o, i) => { const krs = krsOf(o.id), ss = strsOf(o.id); return `<article class="obj">
      <div class="oh"><span class="badge">O${i + 1}</span><div style="flex:1;min-width:0"><h3>${esc(o.title)}</h3>${o.description ? `<p>${esc(o.description)}</p>` : ''}</div>
        ${A ? `<div class="acts"><button class="btn sm" data-oedit="${o.id}">수정</button><button class="btn sm danger" data-odel="${o.id}">삭제</button></div>` : ''}</div>
      <div class="ob">
        <div><h4>핵심 결과 (Key Results) <span class="tag">${krs.length}</span><span class="sp"></span>${A ? `<button class="btn sm" data-krnew="${o.id}">+ KR</button>` : ''}</h4>
          ${krs.map((k, j) => { const p = krPct(k), cur = krCurrent(k); return `<div class="sitem"><div class="t">KR${j + 1}. ${esc(k.title)}</div>
            <div class="m">${k.team ? `<span class="tag">${esc(k.team)}</span>` : ''}<span>기준 ${nf(k.baseline == null ? null : +k.baseline)} → 목표 <b>${nf(k.target == null ? null : +k.target)}</b>${esc(k.unit)}</span><span>현재 <b>${nf(cur)}</b>${esc(k.unit)}</span>${k.metric_key ? `<span class="tag">${esc(METRIC_KEYS[k.metric_key])}</span>` : ''}</div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:6px"><div class="bar" style="flex:1"><i style="width:${Math.min(100, p || 0)}%"></i></div><b class="mono">${p == null ? '-' : Math.round(p) + '%'}</b>
              <div class="acts">${!k.metric_key ? `<button class="btn sm" data-krcur="${k.id}">현재값</button>` : ''}${A ? `<button class="btn sm" data-kredit="${k.id}">수정</button><button class="btn sm danger" data-krdel="${k.id}">삭제</button>` : ''}</div></div></div>`; }).join('') || '<div class="empty" style="padding:12px">등록된 KR이 없습니다.</div>'}</div>
        <div><h4>실행전략 <span class="tag">${ss.length}</span><span class="sp"></span>${A ? `<button class="btn sm" data-snew="${o.id}">+ 실행전략</button>` : ''}</h4>
          ${ss.map((s, j) => { const ws = worksOfStr(s.id), dn = ws.filter(w => w.status === '완료').length; return `<div class="sitem"><div class="t">${i + 1}-${j + 1}. ${esc(s.title)}</div>
            <div class="m">${(s.teams || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}${s.start || s.due ? `<span class="mono">${dot(s.start)} ~ ${dot(s.due)}</span>` : ''}<span>업무 ${ws.length}건 (완료 ${dn})</span></div>
            ${s.description ? `<div class="d">${esc(s.description)}</div>` : ''}
            <div class="acts" style="margin-top:6px"><button class="btn sm" data-swork="${s.id}">업무 보기</button>${A ? `<button class="btn sm" data-sedit="${s.id}">수정</button><button class="btn sm danger" data-sdel="${s.id}">삭제</button>` : ''}</div></div>`; }).join('') || '<div class="empty" style="padding:12px">등록된 실행전략이 없습니다.</div>'}</div>
      </div></article>`; }).join('') : `<div class="panel"><div class="empty">${S.year}년 목표가 없습니다.${A ? '<br><b>+ 목표(Objective) 등록</b>으로 시작하세요.' : ''}</div></div>`}</div>`;
};
BIND.goals = () => {
  const on = (sel, fn) => $$(sel).forEach(b => b.onclick = () => fn(Object.values(b.dataset)[0]));
  if ($('#oNew')) $('#oNew').onclick = () => modalObjective();
  on('[data-oedit]', id => modalObjective(S.objectives.get(id)));
  on('[data-odel]', id => confirmBox('목표를 삭제할까요?', '이 목표의 KR·실행전략·하위 업무·기록·결과물 정보가 모두 삭제됩니다.', async () => { await q(sb.from('pm_objectives').delete().eq('id', id), '삭제했습니다.'); await reload(); }));
  on('[data-krnew]', id => modalKR(null, id));
  on('[data-kredit]', id => modalKR(S.krs.get(id)));
  on('[data-krdel]', id => confirmBox('KR을 삭제할까요?', S.krs.get(id).title, async () => { await q(sb.from('pm_key_results').delete().eq('id', id), '삭제했습니다.'); await reload(); }));
  on('[data-krcur]', id => modalKRCur(S.krs.get(id)));
  on('[data-snew]', id => modalStrategy(null, id));
  on('[data-sedit]', id => modalStrategy(S.strategies.get(id)));
  on('[data-sdel]', id => confirmBox('실행전략을 삭제할까요?', '하위 업무·기록·결과물 정보가 모두 삭제됩니다. (드라이브 파일은 남습니다)', async () => { await q(sb.from('pm_strategies').delete().eq('id', id), '삭제했습니다.'); await reload(); }));
  on('[data-swork]', id => { S.view = 'works'; S.wf = { team: '', status: '', strategy: id, q: '' }; S.workSel = null; render(); });
};
function modalObjective(o) {
  openModal(`<form id="fO"><div class="mh"><h2>${o ? '목표 수정' : '목표(Objective) 등록'}</h2></div><div class="mb">
    <div class="g2"><div class="field"><label for="o_y">연도</label><select class="input" id="o_y">${[...new Set([...years(), S.year, S.year + 1])].sort().map(y => `<option ${y === (o?.year || S.year) ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      <div class="field"><label for="o_s">정렬 순서</label><input class="input" id="o_s" type="number" value="${o?.sort ?? yearObjs().length + 1}"></div></div>
    <div class="field"><label for="o_t">목표 (Objective)</label><input class="input" id="o_t" required maxlength="200" value="${esc(o?.title || '')}" placeholder="예) 팜빌 약사 회원 활동성 2배 확대"></div>
    <div class="field"><label for="o_d">설명</label><textarea class="input" id="o_d" rows="3">${esc(o?.description || '')}</textarea></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  $('#fO').onsubmit = async e => { e.preventDefault();
    const v = { year: +$('#o_y').value, sort: +$('#o_s').value || 0, title: $('#o_t').value.trim(), description: $('#o_d').value.trim() };
    await q(o ? sb.from('pm_objectives').update(v).eq('id', o.id) : sb.from('pm_objectives').insert(v), '저장했습니다.'); closeModal(); S.year = v.year; await reload(); };
}
function modalKR(k, oid) {
  openModal(`<form id="fK"><div class="mh"><h2>${k ? 'KR 수정' : '핵심 결과(KR) 등록'}</h2></div><div class="mb">
    <div class="field"><label for="k_t">핵심 결과</label><input class="input" id="k_t" required maxlength="200" value="${esc(k?.title || '')}" placeholder="예) 월평균 MAU 5,000명 달성"></div>
    <div class="g4"><div class="field"><label for="k_b">기준값</label><input class="input" id="k_b" type="number" step="any" value="${k?.baseline ?? ''}"></div>
      <div class="field"><label for="k_g">목표값</label><input class="input" id="k_g" type="number" step="any" value="${k?.target ?? ''}" required></div>
      <div class="field"><label for="k_u">단위</label><input class="input" id="k_u" maxlength="10" value="${esc(k?.unit || '')}" placeholder="명, %, 건"></div>
      <div class="field"><label for="k_s">순서</label><input class="input" id="k_s" type="number" value="${k?.sort ?? 0}"></div></div>
    <div class="g2"><div class="field"><label for="k_m">현재값 산정</label><select class="input" id="k_m">${Object.entries(METRIC_KEYS).map(([v, l]) => `<option value="${v}" ${v === (k?.metric_key || '') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="k_c">현재값 (직접 입력 시)</label><input class="input" id="k_c" type="number" step="any" value="${k?.current ?? ''}"></div></div>
    <div class="field"><label for="k_tm">담당 협력팀 (선택)</label><select class="input" id="k_tm">${teamOpts(k?.team || '', '공통')}</select></div>
    <p class="muted" style="margin:0;font-size:12.5px">대시보드 지표를 고르면 '팜빌 지표'에 저장된 해당 연도 월별 집계로 현재값이 자동 계산됩니다.</p></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  const num = id => $(id).value === '' ? null : +$(id).value;
  $('#fK').onsubmit = async e => { e.preventDefault();
    const v = { title: $('#k_t').value.trim(), baseline: num('#k_b'), target: num('#k_g'), unit: $('#k_u').value.trim(), sort: +$('#k_s').value || 0, metric_key: $('#k_m').value, current: num('#k_c'), team: $('#k_tm').value };
    await q(k ? sb.from('pm_key_results').update(v).eq('id', k.id) : sb.from('pm_key_results').insert({ ...v, objective_id: oid }), '저장했습니다.'); closeModal(); await reload(); };
}
function modalKRCur(k) {
  openModal(`<form id="fKC"><div class="mh"><h2>KR 현재값 갱신</h2></div><div class="mb"><p style="margin:0">${esc(k.title)}</p>
    <div class="field"><label for="kc">현재값 (${esc(k.unit || '단위 없음')}) · 목표 ${nf(+k.target)}</label><input class="input" id="kc" type="number" step="any" required value="${k.current ?? ''}"></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  $('#fKC').onsubmit = async e => { e.preventDefault(); await q(sb.from('pm_key_results').update({ current: +$('#kc').value }).eq('id', k.id), '저장했습니다.'); closeModal(); await reload(); };
}
function modalStrategy(s, oid) {
  oid = s?.objective_id || oid;
  openModal(`<form id="fS"><div class="mh"><h2>${s ? '실행전략 수정' : '실행전략 등록'}</h2><span class="muted" style="font-size:12.5px">${esc(S.objectives.get(oid)?.title || '')}</span></div><div class="mb">
    <div class="field"><label for="s_t">실행전략</label><input class="input" id="s_t" required maxlength="200" value="${esc(s?.title || '')}"></div>
    <div class="field"><label for="s_d">내용</label><textarea class="input" id="s_d" rows="3">${esc(s?.description || '')}</textarea></div>
    <div class="field"><label>실행 협력팀</label>${teamChips('s_tm', s?.teams || [])}</div>
    <div class="g3"><div class="field"><label for="s_s">시작일</label><input class="input" id="s_s" type="date" value="${s?.start || ''}"></div>
      <div class="field"><label for="s_e">종료일</label><input class="input" id="s_e" type="date" value="${s?.due || ''}"></div>
      <div class="field"><label for="s_o">순서</label><input class="input" id="s_o" type="number" value="${s?.sort ?? strsOf(oid).length + 1}"></div></div>
    <div class="err" id="s_err"></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  bindChips();
  $('#fS').onsubmit = async e => { e.preventDefault();
    const v = { title: $('#s_t').value.trim(), description: $('#s_d').value.trim(), teams: chipVals('s_tm'), start: $('#s_s').value || null, due: $('#s_e').value || null, sort: +$('#s_o').value || 0 };
    if (v.start && v.due && v.start > v.due) return $('#s_err').textContent = '시작일이 종료일보다 늦습니다.';
    await q(s ? sb.from('pm_strategies').update(v).eq('id', s.id) : sb.from('pm_strategies').insert({ ...v, objective_id: oid }), '저장했습니다.'); closeModal(); await reload(); };
}

// ════════════════════════════════════════════════════════════
// 업무관리 — 실행전략 하위 업무 단위, 팀별 한 일·할 일, 결과물
// ════════════════════════════════════════════════════════════
VIEWS.works = () => {
  if (S.workSel && S.works.has(S.workSel)) return workDetail(S.works.get(S.workSel));
  const f = S.wf, objs = yearObjs();
  const match = w => (!f.team || (w.teams || []).includes(f.team)) && (!f.status || stLabel(w) === f.status) && (!f.strategy || w.strategy_id === f.strategy)
    && (!f.q || (w.title + ' ' + logsOf(w.id).map(l => l.done + l.todo).join(' ')).toLowerCase().includes(f.q.toLowerCase()));
  const strs = objs.flatMap(o => strsOf(o.id));
  const groups = objs.map((o, oi) => ({ o, oi, ss: strsOf(o.id).map((s, si) => ({ s, si, ws: worksOfStr(s.id).filter(match) })).filter(x => x.ws.length || (!f.team && !f.status && !f.q && (!f.strategy || f.strategy === x.s.id))) })).filter(g => g.ss.length);
  const total = groups.reduce((n, g) => n + g.ss.reduce((k, x) => k + x.ws.length, 0), 0);
  return `<div class="vhead"><h1>업무관리</h1><span class="sub">실행전략 하위 업무 ${total}건</span><span class="sp"></span>${yearSel()}<button class="btn primary" id="wNew" ${strs.length ? '' : 'disabled title="먼저 목표설정에서 실행전략을 등록하세요"'}>+ 업무 등록</button></div>
    <div class="filters">
      <select class="input" id="fT">${teamOpts(f.team, '전체 실행팀')}</select>
      <select class="input" id="fS"><option value="">전체 상태</option>${[...STATUS, '지연'].map(s => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select class="input" id="fG" style="max-width:320px"><option value="">전체 실행전략</option>${objs.map((o, oi) => `<optgroup label="O${oi + 1}. ${esc(clip(o.title, 40))}">${strsOf(o.id).map((s, si) => `<option value="${s.id}" ${s.id === f.strategy ? 'selected' : ''}>${oi + 1}-${si + 1}. ${esc(clip(s.title, 40))}</option>`).join('')}</optgroup>`).join('')}</select>
      <input class="input" id="fQ" placeholder="업무명·기록 검색" value="${esc(f.q)}">
      ${f.team || f.status || f.strategy || f.q ? '<button class="btn sm" id="fX">필터 해제</button>' : ''}</div>
    ${!strs.length ? `<div class="panel"><div class="empty">${S.year}년 실행전략이 없습니다. 목표설정에서 목표와 실행전략을 먼저 등록하세요.</div></div>` : ''}
    ${groups.map(({ o, oi, ss }) => `<div class="sgroup"><div class="sh"><span class="tag" style="background:var(--brand);color:#fff">O${oi + 1}</span><b>${esc(o.title)}</b></div>
      ${ss.map(({ s, si, ws }) => `<div class="sgroup" style="margin:0 0 12px 10px"><div class="sh"><b style="font-size:14px">${oi + 1}-${si + 1}. ${esc(s.title)}</b>${(s.teams || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}<span class="o">${s.start || s.due ? dot(s.start) + ' ~ ' + dot(s.due) : ''}</span><span class="sp"></span><button class="btn sm" data-wnew="${s.id}">+ 업무</button></div>
        <div class="wlist">${ws.map(workItem).join('') || '<div class="empty" style="padding:12px;background:#fff;border-radius:8px;border:1px dashed var(--line2)">등록된 업무가 없습니다.</div>'}</div></div>`).join('')}</div>`).join('')}`;
};
function workItem(w) {
  const ls = logsOf(w.id), l = ls[ls.length - 1], st = stLabel(w), p = progressOf(w), oc = outsOf(w.id).length;
  return `<div class="witem" data-wopen="${w.id}"><div><div class="t">${esc(w.title)}</div>
    <div class="m"><span class="st ${st}">${st}</span>${(w.teams || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}<span class="mono">${dot(w.start)} ~ ${dot(w.due)}</span><span>기록 ${ls.length}</span>${oc ? `<span>결과물 ${oc}</span>` : ''}</div></div>
    <div class="r"><b class="mono">${p}%</b><div class="bar ${st === '지연' ? 'bad' : ''}"><i style="width:${p}%"></i></div></div>
    ${l ? `<div class="last"><b>${esc(l.team)}</b> · ${dot(l.log_date)} — ${esc(clip(l.done || l.todo, 120))}</div>` : ''}</div>`;
}
BIND.works = () => {
  if (S.workSel && S.works.has(S.workSel)) return bindWorkDetail(S.works.get(S.workSel));
  const set = (k, v) => { S.wf[k] = v; render(); };
  $('#fT').onchange = e => set('team', e.target.value);
  $('#fS').onchange = e => set('status', e.target.value);
  $('#fG').onchange = e => set('strategy', e.target.value);
  let tq; $('#fQ').oninput = e => { clearTimeout(tq); tq = setTimeout(() => { set('q', e.target.value); const i = $('#fQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
  if ($('#fX')) $('#fX').onclick = () => { S.wf = { team: '', status: '', strategy: '', q: '' }; render(); };
  $('#wNew').onclick = () => modalWork(null, S.wf.strategy);
  $$('[data-wnew]').forEach(b => b.onclick = () => modalWork(null, b.dataset.wnew));
  $$('[data-wopen]').forEach(b => b.onclick = () => { S.workSel = b.dataset.wopen; S.wTab = 'logs'; render(); window.scrollTo(0, 0); });
};
function modalWork(w, sid) {
  const objs = yearObjs(); sid = w?.strategy_id || sid || '';
  openModal(`<form id="fW"><div class="mh"><h2>${w ? '업무 수정' : '업무 등록'}</h2></div><div class="mb">
    <div class="field"><label for="w_s">실행전략</label><select class="input" id="w_s" required><option value="">선택하세요</option>${objs.map((o, oi) => `<optgroup label="O${oi + 1}. ${esc(clip(o.title, 50))}">${strsOf(o.id).map((s, si) => `<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${oi + 1}-${si + 1}. ${esc(s.title)}</option>`).join('')}</optgroup>`).join('')}</select></div>
    <div class="field"><label for="w_t">업무명</label><input class="input" id="w_t" required maxlength="200" value="${esc(w?.title || '')}"></div>
    <div class="field"><label>실행팀 (여러 팀 선택 가능)</label>${teamChips('w_tm', w?.teams || (S.me.team && S.teams.some(t => t.name === S.me.team) ? [S.me.team] : []))}</div>
    <div class="g2"><div class="field"><label for="w_a">시작일</label><input class="input" id="w_a" type="date" value="${w?.start || TODAY()}"></div>
      <div class="field"><label for="w_b">종료일</label><input class="input" id="w_b" type="date" value="${w?.due || ''}"></div></div>
    <div class="g2"><div class="field"><label for="w_st">상태</label><select class="input" id="w_st">${STATUS.map(s => `<option ${s === (w?.status || '진행') ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label for="w_p">진척도 <b id="w_pv">${w?.progress ?? 0}%</b></label><input id="w_p" type="range" min="0" max="100" step="5" value="${w?.progress ?? 0}"></div></div>
    <div class="field"><label for="w_n">업무 설명 (선택)</label><textarea class="input" id="w_n" rows="2">${esc(w?.note || '')}</textarea></div>
    <div class="err" id="w_err"></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  bindChips();
  $('#w_p').oninput = e => $('#w_pv').textContent = e.target.value + '%';
  $('#w_st').onchange = e => { if (e.target.value === '완료') { $('#w_p').value = 100; $('#w_pv').textContent = '100%'; } };
  $('#fW').onsubmit = async e => { e.preventDefault();
    const v = { strategy_id: $('#w_s').value, title: $('#w_t').value.trim(), teams: chipVals('w_tm'), start: $('#w_a').value || null, due: $('#w_b').value || null, status: $('#w_st').value, progress: +$('#w_p').value, note: $('#w_n').value.trim() };
    if (!v.teams.length) return $('#w_err').textContent = '실행팀을 하나 이상 선택하세요.';
    if (v.start && v.due && v.start > v.due) return $('#w_err').textContent = '시작일이 종료일보다 늦습니다.';
    const r = await q(w ? sb.from('pm_works').update(v).eq('id', w.id).select().single() : sb.from('pm_works').insert(v).select().single(), '저장했습니다.');
    closeModal(); S.workSel = r.id; S.view = 'works'; await reload(); };
}

function workDetail(w) {
  const s = strOfWork(w), o = objOfStr(s), ls = logsOf(w.id), os = outsOf(w.id), st = stLabel(w);
  const teams = [...new Set([...(w.teams || []), ...ls.map(l => l.team)])];
  const byTeam = teams.map(t => ({ t, ls: ls.filter(l => l.team === t).reverse() }));
  const canDel = isAdmin() || w.created_by === S.me.email;
  const logHtml = l => `<div class="log"><div class="lh"><span class="tag">${esc(l.team)}</span><span class="mono">${dot(l.log_date)}</span><span>${esc(nameOf(l.created_by))}</span><span class="sp"></span>
      <button class="btn sm" data-ledit="${l.id}">수정</button>${isAdmin() || l.created_by === S.me.email ? `<button class="btn sm danger" data-ldel="${l.id}">삭제</button>` : ''}</div>
    <div class="lg2"><div class="box"><b>한 일</b><p>${esc(l.done) || '<span class="muted">-</span>'}</p></div><div class="box"><b>할 일</b><p>${esc(l.todo) || '<span class="muted">-</span>'}</p></div>
    ${l.issue || l.action ? `<div class="box i"><b>미흡한 점</b><p>${esc(l.issue) || '-'}</p></div><div class="box a"><b>대응 방안</b><p>${esc(l.action) || '-'}</p></div>` : ''}</div></div>`;
  return `<div class="vhead"><button class="btn sm" id="wBack">← 업무 목록</button><span class="sp"></span><button class="btn" id="wEdit">업무 수정</button>${canDel ? '<button class="btn danger" id="wDel">삭제</button>' : ''}</div>
    <div class="wd"><div class="stack">
      <section class="panel"><div class="pb"><div class="muted" style="font-size:12.5px">O${o ? objNo(o) : '-'}. ${esc(o?.title || '')} › ${esc(s?.title || '')}</div>
        <h1 style="font-size:20px;margin:4px 0 10px;word-break:break-word">${esc(w.title)}</h1>
        <dl class="dl"><dt>실행팀</dt><dd>${(w.teams || []).map(t => `<span class="tag">${esc(t)}</span>`).join(' ')}</dd>
          <dt>기간</dt><dd class="mono">${dot(w.start)} ~ ${dot(w.due)}</dd>
          <dt>상태</dt><dd><span class="st ${st}">${st}</span> <b class="mono" style="margin-left:6px">${progressOf(w)}%</b></dd>
          ${w.note ? `<dt>설명</dt><dd style="white-space:pre-wrap">${esc(w.note)}</dd>` : ''}
          <dt>등록</dt><dd class="muted">${esc(nameOf(w.created_by))} · ${fmtDT(w.created_at)} / 수정 ${esc(nameOf(w.updated_by))} · ${fmtDT(w.updated_at)}</dd></dl></div></section>
      <section class="panel"><div class="tabs" role="tablist"><button data-tab="logs" aria-selected="${S.wTab === 'logs'}">팀별 한 일 · 할 일 (${ls.length})</button><button data-tab="time" aria-selected="${S.wTab === 'time'}">시간순</button></div>
        <div class="pb"><div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap"><button class="btn primary" id="lNew">+ 기록 입력</button><span class="muted" style="font-size:12.5px;align-self:center">팀을 선택해 한 일 · 할 일을 입력합니다. 여러 팀이 같은 업무에 각각 기록할 수 있습니다.</span></div>
        ${!ls.length ? '<div class="empty">아직 기록이 없습니다.</div>' : S.wTab === 'time' ? [...ls].reverse().map(logHtml).join('')
          : byTeam.map(({ t, ls }) => `<h3 style="font-size:14px;margin:6px 0 8px;display:flex;gap:8px;align-items:center">${esc(t)} <span class="tag">${ls.length}</span><span class="sp"></span><button class="btn sm" data-lteam="${esc(t)}">+ ${esc(t)} 기록</button></h3>${ls.map(logHtml).join('') || '<div class="empty" style="padding:10px">기록 없음</div>'}`).join('')}
        </div></section></div>
      <section class="panel"><div class="ph"><h2>결과물</h2><span class="tag">${os.length}</span></div><div class="pb">
        ${os.map(x => `<div class="out"><span class="ic ${x.kind === 'file' ? 'f' : ''}">${x.kind === 'file' ? '파일' : 'URL'}</span><div class="nm"><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a><div class="muted" style="font-size:11.5px">${x.team ? esc(x.team) + ' · ' : ''}${esc(nameOf(x.created_by))} · ${fmtDT(x.created_at)}${x.size ? ' · ' + nf(x.size / 1024) + 'KB' : ''}</div></div>${isAdmin() || x.created_by === S.me.email ? `<button class="iconbtn" data-odel="${x.id}" aria-label="삭제">×</button>` : ''}</div>`).join('') || '<div class="empty" style="padding:10px">등록된 결과물이 없습니다.</div>'}
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px">
          <div class="field"><label for="oTeam">결과물 실행팀</label><select class="input" id="oTeam">${teamOpts((w.teams || []).includes(S.me.team) ? S.me.team : (w.teams || [])[0] || '')}</select></div>
          <div class="drop" id="oDrop" tabindex="0">파일을 끌어다 놓거나 눌러서 선택<br><span style="font-size:11.5px">구글 드라이브 「${esc(C.driveFolder || '팜빌협력관리')}」 폴더에 저장 · 파일당 20MB</span></div>
          <input type="file" id="oFile" multiple hidden>
          <button class="btn" id="oLink">+ HTML·웹 링크 연결</button></div></div></section>
    </div>`;
}
function bindWorkDetail(w) {
  $('#wBack').onclick = () => { S.workSel = null; render(); };
  $('#wEdit').onclick = () => modalWork(w);
  if ($('#wDel')) $('#wDel').onclick = () => confirmBox('업무를 삭제할까요?', `‘${w.title}’의 기록·결과물 정보가 모두 삭제됩니다. (드라이브 파일은 남습니다)`, async () => { await q(sb.from('pm_works').delete().eq('id', w.id), '삭제했습니다.'); S.workSel = null; await reload(); });
  $$('[data-tab]').forEach(b => b.onclick = () => { S.wTab = b.dataset.tab; render(); });
  $('#lNew').onclick = () => modalLog(w);
  $$('[data-lteam]').forEach(b => b.onclick = () => modalLog(w, null, b.dataset.lteam));
  $$('[data-ledit]').forEach(b => b.onclick = () => modalLog(w, S.logs.get(b.dataset.ledit)));
  $$('[data-ldel]').forEach(b => b.onclick = () => confirmBox('기록을 삭제할까요?', '삭제하면 되돌릴 수 없습니다.', async () => { await q(sb.from('pm_work_logs').delete().eq('id', b.dataset.ldel), '삭제했습니다.'); await reload(); }));
  $$('[data-odel]').forEach(b => b.onclick = () => confirmBox('결과물을 목록에서 삭제할까요?', '드라이브에 저장된 파일은 지워지지 않습니다.', async () => { await q(sb.from('pm_outputs').delete().eq('id', b.dataset.odel), '삭제했습니다.'); await reload(); }));
  const drop = $('#oDrop'), fi = $('#oFile');
  drop.onclick = () => fi.click(); drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') fi.click(); };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); uploadFiles(w, [...e.dataTransfer.files]); };
  fi.onchange = () => uploadFiles(w, [...fi.files]);
  $('#oLink').onclick = () => modalLink(w);
}
function modalLog(w, l, team) {
  const ts = [...new Set([...(w.teams || []), ...(l ? [l.team] : [])])];
  const def = l?.team || team || (ts.includes(S.me.team) ? S.me.team : ts[0] || '');
  openModal(`<form id="fL"><div class="mh"><h2>${l ? '기록 수정' : '한 일 · 할 일 입력'}</h2><span class="muted" style="font-size:12.5px">${esc(clip(w.title, 40))}</span></div><div class="mb">
    <div class="g2"><div class="field"><label for="l_t">실행팀</label><select class="input" id="l_t" required>${ts.map(t => `<option ${t === def ? 'selected' : ''}>${esc(t)}</option>`).join('')}<optgroup label="기타 협력팀">${S.teams.filter(t => t.active && !ts.includes(t.name)).map(t => `<option>${esc(t.name)}</option>`).join('')}</optgroup></select></div>
      <div class="field"><label for="l_d">기록일</label><input class="input" id="l_d" type="date" required value="${l?.log_date || TODAY()}"></div></div>
    <div class="g2"><div class="field"><label for="l_done">한 일</label><textarea class="input" id="l_done" rows="6" placeholder="- 한 줄에 한 항목">${esc(l?.done || '')}</textarea></div>
      <div class="field"><label for="l_todo">할 일</label><textarea class="input" id="l_todo" rows="6" placeholder="- 한 줄에 한 항목">${esc(l?.todo || '')}</textarea></div></div>
    <div class="g2"><div class="field"><label for="l_iss">미흡한 점 (선택)</label><textarea class="input" id="l_iss" rows="3">${esc(l?.issue || '')}</textarea></div>
      <div class="field"><label for="l_act">대응 방안 (선택)</label><textarea class="input" id="l_act" rows="3">${esc(l?.action || '')}</textarea></div></div>
    <div class="g2"><div class="field"><label for="l_st">업무 상태</label><select class="input" id="l_st">${STATUS.map(s => `<option ${s === w.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label for="l_p">업무 진척도 <b id="l_pv">${w.progress}%</b></label><input id="l_p" type="range" min="0" max="100" step="5" value="${w.progress}"></div></div>
    <div class="err" id="l_err"></div></div>
    <div class="mf"><span class="muted" style="font-size:12px">미흡한 점·대응 방안은 보고서 '업무 성과'에 함께 정리됩니다.</span><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`, true);
  $('#l_p').oninput = e => $('#l_pv').textContent = e.target.value + '%';
  $('#l_st').onchange = e => { if (e.target.value === '완료') { $('#l_p').value = 100; $('#l_pv').textContent = '100%'; } };
  $('#fL').onsubmit = async e => { e.preventDefault();
    const v = { team: $('#l_t').value, log_date: $('#l_d').value, done: $('#l_done').value.trim(), todo: $('#l_todo').value.trim(), issue: $('#l_iss').value.trim(), action: $('#l_act').value.trim() };
    if (!v.done && !v.todo) return $('#l_err').textContent = '한 일 또는 할 일을 입력하세요.';
    await q(l ? sb.from('pm_work_logs').update(v).eq('id', l.id) : sb.from('pm_work_logs').insert({ ...v, work_id: w.id }));
    const ws = { status: $('#l_st').value, progress: +$('#l_p').value };
    if (ws.status !== w.status || ws.progress !== w.progress) await q(sb.from('pm_works').update(ws).eq('id', w.id));
    toast('기록을 저장했습니다.'); closeModal(); await reload(); };
}
function modalLink(w) {
  openModal(`<form id="fLk"><div class="mh"><h2>HTML·웹 링크 연결</h2></div><div class="mb">
    <div class="field"><label for="k_url">주소 (https://…)</label><input class="input" id="k_url" type="url" required placeholder="https://doctorville.github.io/…"></div>
    <div class="field"><label for="k_nm">표시 이름</label><input class="input" id="k_nm" maxlength="150" placeholder="비우면 주소로 표시"></div>
    <div class="field"><label for="k_tm">실행팀</label><select class="input" id="k_tm">${teamOpts($('#oTeam')?.value || '')}</select></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">연결</button></div></form>`);
  $('#fLk').onsubmit = async e => { e.preventDefault();
    const url = $('#k_url').value.trim(); if (!/^https?:\/\//i.test(url)) return toast('http:// 또는 https:// 로 시작하는 주소를 입력하세요.');
    await q(sb.from('pm_outputs').insert({ work_id: w.id, kind: 'link', url, name: $('#k_nm').value.trim() || url, team: $('#k_tm').value }), '링크를 연결했습니다.'); closeModal(); await reload(); };
}
const b64 = f => new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => ng(r.error); r.readAsDataURL(f); });
async function uploadFiles(w, files) {
  if (!files.length) return;
  if (!C.driveUploadUrl) return toast('드라이브 업로드 주소가 설정되지 않았습니다. 관리자가 config.js 의 driveUploadUrl 을 입력해야 합니다. 지금은 링크 연결을 사용하세요.', 7000);
  const team = $('#oTeam')?.value || '';
  const big = files.filter(f => f.size > 20 * 1024 * 1024); if (big.length) return toast('파일당 20MB 이하만 올릴 수 있습니다: ' + big.map(f => f.name).join(', '), 6000);
  let ok = 0;
  for (const [i, f] of files.entries()) {
    toast(`업로드 중 (${i + 1}/${files.length}) ${f.name}`, 60000);
    try {
      const { data } = await sb.auth.getSession(); const token = data.session?.access_token; if (!token) throw new Error('로그인이 만료되었습니다.');
      const r = await fetch(C.driveUploadUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, name: f.name, mime: f.type || 'application/octet-stream', b64: await b64(f), team, work: w.title }) });
      const j = await r.json(); if (!j.ok) throw new Error(j.error || '업로드 실패');
      await q(sb.from('pm_outputs').insert({ work_id: w.id, kind: 'file', team, name: j.file.name, url: j.file.url, drive_id: j.file.id, size: j.file.size, mime: j.file.mime }));
      ok++;
    } catch (e) { toast(`${f.name}: ${e.message || e}`, 6000); await new Promise(r => setTimeout(r, 1500)); }
  }
  if (ok) { await reload(`결과물 ${ok}건을 드라이브에 저장했습니다.`); }
}

// ════════════════════════════════════════════════════════════
// 팜빌 지표 — 닥터빌 대시보드(Nhost datasets)에서 월별 집계 → pm_metrics 저장
//   회원정보: api|get|pv (snap.monthlySeries) · 활동성: api|activityPv (activity.monthly) · 포인트: file|data/pv_points.enc.json
// ════════════════════════════════════════════════════════════
const DASH_STORE = 'pv-collab.dash.session';
const dashBase = svc => `https://${C.dashNhostSubdomain}.${svc}.${C.dashNhostRegion}.nhost.run/v1`;
async function dashToken() {
  let s = null; try { s = JSON.parse(localStorage.getItem(DASH_STORE) || 'null'); } catch {}
  if (!s) return null;
  if (s.expiresAt - Date.now() > 60000) return s.accessToken;
  const r = await fetch(dashBase('auth') + '/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }) });
  if (!r.ok) { localStorage.removeItem(DASH_STORE); return null; }
  const j = await r.json(); const n = { accessToken: j.accessToken, refreshToken: j.refreshToken, expiresAt: Date.now() + Number(j.accessTokenExpiresIn || 900) * 1000, user: s.user };
  localStorage.setItem(DASH_STORE, JSON.stringify(n)); return n.accessToken;
}
const paDate = v => { if (typeof v !== 'string') return v; const m = /^(\d{4})\s*[.\-\/]\s*(\d{1,2})(?:\s*[.\-\/]\s*(\d{1,2}))?\.?$/.exec(v.trim()); return m ? m[1] + '-' + pad(m[2]) + (m[3] ? '-' + pad(m[3]) : '') : v; };
const paN = v => { if (v == null || v === '') return null; if (typeof v === 'number') return v; const t = String(v).replace(/[,%+\s]/g, ''); return t !== '' && !isNaN(t) ? +t : null; };
const paRows = t => !t || !t.cols ? [] : t.rows.map(r => { const o = {}; t.cols.forEach((c, i) => { o[c] = paDate(r[i]); }); return o; });
function buildPvMetrics(rows) {
  const by = Object.fromEntries(rows.map(r => [r.key, r]));
  const out = { v: 1, members: {}, activity: {}, points: {}, meta: {} };
  const mem = by['api|get|pv']?.data?.snap;
  (mem?.monthlySeries || []).forEach(x => { const m = String(x.month || x.period || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(m)) out.members[m] = { new: paN(x.new ?? x.newMonth), cum: paN(x.cumulative ?? x.cum ?? x.total) }; });
  out.meta.memberAt = mem?.monthly?.asOf || mem?.week || by['api|get|pv']?.fetched_at || null;
  const act = by['api|activityPv']?.data?.activity || by['file|data/pv_activity.enc.json']?.data;
  paRows(act?.monthly).forEach(r => {
    if (r['구분'] && r['구분'] !== '전체') return;
    const m = String(r['월'] || '').slice(0, 7); if (!/^\d{4}-\d{2}$/.test(m)) return;
    out.activity[m] = { mau: paN(r['MAU']), visits: paN(r['방문수']), views: paN(r['조회수']), newU: paN(r['신규']), partial: r['상태'] === '진행중' };
  });
  out.meta.actAt = act?.fetchedAt || by['api|activityPv']?.fetched_at || null;
  const pt = by['file|data/pv_points.enc.json']?.data;
  (pt?.months || []).forEach((m, i) => { out.points[m] = { earn: paN(pt.earn?.amt?.[i]), use: paN(pt.use?.amt?.[i]) }; });
  out.meta.ptsAt = pt?.generatedAtKst || by['file|data/pv_points.enc.json']?.fetched_at || null;
  out.meta.found = { members: !!Object.keys(out.members).length, activity: !!Object.keys(out.activity).length, points: !!Object.keys(out.points).length };
  return out;
}
async function syncMetrics() {
  const btn = $('#mSync'); const lbl = btn?.textContent;
  try {
    let tok = await dashToken();
    if (!tok) { toast('별도 창에서 닥터빌 대시보드 계정으로 로그인해 주세요.', 5000); await openLogin('dash'); tok = await dashToken(); if (!tok) return toast('대시보드 로그인이 필요합니다.'); }
    if (btn) { btn.disabled = true; btn.textContent = '불러오는 중…'; }
    const keys = ['api|get|pv', 'api|activityPv', 'file|data/pv_activity.enc.json', 'file|data/pv_points.enc.json'];
    const r = await fetch(dashBase('graphql'), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ query: 'query($k:[String!]!){datasets(where:{key:{_in:$k}}){key data fetched_at}}', variables: { k: keys } }) });
    const j = await r.json();
    if (j.errors) throw new Error(j.errors[0]?.message || '대시보드 조회 실패');
    const rows = j.data?.datasets || [];
    if (!rows.length) throw new Error('대시보드에 팜빌 저장본이 없거나 조회 권한이 없습니다. (대시보드 내부 담당자 계정 필요 · 대시보드에서 팜빌 메뉴를 한 번 열어 저장본을 만들어 주세요)');
    const M = buildPvMetrics(rows);
    await q(sb.from('pm_metrics').upsert({ key: 'pv', data: M, updated_at: new Date().toISOString(), updated_by: S.me.email }));
    const miss = Object.entries({ members: '회원정보', activity: '활동성', points: '포인트' }).filter(([k]) => !M.meta.found[k]).map(x => x[1]);
    await reload(miss.length ? `지표를 저장했습니다. (대시보드에 없는 항목: ${miss.join(', ')})` : '팜빌 회원정보·활동성·포인트 지표를 저장했습니다.');
  } catch (e) { toast('지표를 불러오지 못했습니다: ' + (e.message || e), 8000); if (btn) { btn.disabled = false; btn.textContent = lbl; } }
}

// ════════════════════════════════════════════════════════════
// 보고서 — tf-worklog 보고서 방식 (보고의 건 양식 · 보고요약 박스 · 섹션 본문 표기 · 실적 표+선형 그래프 · 참고자료 · Word)
// ════════════════════════════════════════════════════════════
function agg(vals, how) { const v = vals.filter(x => x != null); if (!v.length) return null; if (how === 'sum') return v.reduce((a, b) => a + b, 0); if (how === 'avg') return v.reduce((a, b) => a + b, 0) / v.length; for (let i = vals.length - 1; i >= 0; i--) if (vals[i] != null) return vals[i]; return null; }
const pct = (a, b) => a == null || b == null || !b ? null : (a - b) / Math.abs(b) * 100;
const pctTxt = p => p == null ? '-' : (p > 0 ? '+' : '') + p.toFixed(1) + '%';
const bigP = v => v == null ? '-' : Math.abs(v) >= 1e8 ? (v / 1e8).toFixed(1) + '억P' : Math.abs(v) >= 1e4 ? nf(v / 1e4, 0) + '만P' : nf(v) + 'P';
function buildMetrics(M, e) {
  const Y = +e.slice(0, 4), Mo = +e.slice(5, 7), LY = Y - 1, now = new Date(), partial = Y === now.getFullYear() && Mo === now.getMonth() + 1, mk = (y, m) => `${y}-${pad(m)}`, months = [...Array(Mo)].map((_, i) => i + 1);
  if (!M) return { body: '1) 지표 데이터 없음\n※ 팜빌 지표가 아직 저장되지 않았음. 홈 → 팜빌 지표 → ‘대시보드에서 불러오기’ 실행 후 다시 생성 필요', tables: [], sum: null };
  const g = (src, y, m, f) => { const o = M[src]?.[mk(y, m)]; return o == null ? null : (o[f] ?? null); };
  const D = [ // [표 라벨, 소스, 필드, 표시 나눗수, 소수, 누계 방식]
    ['신규 회원(명)', 'members', 'new', 1, 0, 'sum'],
    ['누적 회원(명)', 'members', 'cum', 1, 0, 'last'],
    ['MAU(명)', 'activity', 'mau', 1, 0, 'avg'],
    ['방문수(회)', 'activity', 'visits', 1, 0, 'sum'],
    ['조회수(회)', 'activity', 'views', 1, 0, 'sum'],
    ['포인트 적립(천P)', 'points', 'earn', 1e3, 0, 'sum'],
    ['포인트 사용(천P)', 'points', 'use', 1e3, 0, 'sum']];
  const R = D.map(([label, src, f, div, dec, how]) => { const cur = months.map(m => g(src, Y, m, f)), prev = months.map(m => g(src, LY, m, f));
    const both = months.map((_, i) => cur[i] != null && prev[i] != null && !(partial && i === Mo - 1)); const n = both.filter(Boolean).length;
    const ytdC = agg(cur.map((v, i) => both[i] ? v : null), how), ytdP = agg(prev.map((v, i) => both[i] ? v : null), how);
    return { label, div, dec, how, cur, prev, all: agg(cur, how), ytdC: n ? ytdC : agg(cur, how), ytdP: n ? ytdP : null, n, lastBoth: both.lastIndexOf(true) + 1, has: cur.some(v => v != null) }; });
  const cell = (v, r) => v == null ? '-' : nf(v / r.div, r.dec);
  const by = l => R.find(r => r.label.startsWith(l));
  const rowsOf = r => { const tot = arr => cell(agg(arr, r.how), r); return [
    [r.label, String(Y), ...r.cur.map(v => cell(v, r)), tot(r.cur)],
    ['', String(LY), ...r.prev.map(v => cell(v, r)), tot(r.prev)],
    ['', '증감률', ...months.map((m, i) => pctTxt(pct(r.cur[i], r.prev[i]))), pctTxt(r.ytdP == null ? null : pct(r.ytdC, r.ytdP))]]; };
  const SETS = [['① 회원정보', ['신규', '누적']], ['② 활동성', ['MAU', '방문수', '조회수']], ['③ 포인트', ['포인트 적립', '포인트 사용']]];
  const sets = SETS.map(([title, keys]) => { const rs = keys.map(by).filter(r => r.has || r.prev.some(v => v != null));
    return { title: `${title} (${Y}년 1~${Mo}월, 전년 동월 비교)`, head: ['구분', '연도', ...months.map(m => m + '월'), '누계'], rows: rs.flatMap(rowsOf), charts: rs.map((r, i) => ({ title: r.label, rows: [i * 3, i * 3 + 1] })) }; }).filter(t => t.rows.length);
  const t2 = { title: '전년 동기 대비 (양년 모두 집계된 달 기준 누계)', head: ['구분', '기준', String(LY), String(Y), '증감', '증감률'], rows: R.filter(r => r.has).map(r => {
    const basis = r.n ? `1~${r.lastBoth}월 ${r.how === 'sum' ? '합계' : r.how === 'avg' ? '월평균' : '말'}` : '전년 자료 없음';
    return [r.label, basis, r.ytdP == null ? '-' : cell(r.ytdP, r), cell(r.ytdC, r), r.ytdP == null || r.ytdC == null ? '-' : ((r.ytdC - r.ytdP >= 0 ? '+' : '') + nf((r.ytdC - r.ytdP) / r.div, r.dec)), pctTxt(r.ytdP == null ? null : pct(r.ytdC, r.ytdP))]; }) };
  const cmp = (r, fmt) => r.ytdP == null ? '' : ` (1~${r.lastBoth}월 기준 전년 동기 ${fmt(r.ytdP)} → ${fmt(r.ytdC)}, ${pctTxt(pct(r.ytdC, r.ytdP))})`;
  const nm = v => nf(v) + '명', cnt = v => nf(v) + '회';
  const nw = by('신규'), cm = by('누적'), ma = by('MAU'), vs = by('방문수'), vw = by('조회수'), pe = by('포인트 적립'), pu = by('포인트 사용');
  const L = [`1) ${Y}년 누계 지표 (1~${Mo}월)`,
    `① 회원정보 : 신규 가입 ${nm(nw.all)}${cmp(nw, nm)}, 누적 회원 ${nm(cm.all)}${cm.ytdP != null ? ` (전년 동월 대비 ${pctTxt(pct(cm.ytdC, cm.ytdP))})` : ''}`,
    `② 활동성 : 월평균 MAU ${nm(ma.all)}${cmp(ma, nm)}, 방문수 ${cnt(vs.all)}, 조회수 ${cnt(vw.all)}`,
    `③ 포인트 : 적립 ${bigP(pe.all)}${cmp(pe, bigP)}, 사용 ${bigP(pu.all)}${cmp(pu, bigP)}`,
    `2) 지표별 월별 추이 : 아래 그래프·표 참조 (실선 ${Y}년, 점선 ${LY}년)`,
    `※ 출처 : 닥터빌 대시보드 팜빌 회원정보·활동성·포인트 · 저장 ${M.syncedAt ? fmtDT(M.syncedAt) : '-'}`,
    `※ 표의 누계 : 신규 회원·방문수·조회수·포인트는 합계, MAU는 월평균, 누적 회원은 최종월 값`,
    `※ 미집계 달은 ‘-’${partial ? `, ${Mo}월은 집계 중인 부분 수치` : ''}이며, 전년 동기 비교는 양년 모두 마감된 달만 합산함`];
  const yo = r => r.ytdP != null ? `(전년 동기 대비 ${pctTxt(pct(r.ytdC, r.ytdP))})` : '';
  const sum = `${Y}년 1~${Mo}월 팜빌 신규 회원 ${nm(nw.all)}${yo(nw)}, 누적 ${nm(cm.all)}, 월평균 MAU ${nm(ma.all)}${yo(ma)}, 포인트 사용 ${bigP(pu.all)}${yo(pu)}임`;
  return { body: L.join('\n'), tables: [...sets, t2], sum };
}

// 보고 기간 업무 → 목표 › 실행전략 › 업무 › 팀별 기록 (요약 재료)
function collectFacts(s, e, team) {
  const days = Math.round((pYmd(e) - pYmd(s)) / 864e5) + 1, ne = ymd(addDays(pYmd(e), days));
  const inT = w => !team || (w.teams || []).includes(team);
  const recs = [...S.logs.values()].filter(l => l.log_date >= s && l.log_date <= e && (!team || l.team === team));
  const W = w => ({ w, status: stLabel(w), records: recs.filter(l => l.work_id === w.id).sort((a, b) => (a.log_date + a.team).localeCompare(b.log_date + b.team)), outs: outsOf(w.id).filter(o => (!team || o.team === team) && o.created_at.slice(0, 10) >= s && o.created_at.slice(0, 10) <= e) });
  const objs = [...S.objectives.values()].sort((a, b) => a.year - b.year || a.sort - b.sort);
  const goals = objs.map(o => ({ o, strs: strsOf(o.id).map(st => ({ s: st, works: worksOfStr(st.id).filter(inT).map(W).filter(x => x.records.length || x.outs.length || (x.w.status === '완료' && x.w.due && x.w.due >= s && x.w.due <= e)) })).filter(x => x.works.length) })).filter(g => g.strs.length);
  const all = [...S.works.values()].filter(inT);
  const overdue = all.filter(w => isLate(w) && w.due <= e).sort((a, b) => a.due.localeCompare(b.due));
  const next = all.filter(w => w.status !== '완료' && w.due && w.due > e && w.due <= ne).sort((a, b) => a.due.localeCompare(b.due));
  return { period: { s, e, days }, ne, team, goals, recs, overdue, next, teamsN: new Set(recs.map(r => r.team)).size };
}
const stDue = (st, due) => { const x = [st, due ? '종료일 ' + md(due) : ''].filter(Boolean).join(', '); return x ? ` (${x})` : ''; };
// [목표] › 1. 실행전략 › 1) 업무 › 한 일 / 할 일 / 미흡한 점 / 대응 방안 › (1) [팀] 항목  (기록 원문 그대로)
function perfBody(F) {
  const L = [];
  F.goals.forEach(({ o, strs }) => {
    if (L.length) L.push(''); L.push(`[${o.title}]`);
    strs.forEach(({ s, works }, si) => { L.push(`${si + 1}. ${s.title}${s.teams?.length ? ' (' + s.teams.join('·') + ')' : ''}`);
      works.forEach(({ w, status, records, outs }, wi) => { L.push(`${wi + 1}) ${w.title}${stDue([(w.teams || []).join('·'), status + ' ' + progressOf(w) + '%'].join(', '), w.due)}`);
        const part = (lab, k) => { const it = records.flatMap(r => lines(r[k]).map(x => `[${r.team}] ${x}`)); if (it.length) { L.push(lab); it.forEach((x, i) => L.push(`(${i + 1}) ${x}`)); } };
        part('한 일', 'done'); part('할 일', 'todo'); part('미흡한 점', 'issue'); part('대응 방안', 'action');
        if (outs.length) { L.push('결과물'); outs.forEach((x, i) => L.push(`(${i + 1}) [${x.team || '-'}] ${x.name}`)); } }); }); });
  return L.length ? L.join('\n') : '보고 기간에 입력된 업무 기록 없음';
}
function planBody(F) {
  const L = [];
  if (F.overdue.length) { L.push('1) 종료일 경과(지연) 업무'); F.overdue.forEach((w, i) => L.push(`(${i + 1}) ${strOfWork(w)?.title || ''} › ${w.title}${stDue((w.teams || []).join('·'), w.due)}`)); }
  if (F.next.length) { L.push(`${F.overdue.length ? '2' : '1'}) 차기 종료 예정 업무 (~${dot(F.ne)})`);
    F.next.forEach((w, i) => { const ls = logsOf(w.id); let todo = ''; for (let j = ls.length - 1; j >= 0; j--) if (ls[j].todo && (!F.team || ls[j].team === F.team)) { todo = lines(ls[j].todo)[0] || ''; break; } L.push(`(${i + 1}) ${w.title}${stDue((w.teams || []).join('·'), w.due)}${todo ? ' — ' + todo : ''}`); }); }
  return L.length ? L.join('\n') : '지연 업무와 차기 종료 예정 업무 없음';
}
function draftReport(title, s, e, team) {
  const F = collectFacts(s, e, team), works = F.goals.flatMap(g => g.strs.flatMap(x => x.works));
  const by = k => works.filter(x => x.status === k).length;
  const pLabel = `${dot(s)} ~ ${dot(e)}`, who = team || '협력팀 전체';
  const issues = F.recs.filter(r => r.issue).length;
  const summary = [];
  summary.push(works.length ? `보고 기간(${pLabel}) ${who}은(는) 실행전략 ${F.goals.reduce((n, g) => n + g.strs.length, 0)}개 하위 업무 ${works.length}건(완료 ${by('완료')}, 진행 ${by('진행')}, 지연 ${by('지연')}, 대기·보류 ${by('대기') + by('보류')})을 수행했으며 업무 기록은 ${F.recs.length}건(${F.teamsN}개 팀)임` : `보고 기간(${pLabel})에 기록된 ${who} 업무는 없음`);
  { const tc = {}; F.recs.forEach(r => tc[r.team] = (tc[r.team] || 0) + 1); const t = Object.entries(tc).sort((a, b) => b[1] - a[1]); if (t.length > 1) summary.push(`팀별 기록은 ${t.map(([k, v]) => `${k} ${v}건`).join(', ')}임`); }
  { const dn = works.filter(x => x.status === '완료').map(x => x.w.title); if (dn.length) summary.push(`완료 업무는 ${dn.slice(0, 3).join(', ')}${dn.length > 3 ? ` 외 ${dn.length - 3}건` : ''}임`); }
  if (issues) summary.push(`미흡한 점 ${issues}건이 보고되었으며 대응 방안을 3장 업무 성과에 수합함`);
  if (F.next.length) summary.push(`차기 종료 예정 업무는 ${F.next.slice(0, 3).map(w => w.title).join(', ')}${F.next.length > 3 ? ` 외 ${F.next.length - 3}건` : ''}이며 ${dot(F.ne)}까지 진행 예정임`);
  if (F.overdue.length) summary.push(`종료일 경과 업무 ${F.overdue.length}건(${F.overdue.slice(0, 2).map(w => w.title).join(', ')}${F.overdue.length > 2 ? ' 등' : ''})은 일정 재조정이 필요함`);
  const MT = buildMetrics(S.metrics, e); if (MT.sum) summary.unshift(MT.sum);
  const sec = [];
  sec.push({ title: '1. 보고 개요', body: [`① 보고 기간 : ${pLabel} (${F.period.days}일)`, `② 대상 : ${who} (기록 팀 ${F.teamsN}개)`, `③ 업무 집계 기준 : 업무 기록일·결과물 등록일·완료 업무 종료일 기준`, `④ 지표 집계 기준 : ${e.slice(0, 4)}년 1월 ~ ${+e.slice(5, 7)}월 (닥터빌 대시보드 팜빌 월별 집계)`].join('\n') });
  sec.push({ title: '2. 지표 관리', body: MT.body, tables: MT.tables });
  sec.push({ title: '3. 업무 성과 (실행전략별)', body: perfBody(F) });
  sec.push({ title: '4. 향후 계획 및 이슈', body: planBody(F) });
  const appendix = [];
  if (works.length) appendix.push({ title: '업무 목록', head: ['목표', '실행전략', '업무', '실행팀', '기간', '상태', '진척'], rows: F.goals.flatMap(g => g.strs.flatMap(x => x.works.map(y => [clip(g.o.title, 24), x.s.title, y.w.title, (y.w.teams || []).join(', '), `${dot(y.w.start)}~${dot(y.w.due)}`, y.status, progressOf(y.w) + '%']))) });
  if (F.recs.length) appendix.push({ title: '업무 기록', head: ['기록일', '팀', '업무', '한 일', '할 일'], rows: F.recs.map(r => [dot(r.log_date), r.team, S.works.get(r.work_id)?.title || '', clip(r.done, 70), clip(r.todo, 70)]).sort((a, b) => a[0].localeCompare(b[0])) });
  const outs = works.flatMap(x => x.outs.map(o => [x.w.title, o.team || '-', o.kind === 'file' ? '파일' : '링크', o.name, o.url]));
  if (outs.length) appendix.push({ title: '결과물', head: ['업무', '팀', '구분', '이름', '주소'], rows: outs });
  return { v: 1, title, period: { s, e }, team, dateLine: `보고일 : ${korDate(new Date())}`, metaLine: `보고기간 : ${pLabel} · 대상 : ${who}`, summary, sections: sec, appendix };
}

// 본문 표기 → HTML
const LBL = /^(한 일|할 일|미흡한 점|대응 방안|결과물)$/;
const lblCls = t => t === '미흡한 점' ? 'i' : t === '대응 방안' ? 'a' : '';
function bodyHtml(text) { let deep = false;
  return String(text || '').split('\n').map(l => { const t = l.trim(); if (!t) return '<div class="rb-gap"></div>';
    if (/^\[[^\]]+\]$/.test(t)) { deep = true; return `<p class="rb-cat">${esc(t)}</p>`; }
    if (/^\d+\.\s/.test(t)) { deep = true; return `<p class="rb-goal">${esc(t)}</p>`; }
    if (/^\d+\)\s*/.test(t)) return `<p class="${deep ? 'rb-work' : 'rb-sub'}">${esc(t)}</p>`;
    if (LBL.test(t)) return `<p class="rb-lbl ${lblCls(t)}">${esc(t)}</p>`;
    if (/^\(\d+\)/.test(t)) return `<p class="rb-item">${esc(t)}</p>`;
    if (/^[①-⑳]/.test(t)) return `<p class="rb-num">${esc(t)}</p>`;
    if (/^[-•]\s*/.test(t)) return `<p class="rb-bul">${esc(t.replace(/^[-•]\s*/, ''))}</p>`;
    if (/^※/.test(t)) return `<p class="rb-note">${esc(t)}</p>`;
    return `<p class="rb-p">${esc(t)}</p>`; }).join('');
}
// 표 값 → 선형 그래프 (표를 고치면 그래프도 따라 바뀜)
const cNum = c => { const v = String(c ?? '').replace(/[,\s]/g, ''); return v === '' || v === '-' || !isFinite(+v) ? null : +v; };
function chartSvg(t, c, W = 640, H = 230) {
  const n = t.head.length - 3; if (n < 1) return ''; const labels = t.head.slice(2, 2 + n);
  const ser = c.rows.map((ri, k) => ({ name: (t.rows[ri] || [])[1] || '', vals: ((t.rows[ri] || []).slice(2, 2 + n)).map(cNum), txt: ((t.rows[ri] || []).slice(2, 2 + n)).map(x => String(x ?? '')), k })).filter(x => x.vals.some(v => v != null));
  if (!ser.length) return '';
  const all = ser.flatMap(x => x.vals).filter(v => v != null); let lo = Math.min(...all), hi = Math.max(...all); if (lo === hi) { lo -= Math.abs(lo) * .1 || 1; hi += Math.abs(hi) * .1 || 1; }
  const pd = (hi - lo) * .18; lo -= pd; hi += pd;
  const L = 16, R = 16, T = 34, B = 28, pw = W - L - R, ph = H - T - B, x = i => L + (n === 1 ? pw / 2 : pw * (i + .5) / n), y = v => T + ph * (1 - (v - lo) / (hi - lo));
  const COL = ['#2872ff', '#9AA5B4'], fs = n > 10 ? 9.5 : 10.5;
  let g = `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/><text x="${L}" y="18" font-size="12.5" font-weight="700" fill="#13213b">${esc(c.title)}</text>`;
  ser.forEach((s_, k) => { const lx = W - R - (ser.length - k) * 78; g += `<line x1="${lx}" y1="14" x2="${lx + 18}" y2="14" stroke="${COL[k] || '#666'}" stroke-width="2" ${k ? 'stroke-dasharray="4 3"' : ''}/><circle cx="${lx + 9}" cy="14" r="3" fill="${k ? '#fff' : COL[0]}" stroke="${COL[k] || '#666'}" stroke-width="1.6"/><text x="${lx + 23}" y="18" font-size="11" fill="#333">${esc(s_.name)}</text>`; });
  g += `<line x1="${L}" y1="${T + ph}" x2="${W - R}" y2="${T + ph}" stroke="#c9d1de"/>`;
  labels.forEach((m, i) => { g += `<text x="${x(i)}" y="${H - 9}" font-size="11" fill="#555" text-anchor="middle">${esc(m)}</text>`; });
  ser.forEach(s_ => { const col = COL[s_.k] || '#666'; let d = ''; s_.vals.forEach((v, i) => { if (v == null) return; d += (d && s_.vals[i - 1] != null ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); });
    g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${s_.k ? 1.6 : 2.2}" ${s_.k ? 'stroke-dasharray="5 3"' : ''}/>`; });
  ser.forEach(s_ => { const col = COL[s_.k] || '#666'; s_.vals.forEach((v, i) => { if (v == null) return;
    const other = ser.find(o => o !== s_)?.vals[i], above = other == null || v >= other;
    g += `<circle cx="${x(i)}" cy="${y(v)}" r="3.2" fill="${s_.k ? '#fff' : col}" stroke="${col}" stroke-width="1.6"/>`;
    g += `<text x="${x(i)}" y="${above ? y(v) - 7 : y(v) + 14}" font-size="${fs}" fill="${s_.k ? '#6b7686' : '#13213b'}" font-weight="${s_.k ? 400 : 700}" text-anchor="middle">${esc(s_.txt[i])}</text>`; }); });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="'Malgun Gothic','맑은 고딕','Apple SD Gothic Neo',sans-serif" role="img" aria-label="${esc(c.title)} 월별 추이">${g}</svg>`;
}
const chartsHtml = t => (t.charts || []).length ? `<div class="rd-charts">${t.charts.map(c => `<div class="rd-chart">${chartSvg(t, c)}</div>`).join('')}</div>` : '';
const tblHtml = t => `<p class="rd-th">${esc(t.title)}</p>${chartsHtml(t)}<div class="tblwrap"><table class="rd-tbl ${t.head.length > 8 ? 'wide' : ''}"><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(row => `<tr>${row.map((c, ci) => `<td class="${ci > 1 && t.head.length > 4 && t.charts ? 'num' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const cellHtml = c => /^https?:\/\//.test(String(c)) ? `<a href="${esc(c)}" target="_blank" rel="noopener noreferrer">${esc(clip(c, 40))}</a>` : esc(c);
function docHtml(r) {
  return `<article class="rdoc">
    <h2 class="rd-title">${esc(r.title)}</h2>
    <p class="rd-meta">${esc(r.dateLine || '')}</p><p class="rd-meta">${esc(r.metaLine || '')}</p>
    ${(r.summary || []).filter(x => String(x).trim()).length ? `<div class="rd-box"><p class="rd-boxh">■ 보고요약</p>${r.summary.filter(x => String(x).trim()).map((x, i) => `<p class="rd-sum">${i + 1}. ${esc(x)}</p>`).join('')}</div>` : ''}
    ${(r.sections || []).map(s => `<h3 class="rd-h">${esc(s.title)}</h3>${bodyHtml(s.body)}${(s.tables || []).map(tblHtml).join('')}`).join('')}
    ${(r.appendix || []).length ? `<h3 class="rd-h">■ 참고자료</h3>${r.appendix.map((t, i) => `<p class="rd-th">${i + 1}. ${esc(t.title)}</p><div class="tblwrap"><table class="rd-tbl"><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(row => `<tr>${row.map(c => `<td>${cellHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}` : ''}
  </article>`;
}
function editHtml(d) {
  const ta = (id, val, rows) => `<textarea class="input re-ta" id="${id}" rows="${rows}">${esc(val)}</textarea>`;
  return `<div class="rdoc redit">
    <div class="field"><label for="re_title">제목</label><input class="input re-title" id="re_title" value="${esc(d.title)}"></div>
    <div class="g2"><div class="field"><label for="re_date">보고일 줄</label><input class="input" id="re_date" value="${esc(d.dateLine || '')}"></div>
      <div class="field"><label for="re_meta">기간·대상 줄</label><input class="input" id="re_meta" value="${esc(d.metaLine || '')}"></div></div>
    <div class="field"><label for="re_sum">■ 보고요약 (한 줄에 한 항목, 번호는 자동)</label>${ta('re_sum', (d.summary || []).join('\n'), 6)}</div>
    <p class="re-hint">본문 표기 : <b>[목표]</b> · <b>1. 실행전략</b> · <b>1) 업무·소제목</b> · <b>한 일 / 할 일 / 미흡한 점 / 대응 방안</b> · <b>(1) 항목</b> · <b>① 번호 항목</b> · <b>- 하위 항목</b> · <b>※ 주석</b> · 그 외는 일반 문단</p>
    ${(d.sections || []).map((s, i) => `<section class="re-sec"><div class="re-sech"><input class="input re-st" id="re_st_${i}" value="${esc(s.title)}" aria-label="섹션 제목">
      <button class="iconbtn" data-secup="${i}" aria-label="위로" ${i === 0 ? 'disabled' : ''}>↑</button><button class="iconbtn" data-secdn="${i}" aria-label="아래로" ${i === d.sections.length - 1 ? 'disabled' : ''}>↓</button><button class="btn sm danger" data-secdel="${i}">섹션 삭제</button></div>
      ${ta('re_sb_' + i, s.body, Math.min(18, Math.max(4, String(s.body).split('\n').length + 1)))}
      ${(s.tables || []).map((t, ti) => `<div class="re-stbl"><div class="re-sech"><input class="input re-st" id="re_s${i}_tt_${ti}" value="${esc(t.title)}" aria-label="표 제목"><button class="btn sm danger" data-stdel="${i}:${ti}">표 삭제</button></div>${(t.charts || []).length ? `<p class="re-hint">그래프 ${t.charts.length}개는 이 표의 값으로 자동으로 그려집니다 (미리보기·Word에 반영).</p>` : ''}
        <div class="tblwrap"><table class="rd-tbl re-tbl"><thead><tr>${t.head.map((h, ci) => `<th><input class="re-cell" id="re_s${i}_h_${ti}_${ci}" value="${esc(h)}"></th>`).join('')}</tr></thead>
        <tbody>${t.rows.map((row, ri) => `<tr>${row.map((c, ci) => `<td><input class="re-cell" id="re_s${i}_c_${ti}_${ri}_${ci}" value="${esc(c)}"></td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`).join('')}</section>`).join('')}
    <button class="btn sm" id="re_addsec">+ 섹션 추가</button>
    <h3 class="rd-h">■ 참고자료</h3>
    ${(d.appendix || []).map((t, ti) => `<section class="re-sec"><div class="re-sech"><input class="input re-st" id="re_tt_${ti}" value="${esc(t.title)}" aria-label="표 제목"><button class="btn sm danger" data-tbldel="${ti}">표 삭제</button></div>
      <div class="tblwrap"><table class="rd-tbl re-tbl"><thead><tr>${t.head.map((h, ci) => `<th><input class="re-cell" id="re_h_${ti}_${ci}" value="${esc(h)}"></th>`).join('')}<th></th></tr></thead>
      <tbody>${t.rows.map((row, ri) => `<tr>${row.map((c, ci) => `<td><input class="re-cell" id="re_c_${ti}_${ri}_${ci}" value="${esc(c)}"></td>`).join('')}<td><button class="x-row" data-rowdel="${ti}:${ri}" aria-label="행 삭제">×</button></td></tr>`).join('')}</tbody></table></div>
      <button class="btn sm" data-rowadd="${ti}">+ 행 추가</button></section>`).join('')}
    <button class="btn sm" id="re_addtbl">+ 표 추가</button>
  </div>`;
}
function syncEdit() {
  const d = S.rEdit; if (!d || !$('#re_title')) return;
  d.title = $('#re_title').value; d.dateLine = $('#re_date').value; d.metaLine = $('#re_meta').value;
  d.summary = $('#re_sum').value.split('\n').map(x => x.replace(/^\s*\d+\.\s*/, '').trim()).filter(Boolean);
  d.sections.forEach((s, i) => { s.title = $('#re_st_' + i).value; s.body = $('#re_sb_' + i).value;
    (s.tables || []).forEach((t, ti) => { t.title = $(`#re_s${i}_tt_${ti}`).value; t.head = t.head.map((h, ci) => $(`#re_s${i}_h_${ti}_${ci}`).value); t.rows = t.rows.map((row, ri) => row.map((c, ci) => $(`#re_s${i}_c_${ti}_${ri}_${ci}`).value)); }); });
  d.appendix.forEach((t, ti) => { t.title = $('#re_tt_' + ti).value; t.head = t.head.map((h, ci) => $(`#re_h_${ti}_${ci}`).value); t.rows = t.rows.map((row, ri) => row.map((c, ci) => $(`#re_c_${ti}_${ri}_${ci}`).value)); });
}
VIEWS.reports = () => {
  if (S.rEdit) return vReportEdit();
  const list = [...S.reports.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (!S.rSel || !S.reports.has(S.rSel)) S.rSel = list[0]?.id || null;
  const r = S.rSel ? S.reports.get(S.rSel) : null;
  return `<div class="vhead"><h1>보고서</h1><span class="sub">지표 관리 · 업무 성과 보고</span><span class="sp"></span><button class="btn primary" id="rNew">+ 보고서 생성</button></div>
  <div class="rwrap"><div class="panel" style="overflow:hidden"><div class="mlist">${list.length ? list.map(x => `<button class="mitem" data-rsel="${x.id}" aria-current="${x.id === S.rSel}"><div class="meta mono">${dot(x.period_s)} ~ ${dot(x.period_e)}</div><div class="t">${esc(x.title)}</div><div class="meta">${esc(x.content?.team || '협력팀 전체')} · 최종 저장 ${fmtDT(x.updated_at)}</div></button>`).join('') : '<div class="empty">아직 보고서가 없습니다.<br>‘보고서 생성’으로 기간을 고르면 지표와 업무 기록을 모아 초안을 만듭니다.</div>'}</div></div>
    <div>${r ? `<div class="rtool"><span class="muted" style="font-size:12px">${esc(nameOf(r.created_by))} 작성 · ${esc(nameOf(r.updated_by))} 최종 저장</span><span class="sp"></span>
      <button class="btn sm" id="rEdit">수정</button><button class="btn sm" id="rDocx">Word 다운로드</button><button class="btn sm" id="rPrint">인쇄·PDF</button><button class="btn sm" id="rHist">수정 이력</button>${isAdmin() ? '<button class="btn sm danger" id="rDel">삭제</button>' : ''}</div>
      <div class="rpaper">${docHtml(r.content)}</div>` : '<div class="panel"><div class="empty" style="padding:60px 20px">왼쪽 목록에서 보고서를 선택하세요.</div></div>'}</div></div>`;
};
function vReportEdit() {
  const d = S.rEdit, isNew = !d.id;
  return `<div class="vhead"><h1>${isNew ? '보고서 초안' : '보고서 수정'}</h1><span class="sp"></span>
    <button class="btn sm" id="reRegen" title="현재 기간·대상으로 업무 기록과 지표를 다시 모아 초안을 새로 만듭니다">초안 다시 만들기</button><button class="btn sm" id="rePrev">${S.rPrev ? '편집으로' : '미리보기'}</button><button class="btn" id="reCancel">취소</button><button class="btn primary" id="reSave">${isNew ? '보고서 저장' : '저장'}</button></div>
    ${!S.metrics ? '<div class="banner">팜빌 지표가 아직 저장되지 않아 ‘2. 지표 관리’가 비어 있습니다. 홈 → 팜빌 지표 → ‘대시보드에서 불러오기’ 후 ‘초안 다시 만들기’를 누르세요.</div>' : ''}
    <div class="rpaper">${S.rPrev ? docHtml(d) : editHtml(d)}</div>`;
}
BIND.reports = () => {
  $$('[data-rsel]').forEach(b => b.onclick = () => { S.rSel = b.dataset.rsel; render(); });
  if ($('#rNew')) $('#rNew').onclick = modalNewReport;
  const r = S.reports.get(S.rSel);
  if ($('#rEdit')) $('#rEdit').onclick = () => { S.rEdit = { ...JSON.parse(JSON.stringify(r.content)), id: r.id }; S.rEditBase = r.updated_at; S.rPrev = false; render(); };
  if ($('#rDocx')) $('#rDocx').onclick = () => exportDocx(r.content);
  if ($('#rPrint')) $('#rPrint').onclick = () => window.print();
  if ($('#rHist')) $('#rHist').onclick = () => modalHistory(r);
  if ($('#rDel')) $('#rDel').onclick = () => confirmBox('보고서를 삭제할까요?', `‘${r.title}’과 수정 이력이 모두 삭제됩니다.`, async () => { await q(sb.from('pm_reports').delete().eq('id', r.id), '삭제했습니다.'); S.rSel = null; await reload(); });
  if (!S.rEdit) return;
  const d = S.rEdit;
  $$('.redit input, .redit textarea').forEach(el => el.oninput = () => syncEdit());
  const re = fn => () => { syncEdit(); fn(); render(); };
  if ($('#re_addsec')) $('#re_addsec').onclick = re(() => d.sections.push({ title: `${d.sections.length + 1}. 새 섹션`, body: '' }));
  if ($('#re_addtbl')) $('#re_addtbl').onclick = re(() => d.appendix.push({ title: '새 표', head: ['항목', '내용'], rows: [['', '']] }));
  $$('[data-secdel]').forEach(b => b.onclick = re(() => d.sections.splice(+b.dataset.secdel, 1)));
  $$('[data-secup]').forEach(b => b.onclick = re(() => { const i = +b.dataset.secup; [d.sections[i - 1], d.sections[i]] = [d.sections[i], d.sections[i - 1]]; }));
  $$('[data-secdn]').forEach(b => b.onclick = re(() => { const i = +b.dataset.secdn; [d.sections[i + 1], d.sections[i]] = [d.sections[i], d.sections[i + 1]]; }));
  $$('[data-tbldel]').forEach(b => b.onclick = re(() => d.appendix.splice(+b.dataset.tbldel, 1)));
  $$('[data-stdel]').forEach(b => b.onclick = re(() => { const [si, ti] = b.dataset.stdel.split(':').map(Number); d.sections[si].tables.splice(ti, 1); }));
  $$('[data-rowadd]').forEach(b => b.onclick = re(() => { const t = d.appendix[+b.dataset.rowadd]; t.rows.push(t.head.map(() => '')); }));
  $$('[data-rowdel]').forEach(b => b.onclick = re(() => { const [ti, ri] = b.dataset.rowdel.split(':').map(Number); d.appendix[ti].rows.splice(ri, 1); }));
  $('#rePrev').onclick = () => { syncEdit(); S.rPrev = !S.rPrev; render(); };
  $('#reCancel').onclick = () => { S.rEdit = null; S.rPrev = false; render(); };
  $('#reSave').onclick = () => { syncEdit(); saveReport(); };
  $('#reRegen').onclick = () => confirmBox('초안을 다시 만들까요?', '지금까지 편집한 내용은 사라지고, 최신 업무 기록과 지표로 새 초안을 만듭니다.', async () => { syncEdit(); const id = d.id; S.rEdit = { ...draftReport(d.title, d.period.s, d.period.e, d.team || ''), ...(id ? { id } : {}) }; S.rPrev = true; render(); }, '다시 만들기');
};
async function saveReport(force) {
  const d = S.rEdit; if (!d.title.trim()) return toast('제목을 입력하세요.');
  const { id, ...content } = d;
  if (id && !force) { const { data: cur } = await sb.from('pm_reports').select('updated_at,updated_by').eq('id', id).maybeSingle();
    if (cur && cur.updated_at !== S.rEditBase) {
      openModal(`<div class="mh"><h2>다른 사용자가 먼저 저장했습니다</h2></div><div class="mb"><p style="margin:0">편집을 시작한 뒤 <b>${fmtDT(cur.updated_at)}</b>에 ${esc(nameOf(cur.updated_by))}님의 저장이 있었습니다. 지금 내용으로 저장하면 그 수정 내용을 덮어씁니다. 이전 내용은 수정 이력에 남아 있습니다.</p></div>
        <div class="mf"><span class="sp"></span><button class="btn" data-close>취소</button><button class="btn primary" id="ovw">덮어쓰고 저장</button></div>`);
      $('#ovw').onclick = () => { closeModal(); saveReport(true); }; return; } }
  const row = { title: content.title, period_s: content.period.s, period_e: content.period.e, content };
  const r = await q(id ? sb.from('pm_reports').update(row).eq('id', id).select().single() : sb.from('pm_reports').insert(row).select().single(), id ? '저장했습니다. 수정 이력에 기록되었습니다.' : '보고서를 저장했습니다.');
  S.rEdit = null; S.rPrev = false; S.rSel = r.id; await reload();
}
function modalNewReport() {
  const ws = weekStart(new Date());
  openModal(`<form id="fNR"><div class="mh"><h2>보고서 생성</h2></div><div class="mb">
    <p class="muted" style="margin:0;font-size:13px">보고 개요 · 지표 관리(팜빌 회원정보·활동성·포인트, 연초~보고월과 전년 동기 비교) · 업무 성과(실행전략별 한 일·할 일·미흡한 점·대응 방안) · 향후 계획으로 초안을 만듭니다. 지표는 보고 기간 종료월 기준입니다. 초안은 화면에서 수정한 뒤 저장합니다.</p>
    <div class="field"><label for="nr_title">보고서 제목</label><input class="input" id="nr_title" value="팜빌 협업 업무 보고의 건" required maxlength="120"></div>
    <div class="field"><label>기간</label><div class="seg" role="group">${[['tw', '이번 주'], ['lw', '지난 주'], ['tm', '이번 달'], ['lm', '지난 달'], ['tq', '이번 분기'], ['ty', '올해']].map(([k, l]) => `<button type="button" data-pq="${k}">${l}</button>`).join('')}</div></div>
    <div class="g2"><div class="field"><label for="nr_s">시작일</label><input class="input" id="nr_s" type="date" value="${ymd(ws)}" required></div>
      <div class="field"><label for="nr_e">종료일</label><input class="input" id="nr_e" type="date" value="${ymd(addDays(ws, 6))}" required></div></div>
    <div class="field"><label for="nr_t">대상</label><select class="input" id="nr_t">${teamOpts('', '협력팀 전체')}</select></div>
    <div class="err" id="nr_err"></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button type="submit" class="btn primary">초안 만들기</button></div></form>`);
  $$('[data-pq]').forEach(b => b.onclick = () => { const k = b.dataset.pq, n = new Date(); let s, e;
    if (k === 'tw') { s = weekStart(n); e = addDays(s, 6); } else if (k === 'lw') { s = addDays(weekStart(n), -7); e = addDays(s, 6); }
    else if (k === 'tm') { s = new Date(n.getFullYear(), n.getMonth(), 1); e = new Date(n.getFullYear(), n.getMonth() + 1, 0); }
    else if (k === 'lm') { s = new Date(n.getFullYear(), n.getMonth() - 1, 1); e = new Date(n.getFullYear(), n.getMonth(), 0); }
    else if (k === 'tq') { const qm = Math.floor(n.getMonth() / 3) * 3; s = new Date(n.getFullYear(), qm, 1); e = new Date(n.getFullYear(), qm + 3, 0); }
    else { s = new Date(n.getFullYear(), 0, 1); e = new Date(n.getFullYear(), 11, 31); }
    $('#nr_s').value = ymd(s); $('#nr_e').value = ymd(e); $$('[data-pq]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#fNR').onsubmit = e => { e.preventDefault(); const s = $('#nr_s').value, en = $('#nr_e').value; if (s > en) return $('#nr_err').textContent = '시작일이 종료일보다 늦습니다.';
    S.rEdit = draftReport($('#nr_title').value.trim(), s, en, $('#nr_t').value); S.rPrev = true; S.rEditBase = null; closeModal(); render(); toast('초안을 만들었습니다. 내용을 확인·수정한 뒤 저장하세요.'); };
}
async function modalHistory(r) {
  const { data, error } = await sb.from('pm_report_revisions').select('id,action,by_email,at').eq('report_id', r.id).order('at', { ascending: false });
  if (error) return toast('이력을 불러오지 못했습니다.');
  openModal(`<div class="mh"><h2>수정 이력</h2><span class="muted" style="font-size:12.5px">${esc(r.title)}</span></div><div class="mb" style="max-height:66vh;overflow:auto">
    <p class="muted" style="margin:0;font-size:12.5px">저장할 때마다 DB가 자동으로 기록합니다. 이력은 보고서 본문과 Word 파일에는 들어가지 않습니다.</p>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>저장 일시</th><th>저장자</th><th>구분</th><th></th></tr></thead><tbody>
    ${(data || []).map((v, i) => `<tr><td class="mono">${fmtDT(v.at)}</td><td>${esc(nameOf(v.by_email))}</td><td>${v.action === 'create' ? '최초 생성' : '수정'}${i === 0 ? ' <span class="st 완료">현재</span>' : ''}</td>
      <td><div class="acts"><button class="btn sm" data-rv="${v.id}">보기</button>${i > 0 ? `<button class="btn sm" data-rr="${v.id}">이 버전으로 복원</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="4"><div class="empty">이력이 없습니다.</div></td></tr>'}
    </tbody></table></div><div id="rvView"></div></div>
    <div class="mf"><span class="sp"></span><button class="btn" data-close>닫기</button></div>`, true);
  const snap = async id => { const { data, error } = await sb.from('pm_report_revisions').select('content').eq('id', id).single(); if (error) throw error; return data.content; };
  $$('[data-rv]').forEach(b => b.onclick = async () => { try { $('#rvView').innerHTML = `<div class="rpaper" style="margin-top:12px">${docHtml(await snap(+b.dataset.rv))}</div>`; } catch { toast('이력을 불러오지 못했습니다.'); } });
  $$('[data-rr]').forEach(b => b.onclick = async () => { try { const c = await snap(+b.dataset.rr); closeModal(); S.view = 'reports'; S.rEdit = { ...c, id: r.id }; S.rEditBase = r.updated_at; S.rPrev = true; render(); toast('선택한 버전을 불러왔습니다. 저장하면 복원됩니다.'); } catch { toast('이력을 불러오지 못했습니다.'); } });
}

// Word(.docx) 출력 — tf-worklog 양식 (A4, 보고요약 회색 박스, 회색 머리글 표, 그래프 이미지)
const DOCX_SRC = 'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.iife.js';
const DOCX_SRI = 'sha384-v5JwXHXYQQRi5zRcJWDssEQsr2vhTpf4uXXDq+4OV6/mtd8zOakGLqBxLpmumXKr';
function loadDocx() { if (window.docx) return Promise.resolve(window.docx); return new Promise((ok, ng) => { const s = document.createElement('script'); s.src = DOCX_SRC; s.integrity = DOCX_SRI; s.crossOrigin = 'anonymous'; s.onload = () => ok(window.docx); s.onerror = () => ng(new Error('Word 변환 모듈을 불러오지 못했습니다.')); document.head.appendChild(s); }); }
function svgPng(svg, w, h) { return new Promise(ok => { if (!svg) return ok(null); const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    c.toBlob(b => b ? b.arrayBuffer().then(ok) : ok(null), 'image/png'); }; img.onerror = () => ok(null);
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }); }
async function exportDocx(r) {
  let D; try { toast('Word 파일을 만드는 중…'); D = await loadDocx(); } catch (e) { return toast(e.message); }
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ShadingType, BorderStyle, ImageRun } = D;
  const F = '맑은 고딕', G = 'EDEDED';
  const run = (t, o = {}) => new TextRun({ text: t, font: F, size: o.size || 22, bold: !!o.bold, color: o.color });
  const para = (t, o = {}) => new Paragraph({ children: [run(t, o)], alignment: o.align, spacing: { after: o.after ?? 80, before: o.before ?? 0, line: 300 }, indent: o.indent });
  const border = { style: BorderStyle.SINGLE, size: 4, color: '808080' }; const borders = { top: border, bottom: border, left: border, right: border };
  const kids = [];
  kids.push(para(r.title, { size: 28, bold: true, align: AlignmentType.CENTER, after: 200 }));
  if (r.dateLine) kids.push(para(r.dateLine, { bold: true, align: AlignmentType.RIGHT, after: 40 }));
  if (r.metaLine) kids.push(para(r.metaLine, { bold: true, align: AlignmentType.RIGHT, after: 200 }));
  const sums = (r.summary || []).filter(x => String(x).trim());
  if (sums.length) kids.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [new TableCell({ borders, shading: { type: ShadingType.CLEAR, color: 'auto', fill: G }, margins: { top: 120, bottom: 120, left: 160, right: 160 },
    children: [para('■ 보고요약', { bold: true, after: 100 }), ...sums.map((x, i) => para(`${i + 1}. ${x}`, { after: 80, indent: { left: 300, hanging: 300 } }))] })] })] }));
  const LC = { '미흡한 점': 'A0401A', '대응 방안': '1A6B45' };
  const bodyParas = text => { let deep = false; return String(text || '').split('\n').map(l => { const t = l.trim(); if (!t) return para('', { after: 40 });
    if (/^\[[^\]]+\]$/.test(t)) { deep = true; return para(t, { bold: true, before: 160, after: 60 }); }
    if (/^\d+\.\s/.test(t)) { deep = true; return para(t, { bold: true, before: 100, after: 40, indent: { left: 200 } }); }
    if (/^\d+\)\s*/.test(t)) return deep ? para(t, { bold: true, before: 60, after: 40, indent: { left: 500 } }) : para(t, { bold: true, before: 120, after: 60 });
    if (LBL.test(t)) return para(t, { bold: true, color: LC[t] || '1F4E8C', after: 20, indent: { left: 800 } });
    if (/^\(\d+\)/.test(t)) return para(t, { indent: { left: 1300, hanging: 380 } });
    if (/^[①-⑳]/.test(t)) return para(t, { indent: { left: 400, hanging: 280 } });
    if (/^[-•]\s*/.test(t)) return para('· ' + t.replace(/^[-•]\s*/, ''), { indent: { left: 700, hanging: 200 } });
    if (/^※/.test(t)) return para(t, { size: 17, color: '555555', indent: { left: 400 } });
    return para(t, { indent: { left: 200 } }); }); };
  const tbl = t => { const sz = t.head.length > 10 ? 14 : t.head.length > 7 ? 16 : 18, numc = t.head.length > 4 && !!t.charts;
    const cell = (txt, head, ci) => new TableCell({ borders, shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: G } : undefined, margins: { top: 30, bottom: 30, left: 50, right: 50 },
      children: [new Paragraph({ alignment: head ? AlignmentType.CENTER : (numc && ci > 1 ? AlignmentType.RIGHT : undefined), children: [run(String(txt ?? ''), { size: sz, bold: head })] })] });
    return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ tableHeader: true, children: t.head.map((h, ci) => cell(h, true, ci)) }), ...t.rows.map(row => new TableRow({ children: row.map((c, ci) => cell(c, false, ci)) }))] }); };
  const imgs = new Map();
  for (const s of r.sections || []) for (const t of s.tables || []) for (const c of t.charts || []) { try { const b = await svgPng(chartSvg(t, c, 640, 230), 640, 230); if (b) imgs.set(c, b); } catch {} }
  (r.sections || []).forEach(s => { kids.push(para(s.title, { bold: true, before: 280, after: 100 })); kids.push(...bodyParas(s.body));
    (s.tables || []).forEach(t => { kids.push(para(t.title, { bold: true, before: 160, after: 80, size: 20 }));
      (t.charts || []).forEach(c => { const b = imgs.get(c); if (b) kids.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 }, children: [new ImageRun({ data: b, transformation: { width: 600, height: 216 } })] })); });
      kids.push(tbl(t)); }); });
  if ((r.appendix || []).length) { kids.push(para('■ 참고자료', { bold: true, before: 320, after: 120 }));
    r.appendix.forEach((t, i) => { kids.push(para(`${i + 1}. ${t.title}`, { bold: true, before: 160, after: 80 })); kids.push(tbl(t)); }); }
  const doc = new Document({ styles: { default: { document: { run: { font: F, size: 22 } } } }, sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1701, bottom: 1701, left: 1440, right: 1440 } } }, children: kids }] });
  const blob = await Packer.toBlob(doc);
  const name = `${ymd(new Date()).slice(2).replace(/-/g, '')}_${r.title.replace(/[\\/:*?"<>|]/g, '').trim() || '보고서'}.docx`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Word 파일을 내려받았습니다.');
}

// ════════════════════════════════════════════════════════════
// 관리 (관리자) — 협력팀 · 계정
// ════════════════════════════════════════════════════════════
VIEWS.admin = () => {
  if (!isAdmin()) return '<div class="empty">관리자만 볼 수 있습니다.</div>';
  return `<div class="vhead"><h1>관리</h1><span class="sub">협력팀 · 계정</span></div>
  <div class="g2" style="align-items:start">
    <section class="panel"><div class="ph"><h2>협력팀</h2><span class="sp"></span><button class="btn sm primary" id="tNew">+ 협력팀</button></div><div class="pb" style="padding:0">
      <div class="tblwrap"><table class="tbl"><thead><tr><th>순서</th><th>팀명</th><th>상태</th><th>업무</th><th></th></tr></thead><tbody>
      ${S.teams.map(t => `<tr><td class="mono">${t.sort}</td><td><b>${esc(t.name)}</b></td><td>${t.active ? '<span class="st 완료">사용</span>' : '<span class="st 대기">중지</span>'}</td><td class="num">${[...S.works.values()].filter(w => (w.teams || []).includes(t.name)).length}</td>
        <td><div class="acts"><button class="btn sm" data-tedit="${esc(t.name)}">수정</button><button class="btn sm" data-ttog="${esc(t.name)}">${t.active ? '사용 중지' : '다시 사용'}</button></div></td></tr>`).join('')}
      </tbody></table></div></div></section>
    <section class="panel"><div class="ph"><h2>계정</h2><span class="sp"></span><button class="btn sm primary" id="aNew">+ 계정 등록</button></div><div class="pb" style="padding:0" id="accBox"><div class="empty">불러오는 중…</div></div></section>
  </div>
  <p class="muted" style="font-size:12.5px;margin-top:12px">등록된 메일만 로그인할 수 있습니다(메일 인증코드). 계정은 기존 팜빌 PM과 같은 계정 목록을 사용합니다.</p>`;
};
BIND.admin = async () => {
  if (!isAdmin()) return;
  $('#tNew').onclick = () => modalTeam();
  $$('[data-tedit]').forEach(b => b.onclick = () => modalTeam(S.teams.find(t => t.name === b.dataset.tedit)));
  $$('[data-ttog]').forEach(b => b.onclick = async () => { const t = S.teams.find(x => x.name === b.dataset.ttog); await q(sb.from('pm_teams').update({ active: !t.active }).eq('name', t.name), '변경했습니다.'); await reload(); });
  $('#aNew').onclick = () => modalAccount();
  const { data, error } = await sb.from('accounts').select('*').order('created_at');
  if (!$('#accBox')) return;
  if (error) { $('#accBox').innerHTML = `<div class="empty">계정을 불러오지 못했습니다: ${esc(error.message)}</div>`; return; }
  S.accounts = data || [];
  $('#accBox').innerHTML = `<div class="tblwrap"><table class="tbl"><thead><tr><th>이름</th><th>메일</th><th>팀</th><th>권한</th><th></th></tr></thead><tbody>
    ${S.accounts.map(a => `<tr><td><b>${esc(a.name)}</b>${a.active ? '' : ' <span class="st 대기">중지</span>'}</td><td class="mono">${esc(a.email)}</td><td>${esc(a.team)}</td><td>${a.role === 'admin' ? '관리자' : '구성원'}</td>
      <td><div class="acts"><button class="btn sm" data-aedit="${esc(a.email)}">수정</button><button class="btn sm danger" data-adel="${esc(a.email)}">삭제</button></div></td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">계정이 없습니다.</div></td></tr>'}
  </tbody></table></div>`;
  $$('[data-aedit]').forEach(b => b.onclick = () => modalAccount(S.accounts.find(a => a.email === b.dataset.aedit)));
  $$('[data-adel]').forEach(b => b.onclick = () => confirmBox('계정을 삭제할까요?', b.dataset.adel + ' — 삭제하면 로그인할 수 없습니다. (작성한 기록은 남습니다)', async () => { await q(sb.from('accounts').delete().eq('email', b.dataset.adel), '삭제했습니다.'); await reload(); }));
};
function modalTeam(t) {
  const used = t ? [...S.works.values()].filter(w => (w.teams || []).includes(t.name)).length : 0;
  openModal(`<form id="fT2"><div class="mh"><h2>${t ? '협력팀 수정' : '협력팀 추가'}</h2></div><div class="mb">
    <div class="g2"><div class="field"><label for="t_n">팀명</label><input class="input" id="t_n" required maxlength="40" value="${esc(t?.name || '')}"></div>
      <div class="field"><label for="t_s">순서</label><input class="input" id="t_s" type="number" value="${t?.sort ?? S.teams.length + 1}"></div></div>
    ${t ? `<p class="muted" style="margin:0;font-size:12.5px">팀명을 바꾸면 이 팀이 연결된 목표(KR)·실행전략·업무${used ? `(${used}건)` : ''}·기록·결과물·계정의 팀명도 함께 바뀝니다. 이미 저장된 보고서 본문은 그대로 둡니다.</p>` : ''}
    <p class="err" id="t_err"></p></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary" id="t_ok">저장</button></div></form>`);
  $('#fT2').onsubmit = async e => {
    e.preventDefault();
    const v = { name: $('#t_n').value.trim(), sort: +$('#t_s').value || 0 };
    if (!v.name) return $('#t_err').textContent = '팀명을 입력하세요.';
    if (S.teams.some(x => x.name === v.name && x !== t)) return $('#t_err').textContent = '이미 있는 팀명입니다.';
    $('#t_ok').disabled = true;
    try {
      if (!t) { await q(sb.from('pm_teams').insert(v), '저장했습니다.'); closeModal(); await reload(); return; }
      let name = t.name;
      if (v.name !== t.name) {
        const r = await sb.rpc('pm_rename_team', { p_old: t.name, p_new: v.name });
        if (r.error) {
          const m = r.error.message || '';
          $('#t_err').innerHTML = r.error.code === 'PGRST202' || /Could not find the function|schema cache/i.test(m)
            ? 'DB에 팀 이름 변경 기능이 아직 없습니다. 관리자가 <b>sql/03_rename_team.sql</b>을 Supabase SQL Editor에서 1회 실행해야 합니다.'
            : '팀명을 바꾸지 못했습니다: ' + esc(m);
          $('#t_ok').disabled = false; return;
        }
        name = v.name;
        if (S.me.team === t.name) S.me.team = v.name;
        if (S.homeTeam === t.name) S.homeTeam = v.name;
        if (S.wf.team === t.name) S.wf.team = v.name;
      }
      if (v.sort !== t.sort) await q(sb.from('pm_teams').update({ sort: v.sort }).eq('name', name));
      toast(name !== t.name ? `팀명을 '${t.name}' → '${name}'(으)로 바꿨습니다.` : '저장했습니다.');
      closeModal(); await reload();
    } catch { $('#t_ok') && ($('#t_ok').disabled = false); }
  };
}
function modalAccount(a) {
  openModal(`<form id="fA"><div class="mh"><h2>${a ? '계정 수정' : '계정 등록'}</h2></div><div class="mb">
    <div class="field"><label for="a_e">메일</label><input class="input" id="a_e" type="email" required value="${esc(a?.email || '')}" ${a ? 'readonly' : ''}></div>
    <div class="g2"><div class="field"><label for="a_n">이름</label><input class="input" id="a_n" required maxlength="40" value="${esc(a?.name || '')}"></div>
      <div class="field"><label for="a_t">소속 협력팀</label><select class="input" id="a_t">${teamOpts(a?.team || '', '선택 안 함')}</select></div></div>
    <div class="g2"><div class="field"><label for="a_r">권한</label><select class="input" id="a_r"><option value="member" ${a?.role !== 'admin' ? 'selected' : ''}>구성원</option><option value="admin" ${a?.role === 'admin' ? 'selected' : ''}>관리자</option></select></div>
      <div class="field"><label for="a_a">상태</label><select class="input" id="a_a"><option value="1" ${a?.active !== false ? 'selected' : ''}>사용</option><option value="0" ${a?.active === false ? 'selected' : ''}>중지</option></select></div></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  $('#fA').onsubmit = async e => { e.preventDefault();
    const v = { name: $('#a_n').value.trim(), team: $('#a_t').value, role: $('#a_r').value, active: $('#a_a').value === '1', updated_at: new Date().toISOString(), updated_by: S.me.email };
    await q(a ? sb.from('accounts').update(v).eq('email', a.email) : sb.from('accounts').insert({ ...v, email: $('#a_e').value.trim().toLowerCase(), created_by: S.me.email }), '저장했습니다.'); closeModal(); await reload(); };
}

boot();
})();
