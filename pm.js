import { createClient } from "./nhost-client.mjs";
import { TW } from "./tw-config.js";

/* ---------- 공통 ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const todayKST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
const mondayOf = d => { const t = new Date(d + "T00:00:00Z"); const w = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - w); return t.toISOString().slice(0, 10); };
const addDays = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const fmtTime = iso => { try { return new Date(iso).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso || ""; } };
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const lc = v => String(v || "").trim().toLowerCase();
function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2800); }
function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { return null; } }
const STATES = ["진행", "완료", "보류"];
const PERIODS = { half: ["상반기", "하반기"], quarter: ["1분기", "2분기", "3분기", "4분기"] };
const PERIOD_RANGE = { "상반기": ["01-01", "06-30"], "하반기": ["07-01", "12-31"], "1분기": ["01-01", "03-31"], "2분기": ["04-01", "06-30"], "3분기": ["07-01", "09-30"], "4분기": ["10-01", "12-31"] };
const PERIOD_ORDER = ["상반기", "1분기", "2분기", "하반기", "3분기", "4분기"];
const itemId = (r, i, n) => i.id || ("TASK-" + r.id + "-" + String(n + 1).padStart(2, "0"));
const newTaskId = () => "TASK-" + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const dbMsg = e => {
  const m = e?.message || "";
  if (/row-level security|42501|permission|권한/i.test(m + (e?.code || ""))) return "팀워크 권한이 없습니다. (팀 전략 등록은 팀워크 관리자/책임자만 가능합니다)";
  if (/로그인이 만료/.test(m)) return m;
  return m || "처리하지 못했습니다.";
};

const sb = createClient(TW);
const S = {
  user: null, me: null, members: [], year: Number(ls("pv_year")) || Number(todayKST().slice(0, 4)),
  business: [], goals: [], strategies: [], goalSets: [], reports: [],
  tasks: [], view: location.hash === "#board" ? "board" : "home", openTask: null, filter: { q: "", owner: "" },
  collapsed: new Set((() => { try { return JSON.parse(localStorage.getItem("pv2_collapsed") || "[]"); } catch { return []; } })()), loaded: false, err: ""
};
const saveCollapsed = () => { try { localStorage.setItem("pv2_collapsed", JSON.stringify([...S.collapsed])); } catch {} };
const must = r => { if (r.error) throw r.error; return r.data; };
const memberName = id => S.members.find(m => m.id === id)?.name || "알 수 없음";

/* ---------- 로그인 (팀워크 계정) ---------- */
function gate(inner) {
  $("#app").innerHTML = `<div class="login"><div class="login-card">
    <div class="brand"><div class="brand-mark">P</div><div><strong>팜빌 활성화 PM</strong><div class="muted" style="font-size:12px">팀워크 연동 · 팜빌 팀 전략 마일스톤</div></div></div>${inner}</div></div>`;
}
function renderLogin(msg = "", email = ls("pv_email") || "") {
  gate(`<h1>팀워크 계정 로그인</h1>
    <p class="muted" style="margin:0;font-size:13px">팀워크에 등록된 메일로 인증코드를 보내 드립니다.</p>
    <label class="lbl-field">메일<input class="field mono" id="lgEmail" type="email" autocomplete="email" placeholder="name@company.com" value="${esc(email)}"></label>
    <div class="err" id="lgMsg">${esc(msg)}</div>
    <button class="btn primary" id="lgGo" type="button">인증코드 받기</button>
    <p class="hint" style="margin:0">팀워크 계정이 없는 경우 <a href="./legacy/">기존 PM 프로젝트</a>로 이동하세요.</p>`);
  const go = $("#lgGo"), inp = $("#lgEmail"), say = t => { $("#lgMsg").textContent = t; };
  inp.onkeydown = e => { if (e.key === "Enter") go.click(); };
  go.onclick = async () => {
    const em = lc(inp.value);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return say("메일 주소 형식을 확인해 주세요.");
    go.disabled = true; say("");
    const { error } = await sb.auth.signInWithOtp({ email: em });
    go.disabled = false;
    if (error) return say(/not.*found|user/i.test(error.message) ? "팀워크에 등록되지 않은 메일입니다." : error.message);
    ls("pv_email", em); renderCode(em);
  };
}
function renderCode(email) {
  gate(`<h1>인증코드 입력</h1>
    <div class="idbox"><span class="lbl">보낸 주소</span><span class="email">${esc(email)}</span><span class="muted" style="font-size:12px">스팸함도 확인해 주세요.</span></div>
    <label class="lbl-field">인증코드<input class="field mono" id="lgCode" inputmode="numeric" autocomplete="one-time-code" maxlength="10" style="font-size:22px;letter-spacing:.3em;text-align:center"></label>
    <div class="err" id="lgMsg"></div>
    <button class="btn primary" id="lgVerify" type="button">확인</button>
    <div class="actions" style="justify-content:space-between"><button class="btn sm" id="lgBack" type="button">메일 다시 입력</button></div>`);
  const code = $("#lgCode"), btn = $("#lgVerify"), say = t => { $("#lgMsg").textContent = t; };
  code.focus(); code.oninput = () => { code.value = code.value.replace(/\D/g, ""); };
  code.onkeydown = e => { if (e.key === "Enter") btn.click(); };
  btn.onclick = async () => {
    if (code.value.length < 6) return say("메일로 받은 인증코드를 입력해 주세요.");
    btn.disabled = true; say("");
    const { data, error } = await sb.auth.verifyOtp({ email, token: code.value });
    if (error) { btn.disabled = false; return say("인증코드가 맞지 않거나 만료되었습니다."); }
    S.user = data.user; start();
  };
  $("#lgBack").onclick = () => renderLogin("", email);
}

/* ---------- 데이터 ---------- */
async function loadAll() {
  const Y = S.year;
  try {
    const [m, b, g, st, ps, rp] = await Promise.all([
      sb.from("members").select("*").order("name"),
      sb.from("business_goals").select("*").eq("year", Y),
      sb.from("team_goals").select("*").eq("year", Y),
      sb.from("team_goal_strategies").select("*"),
      sb.from("personal_goal_sets").select("*").eq("year", Y),
      sb.from("reports").select("*").gte("week_start", Y + "-01-01").lte("week_start", Y + "-12-31").order("week_start", { ascending: false }),
    ]);
    S.members = must(m) || [];
    S.me = S.members.find(x => x.id === S.user.id) || null;
    S.business = (must(b) || []).filter(x => TW.categories.includes(x.category));
    const goals = must(g) || [];
    const bizIds = new Set(S.business.map(x => x.id));
    S.goals = goals.filter(x => TW.categories.includes(x.category) || bizIds.has(x.business_goal_id));
    const goalIds = new Set(S.goals.map(x => x.id));
    S.strategies = (must(st) || []).filter(s => goalIds.has(s.goal_id));
    S.goalSets = ps.error ? [] : (ps.data || []);
    S.reports = must(rp) || [];
    buildTasks();
    S.loaded = true; S.err = "";
  } catch (e) { S.err = "팀워크 데이터를 불러오지 못했습니다. " + dbMsg(e); }
  render();
}
function goalRow(key) {
  const [setId, idx] = String(key || "").split(":");
  const set = S.goalSets.find(s => s.id === setId);
  return set ? (set.rows || [])[Number(idx)] : null;
}
function buildTasks() {
  const me = S.user.id, seen = new Map(), history = new Map();
  const rs = S.reports.filter(r => r.status === "submitted" || r.user_id === me)
    .slice().sort((a, b) => b.week_start.localeCompare(a.week_start) || String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  for (const r of rs) (r.items || []).forEach((i, n) => {
    if ((i.service || "") !== TW.service) return;
    const id = itemId(r, i, n), key = r.user_id + ":" + id;
    if (!history.has(key)) history.set(key, []);
    const h = history.get(key);
    if (!h.some(x => x.week === r.week_start)) h.push({ week: r.week_start, status: r.status, progress: i.progress, state: i.state, done: i.week_done || "", todo: i.next_todo || "", result: i.result || "" });
    if (!seen.has(key)) {
      const gr = goalRow(i.personal_goal_id);
      seen.set(key, { ...i, id, key, owner: r.user_id, week: r.week_start, reportId: r.id, reportStatus: r.status, strategy_id: i.strategy_id || gr?.strategy_id || "" });
    }
  });
  S.tasks = [...seen.values()].map(t => ({ ...t, history: history.get(t.key) || [] }));
}
const isLate = t => t.state !== "완료" && isDate(t.target_date) && t.target_date < todayKST();
const strategyRange = s => { const g = S.goals.find(x => x.id === s.goal_id); const y = g?.year || S.year; const r = PERIOD_RANGE[s.period] || ["01-01", "12-31"]; return [y + "-" + r[0], y + "-" + r[1]]; };
const strategyTasks = id => S.tasks.filter(t => t.strategy_id === id);
const avgProgress = ts => ts.length ? Math.round(ts.reduce((a, t) => a + Number(t.progress || 0), 0) / ts.length) : null;
const bizOf = s => { const g = S.goals.find(x => x.id === s.goal_id); return S.business.find(b => b.id === g?.business_goal_id) || null; };
const goalOf = s => S.goals.find(x => x.id === s.goal_id);
const shortText = (t, n = 60) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };

/* ---------- 화면 ---------- */
async function start() {
  const { data } = await sb.auth.getSession();
  if (!data?.session) return renderLogin();
  S.user = data.session.user;
  renderShell();
  await loadAll();
  if (S.loaded && !S.me) { await sb.auth.signOut(); renderLogin("팀워크 팀원으로 등록된 계정이 아닙니다. 팀워크 관리자에게 문의해 주세요."); }
}
function yearOptions() {
  const now = Number(todayKST().slice(0, 4)), set = new Set([now - 1, now, now + 1, S.year]);
  return [...set].sort().map(y => `<option value="${y}" ${y === S.year ? "selected" : ""}>${y}년</option>`).join("");
}
function renderShell() {
  $("#app").innerHTML = `
  <header class="top">
    <div><h1>팜빌 활성화 프로젝트</h1><div class="muted" style="font-size:13px">팀워크 연동 · 사업부 목표 → 팀 전략(주요 프로젝트) → 업무</div></div>
    <div class="who"><label class="year-pick">연도 <select class="field" id="yearSel">${yearOptions()}</select></label>
      <div class="avatar" id="meAv">?</div><div><div id="meName">…</div><div class="email" id="meEmail"></div></div>
      <button class="btn sm" id="reloadBtn" type="button">새로고침</button><button class="btn sm" id="logoutBtn" type="button">로그아웃</button></div>
  </header>
  <nav class="tabs" aria-label="화면 전환"><a href="#home" data-view="home">홈</a><a href="#board" data-view="board">마일스톤 보드</a><a href="./legacy/" class="tab-ext">기존 PM 프로젝트</a></nav>
  <div id="banner"></div>
  <section id="homeView"></section>
  <section id="boardView"></section>`;
  $("#yearSel").onchange = e => { S.year = Number(e.target.value); ls("pv_year", String(S.year)); S.loaded = false; render(); loadAll(); };
  $("#reloadBtn").onclick = () => loadAll().then(() => toast("팀워크에서 다시 불러왔습니다."));
  $("#logoutBtn").onclick = async () => { await sb.auth.signOut(); S.user = null; renderLogin(); };
  window.onhashchange = () => { S.view = location.hash === "#board" ? "board" : "home"; render(); };
  render();
}
function render() {
  if (!$("#homeView")) return;
  if (S.me) { $("#meName").innerHTML = `${esc(S.me.name)} ${S.me.team ? `<span class="pill">${esc(S.me.team)}</span>` : ""}${S.me.role === "admin" ? ` <span class="pill p-low">팀워크 관리자</span>` : ""}`; $("#meAv").textContent = (S.me.name || "?").slice(0, 1); $("#meEmail").textContent = S.user?.email || ""; }
  $("#banner").innerHTML = S.err ? `<div class="alert bad banner">${esc(S.err)}</div>` : "";
  $("#homeView").hidden = S.view !== "home"; $("#boardView").hidden = S.view !== "board";
  document.querySelectorAll(".tabs a[data-view]").forEach(a => a.setAttribute("aria-current", a.dataset.view === S.view ? "page" : "false"));
  if (!S.loaded) { (S.view === "home" ? $("#homeView") : $("#boardView")).innerHTML = `<div class="empty">팀워크에서 ${S.year}년 데이터를 불러오는 중…</div>`; return; }
  if (S.view === "home") renderHome(); else renderBoard();
  renderDrawer();
}

/* 홈 */
function renderHome() {
  const t = todayKST(), in14 = addDays(t, 14), week = mondayOf(t);
  const T = S.tasks, late = T.filter(isLate), soon = T.filter(x => x.state !== "완료" && isDate(x.target_date) && x.target_date >= t && x.target_date <= in14).sort((a, b) => a.target_date.localeCompare(b.target_date));
  const avg = avgProgress(T) ?? 0;
  const mine = T.filter(x => x.owner === S.user.id && x.state !== "완료");
  const mineThisWeek = mine.filter(x => x.week === week).length;
  const kpis = [["팀 전략(주요 프로젝트)", S.strategies.length, `${S.year}년 · 사업부 목표 ${S.business.length}개`, ""], ["팜빌 업무", T.length, `평균 진척 ${avg}%`, ""],
    ["지연 업무", late.length, "목표일 지남", late.length ? "bad" : ""], ["내 업무 이번 주 입력", `${mineThisWeek}/${mine.length}`, "진행 중 내 업무 기준", mine.length && mineThisWeek < mine.length ? "warn" : ""]];
  const item = x => `<li><button type="button" class="hl" data-task="${esc(x.key)}"><span class="pill">${esc(x.state)}</span><span class="hl-name">${esc(x.title)}<small> · ${esc(memberName(x.owner))}</small></span><span class="mono hl-due">${esc(x.target_date || "")}</span></button></li>`;
  const bizRows = S.business.map(b => { const ss = S.strategies.filter(s => bizOf(s)?.id === b.id); const ts = ss.flatMap(s => strategyTasks(s.id)); return { b, ss, ts, p: avgProgress(ts) }; });
  $("#homeView").innerHTML = `
    <section class="kpis">${kpis.map(([k, v, s, c]) => `<div class="kpi ${c}"><div class="k">${k}</div><div class="v">${v}</div><div class="sub">${s}</div></div>`).join("")}</section>
    <div class="home-grid">
      <section class="card wide"><h3>사업부 목표별 진척 <span class="muted" style="font-weight:400">${S.year}년 팜빌</span></h3>
        ${bizRows.length ? `<div class="bars">${bizRows.map(r => `<div class="bar-row wide-l"><span class="bl" title="${esc(r.b.business_goal)}">${esc(shortText(r.b.business_goal, 40))}</span><span class="bt"><i class="bf" style="width:${r.p ?? 0}%"></i></span><span class="bn mono">${r.p ?? "-"}${r.p === null ? "" : "%"}</span></div><div class="bar-sub muted">팀 전략 ${r.ss.length} · 업무 ${r.ts.length} (완료 ${r.ts.filter(x => x.state === "완료").length}${r.ts.filter(isLate).length ? ` · <b class="bad-t">지연 ${r.ts.filter(isLate).length}</b>` : ""})</div>`).join("")}</div>` : `<p class="muted" style="margin:0">${S.year}년 팜빌 사업부 목표가 팀워크에 없습니다.</p>`}</section>
      <section class="card"><h3>지연 업무 <span class="muted" style="font-weight:400">${late.length}건</span></h3>${late.length ? `<ul class="hlist">${late.slice(0, 8).map(item).join("")}</ul>` : `<p class="muted" style="margin:0">지연된 업무가 없습니다.</p>`}</section>
      <section class="card"><h3>14일 내 마감</h3>${soon.length ? `<ul class="hlist">${soon.slice(0, 8).map(item).join("")}</ul>` : `<p class="muted" style="margin:0">14일 안에 마감되는 업무가 없습니다.</p>`}</section>
    </div>`;
  bindTaskLinks($("#homeView"));
}
function bindTaskLinks(el) { el.querySelectorAll("[data-task]").forEach(b => b.onclick = () => { S.openTask = b.dataset.task; renderDrawer(); }); }

/* 마일스톤 보드 */
function renderBoard() {
  const Y = S.year, a = new Date(Y + "-01-01T00:00:00Z"), b = new Date((Y + 1) + "-01-01T00:00:00Z"), span = b - a;
  const pos = d => Math.min(100, Math.max(0, (new Date(d + "T00:00:00Z") - a) / span * 100));
  const months = Array.from({ length: 12 }, (_, i) => `${Y}-${String(i + 1).padStart(2, "0")}-01`);
  const ticks = lbl => months.map(d => lbl ? `<span class="tick" style="left:${pos(d)}%">${d.slice(5, 7)}월</span>` : `<i class="gridline" style="left:${pos(d)}%"></i>`).join("");
  const t = todayKST(), td = t.startsWith(String(Y)) ? `<i class="today" style="left:${pos(t)}%"></i>` : "";
  const q = lc(S.filter.q), owner = S.filter.owner;
  const taskMatch = x => (!owner || x.owner === owner) && (!q || lc(x.title + " " + x.project + " " + memberName(x.owner)).includes(q));
  const taskRow = x => {
    const tc = x.state === "완료" ? "done" : isLate(x) ? "late" : "";
    const st = isDate(x.start_date) ? x.start_date : null, en = isDate(x.target_date) ? x.target_date : null;
    const bar = st && en ? `<i class="tbar ${tc}" style="left:${pos(st)}%;width:${Math.max(pos(en) - pos(st), .4)}%"></i>` : "";
    return `<div class="row sub" data-task="${esc(x.key)}" tabindex="0" role="button">
      <div class="info"><div class="sub-name"><span class="branch" aria-hidden="true"></span>${esc(x.title)}</div>
        <div class="meta"><span class="pill ${x.state === "완료" ? "s-완료" : x.state === "보류" ? "s-보류" : "s-진행"}">${esc(x.state)}</span>${isLate(x) ? `<span class="pill s-지연">지연</span>` : ""}<span class="pill">${esc(memberName(x.owner))}</span><span class="mono muted">${esc(x.progress ?? 0)}% · ${esc(en || "목표일 미정")}</span>${x.owner === S.user.id && x.week !== mondayOf(t) && x.state !== "완료" ? `<span class="pill warn-p">이번 주 미입력</span>` : ""}</div></div>
      <div class="track">${ticks(false)}${td}${bar}${en ? `<i class="ms ${tc}" style="left:${pos(en)}%" title="${esc(x.title)} · ${esc(en)}"></i>` : ""}</div></div>`;
  };
  const stratBlock = s => {
    const ts = strategyTasks(s.id).filter(taskMatch).sort((x, y) => String(x.target_date || "9").localeCompare(String(y.target_date || "9")));
    if ((q || owner) && !ts.length && !lc(s.strategy).includes(q)) return "";
    const [s0, s1] = strategyRange(s), p = avgProgress(strategyTasks(s.id)), open = !S.collapsed.has(s.id), g = goalOf(s);
    return `<div class="group"><div class="row proj" data-strat="${esc(s.id)}">
      <div class="info"><div class="name">${ts.length ? `<button type="button" class="tg" data-tg="${esc(s.id)}" aria-expanded="${open}">${open ? "▾" : "▸"}</button>` : `<span class="tg-sp"></span>`}${esc(shortText(s.strategy, 70))}</div>
        <div class="meta"><span class="pill p-low">${esc(s.period)}</span>${g ? `<span class="pill" title="${esc(g.team_goal)}">팀 목표 · ${esc(shortText(g.team_goal, 24))}</span>` : ""}</div>
        <div class="meta muted"><span>업무 ${strategyTasks(s.id).length}건${p !== null ? ` · 평균 진척 ${p}%` : ""}</span><button type="button" class="link-btn" data-addtask="${esc(s.id)}">+ 업무 추가</button></div>
        ${p !== null ? `<div class="prog"><i style="width:${p}%"></i></div>` : ""}</div>
      <div class="track">${ticks(false)}${td}<i class="bar" style="left:${pos(s0)}%;width:${Math.max(pos(s1) - pos(s0), .6)}%" title="${esc(s.period)} ${esc(s0)} ~ ${esc(s1)}"></i>
        ${open ? "" : strategyTasks(s.id).filter(x => isDate(x.target_date)).map(x => `<i class="ms ${x.state === "완료" ? "done" : isLate(x) ? "late" : ""}" style="left:${pos(x.target_date)}%"></i>`).join("")}</div></div>
      ${open ? ts.map(taskRow).join("") : ""}</div>`;
  };
  const groups = S.business.map(bz => ({ title: bz.business_goal, list: S.strategies.filter(s => bizOf(s)?.id === bz.id) }));
  const noBiz = S.strategies.filter(s => !bizOf(s)); if (noBiz.length) groups.push({ title: "사업부 목표 미연결 팀 전략", list: noBiz });
  const sortP = l => l.slice().sort((x, y) => PERIOD_ORDER.indexOf(x.period) - PERIOD_ORDER.indexOf(y.period) || String(x.created_at).localeCompare(String(y.created_at)));
  const orphan = S.tasks.filter(x => !x.strategy_id || !S.strategies.some(s => s.id === x.strategy_id)).filter(taskMatch);
  const owners = [...new Set(S.tasks.map(x => x.owner))];
  $("#boardView").innerHTML = `
    <div class="toolbar">
      <input class="field grow" id="q" placeholder="팀 전략·업무·담당자 검색" value="${esc(S.filter.q)}">
      <select class="field" id="fOwner" style="width:auto"><option value="">전체 담당자</option>${owners.map(o => `<option value="${esc(o)}" ${o === owner ? "selected" : ""}>${esc(memberName(o))}</option>`).join("")}</select>
      <button class="btn" id="addTaskAny" type="button">+ 업무 추가</button>
      <button class="btn primary" id="addStrat" type="button">+ 주요 프로젝트(팀 전략) 등록</button>
    </div>
    <section class="board">
      <div class="axis"><div class="lh">${S.year}년 · 사업부 목표 → 팀 전략 → 업무</div><div class="track">${ticks(true)}</div></div>
      ${groups.map(gr => { const body = sortP(gr.list).map(stratBlock).join(""); return body ? `<div class="biz-h" title="${esc(gr.title)}"><span class="pill p-high">사업부 목표</span> ${esc(shortText(gr.title, 120))}</div>${body}` : ""; }).join("") || `<div class="empty">${S.year}년 팜빌 팀 전략이 아직 없습니다. <b>+ 주요 프로젝트(팀 전략) 등록</b>으로 추가해 보세요.</div>`}
      ${orphan.length ? `<div class="biz-h"><span class="pill">미연결</span> 팀 전략에 연결되지 않은 팜빌 업무 ${orphan.length}건</div><div class="group">${orphan.map(taskRow).join("")}</div>` : ""}
    </section>
    <div class="legend"><span><i class="bar" style="position:static;transform:none;width:22px;display:inline-block"></i>팀 전략 기간(반기·분기)</span><span><i class="ms"></i>업무 목표일</span><span><i class="ms done"></i>완료</span><span><i class="ms late"></i>지연</span><span><i class="today"></i>오늘</span></div>`;
  $("#q").oninput = e => { S.filter.q = e.target.value; renderBoard(); const i = $("#q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
  $("#fOwner").onchange = e => { S.filter.owner = e.target.value; renderBoard(); };
  $("#addStrat").onclick = openStrategyForm;
  $("#addTaskAny").onclick = () => openTaskForm(null, null);
  $("#boardView").querySelectorAll("[data-tg]").forEach(b => b.onclick = e => { e.stopPropagation(); const id = b.dataset.tg; S.collapsed.has(id) ? S.collapsed.delete(id) : S.collapsed.add(id); saveCollapsed(); renderBoard(); });
  $("#boardView").querySelectorAll("[data-addtask]").forEach(b => b.onclick = e => { e.stopPropagation(); openTaskForm(null, b.dataset.addtask); });
  $("#boardView").querySelectorAll(".row.sub").forEach(r => { r.onclick = () => { S.openTask = r.dataset.task; renderDrawer(); }; r.onkeydown = e => { if (e.key === "Enter") r.click(); }; });
}

/* 업무 상세 */
function renderDrawer() {
  const layer = $("#layer"), keep = [...layer.querySelectorAll(".modal-scrim,.modal")];
  let d = $("#drawerWrap"); const x = S.tasks.find(t => t.key === S.openTask);
  if (!x) { d?.remove(); return; }
  if (!d) { d = document.createElement("div"); d.id = "drawerWrap"; layer.prepend(d); }
  const s = S.strategies.find(z => z.id === x.strategy_id), mine = x.owner === S.user.id;
  d.innerHTML = `<div class="scrim" id="dScrim"></div><aside class="drawer" role="dialog" aria-label="업무 상세">
    <div class="dh"><div><div class="meta" style="margin-bottom:6px"><span class="pill">${esc(x.state)}</span>${isLate(x) ? `<span class="pill s-지연">지연</span>` : ""}<span class="pill">${esc(memberName(x.owner))}</span></div><h2>${esc(x.title)}</h2></div><button class="btn sm" id="dClose" type="button">닫기</button></div>
    <div class="card"><h3>업무 정보${mine ? `<button class="btn sm primary" id="dEdit" type="button">이번 주 진척 입력</button>` : ""}</h3>
      <dl class="kv"><dt>팀 전략</dt><dd>${s ? esc(s.period + " · " + s.strategy) : "미연결"}</dd><dt>프로젝트</dt><dd>${esc(x.project || "-")}</dd>
      <dt>일정</dt><dd class="mono">${esc(x.start_date || "시작 미정")} → ${esc(x.target_date || "목표 미정")}</dd><dt>진척</dt><dd>${esc(x.progress ?? 0)}% <span class="muted">(${esc(x.week)} 주간 보고 기준)</span></dd>
      <dt>주요 성과</dt><dd>${esc(x.result || "-")}</dd></dl>
      ${mine ? "" : `<p class="hint" style="margin:0">다른 팀원의 업무는 보기만 할 수 있습니다. 진척 입력은 담당자 본인이 합니다.</p>`}</div>
    <div class="card"><h3>주간 진척 기록 <span class="muted" style="font-weight:400">${x.history.length}주</span></h3>
      <div class="hist">${x.history.map(h => `<div class="h-item"><div class="h-head"><span class="pill">${esc(h.week)} 주간</span><span class="pill">${esc(h.state)}</span><span class="mono">${esc(h.progress ?? 0)}%</span>${h.status === "draft" ? `<span class="pill warn-p">임시저장</span>` : ""}</div>
        <div class="wk-grid"><div><b>한 일</b><p class="detail">${esc(h.done || "-")}</p></div><div><b>할 일</b><p class="detail">${esc(h.todo || "-")}</p></div></div></div>`).join("")}</div></div>
    ${(x.change_log || []).length ? `<div class="card"><h3>계획 변경 사유</h3><div class="hist">${x.change_log.slice().reverse().map(c => `<div class="h-item"><div class="h-head"><span class="mono">${esc(fmtTime(c.at))}</span><span>${esc(c.by || "")}</span></div><div class="h-reason"><b>사유</b> ${esc(c.reason)}</div><div class="h-diff">${(c.changes || []).map(v => `<div><b>${esc(v.label)}</b>: <s>${esc(v.from || "없음")}</s> → ${esc(v.to || "없음")}</div>`).join("")}</div></div>`).join("")}</div></div>` : ""}
  </aside>`;
  $("#dScrim").onclick = $("#dClose").onclick = () => { S.openTask = null; renderDrawer(); };
  if ($("#dEdit")) $("#dEdit").onclick = () => openTaskForm(x, x.strategy_id);
  keep.forEach(n => layer.appendChild(n));
}

/* ---------- 모달 ---------- */
function closeModal() { $("#layer").querySelectorAll(".modal,.modal-scrim").forEach(e => e.remove()); }
function modal(html) { closeModal(); const l = $("#layer"); l.insertAdjacentHTML("beforeend", `<div class="scrim modal-scrim"></div><div class="modal" role="dialog">${html}</div>`); l.querySelector(".modal-scrim").onclick = closeModal; return l.querySelector(".modal"); }

/* 주요 프로젝트 = 팀워크 팀 전략 등록 */
function openStrategyForm() {
  const bizOpts = S.business.map(b => `<option value="${esc(b.id)}">${esc(shortText(b.business_goal, 80))}</option>`).join("");
  const m = modal(`<h2 style="font-size:18px">주요 프로젝트(팀 전략) 등록</h2>
    <p class="hint" style="margin:0">팀워크의 <b>${S.year}년 팜빌</b> 팀 전략으로 등록됩니다. 팀워크 관리자/책임자 권한이 필요합니다.</p>
    <form class="form" novalidate>
      <label class="full">사업부 목표 *<select class="field" id="s_biz"><option value="">선택</option>${bizOpts}</select></label>
      <label class="full">팀 목표 *<select class="field" id="s_goal"></select></label>
      <label>기간 구분<select class="field" id="s_ptype"><option value="half">반기</option><option value="quarter">분기</option></select></label>
      <label>기간 *<select class="field" id="s_period"></select></label>
      <label class="full">팀 전략(주요 프로젝트) 내용 *<textarea class="field" id="s_text" maxlength="5000" placeholder="예: 팜빌 약국 회원 리텐션 캠페인 운영"></textarea></label>
    </form><div class="err" id="sErr"></div>
    <div class="actions"><button class="btn" id="sCancel" type="button">취소</button><button class="btn primary" id="sSave" type="button">팀워크에 등록</button></div>`);
  const fillGoals = () => { const bid = $("#s_biz", m).value; const list = S.goals.filter(g => !bid || g.business_goal_id === bid); const all = list.length ? list : S.goals;
    $("#s_goal", m).innerHTML = all.length ? `<option value="">선택</option>` + all.map(g => `<option value="${esc(g.id)}">${esc(shortText(g.team_goal, 80))}</option>`).join("") : `<option value="">${S.year}년 팜빌 팀 목표가 없습니다 (팀워크에서 먼저 등록)</option>`; };
  const fillPeriods = () => { $("#s_period", m).innerHTML = PERIODS[$("#s_ptype", m).value].map(p => `<option>${p}</option>`).join(""); };
  $("#s_biz", m).onchange = fillGoals; $("#s_ptype", m).onchange = fillPeriods; fillGoals(); fillPeriods();
  $("#sCancel", m).onclick = closeModal;
  $("#sSave", m).onclick = async () => {
    const err = t => { $("#sErr", m).textContent = t; };
    const goal_id = $("#s_goal", m).value, strategy = $("#s_text", m).value.trim();
    if (!$("#s_biz", m).value) return err("사업부 목표를 선택해 주세요.");
    if (!goal_id) return err("팀 목표를 선택해 주세요.");
    if (!strategy) return err("팀 전략 내용을 입력해 주세요.");
    $("#sSave", m).disabled = true;
    const r = await sb.from("team_goal_strategies").insert({ goal_id, period_type: $("#s_ptype", m).value, period: $("#s_period", m).value, strategy, created_by: S.user.id }).select().single();
    if (r.error) { $("#sSave", m).disabled = false; return err(dbMsg(r.error)); }
    closeModal(); toast("팀워크에 팀 전략을 등록했습니다."); await loadAll();
  };
}

/* 업무 등록·주간 진척 입력 (본인 주간보고에 저장) */
function openTaskForm(task, strategyId) {
  const week = mondayOf(todayKST()), editing = !!task;
  const myGoals = S.goalSets.filter(s => s.user_id === S.user.id).flatMap(s => (s.rows || []).map((row, i) => ({ ...row, key: s.id + ":" + i }))).filter(r => String(r.personal_goal || "").trim());
  const sid = task?.strategy_id || strategyId || "";
  const v = task || { title: "", project: "", start_date: "", target_date: "", state: "진행", progress: 0, result: "", personal_goal_id: "" };
  const prevNotes = task ? task.history.find(h => h.week < week) : null;
  const thisWeek = task && task.week === week ? task : null;
  const strategyOpts = `<option value="">팀 전략 미연결</option>` + S.strategies.map(s => `<option value="${esc(s.id)}" ${s.id === sid ? "selected" : ""}>${esc(s.period + " · " + shortText(s.strategy, 60))}</option>`).join("");
  const m = modal(`<h2 style="font-size:18px">${editing ? "이번 주 진척 입력" : "팜빌 업무 추가"}</h2>
    <p class="hint" style="margin:0">내 <b>${week} 주간</b> 팀워크 보고에 저장됩니다(서비스: 팜빌). ${S.reports.some(r => r.user_id === S.user.id && r.week_start === week) ? "" : "이번 주 보고가 없으면 임시저장으로 만들어지며, 제출은 팀워크에서 합니다."}</p>
    <form class="form" novalidate>
      <label class="full">팀 전략(주요 프로젝트)<select class="field" id="t_strat">${strategyOpts}</select></label>
      <label class="full">업무명 *<input class="field" id="t_title" maxlength="200" value="${esc(v.title)}"></label>
      <label>프로젝트명 *<input class="field" id="t_project" maxlength="200" value="${esc(v.project)}" placeholder="팀워크 보고의 프로젝트 칸"></label>
      <label>개인 목표<select class="field" id="t_goal"><option value="">선택 안 함</option>${myGoals.map(g => `<option value="${esc(g.key)}" ${g.key === v.personal_goal_id ? "selected" : ""}>${esc(shortText(g.personal_goal, 50))}</option>`).join("")}</select></label>
      <label>시작일<input class="field mono" type="date" id="t_start" value="${esc(v.start_date || "")}"></label>
      <label>목표일 *<input class="field mono" type="date" id="t_due" value="${esc(v.target_date || "")}"></label>
      <label>상태<select class="field" id="t_state">${STATES.map(s => `<option ${s === v.state ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      <label>진척(%)<select class="field" id="t_prog">${Array.from({ length: 21 }, (_, n) => n * 5).map(p => `<option value="${p}" ${p === Number(v.progress || 0) ? "selected" : ""}>${p}%</option>`).join("")}</select></label>
      ${prevNotes ? `<div class="full prev-box"><b>지난 보고(${esc(prevNotes.week)})</b><div class="wk-grid"><div><small>한 일</small><p class="detail">${esc(prevNotes.done || "-")}</p></div><div><small>할 일</small><p class="detail">${esc(prevNotes.todo || "-")}</p></div></div></div>` : ""}
      <label class="full">금주 한 일<textarea class="field" id="t_done" maxlength="3000" placeholder="이번 주 이 업무에서 한 일">${esc(thisWeek?.week_done || "")}</textarea></label>
      <label class="full">차주 할 일<textarea class="field" id="t_todo" maxlength="3000" placeholder="다음 주 이 업무에서 할 일">${esc(thisWeek?.next_todo || "")}</textarea></label>
      <label class="full">주요 성과<textarea class="field" id="t_result" maxlength="3000">${esc(v.result || "")}</textarea></label>
      ${editing ? `<div class="reason-box full"><label for="t_reason">계획 변경 사유 (업무명·일정을 바꿀 때 필수)</label><textarea class="field" id="t_reason" maxlength="1000" placeholder="예: 협력사 일정 변경 요청(유선 협의, 메일로 확인 예정)"></textarea></div>` : ""}
    </form><div class="err" id="tErr"></div>
    <div class="actions"><button class="btn" id="tCancel" type="button">취소</button><button class="btn primary" id="tSave" type="button">팀워크에 저장</button></div>`);
  $("#t_state", m).onchange = e => { if (e.target.value === "완료") $("#t_prog", m).value = "100"; };
  $("#t_strat", m).onchange = e => { const s = S.strategies.find(z => z.id === e.target.value); if (s && !$("#t_project", m).value.trim()) $("#t_project", m).value = shortText(s.strategy, 40); };
  if (!editing && sid) $("#t_strat", m).dispatchEvent(new Event("change"));
  $("#tCancel", m).onclick = closeModal;
  $("#tSave", m).onclick = async () => {
    const g = id => $("#" + id, m).value.trim(), err = t => { $("#tErr", m).textContent = t; };
    const it = { title: g("t_title"), project: g("t_project"), start_date: g("t_start"), target_date: g("t_due"), state: g("t_state"), progress: Number(g("t_prog")), result: g("t_result"), week_done: g("t_done"), next_todo: g("t_todo"), personal_goal_id: g("t_goal"), strategy_id: g("t_strat"), service: TW.service };
    if (!it.title || !it.project) return err("업무명과 프로젝트명을 입력해 주세요.");
    if (!isDate(it.target_date)) return err("목표일을 입력해 주세요.");
    if (it.start_date && it.start_date > it.target_date) return err("시작일이 목표일보다 늦습니다.");
    let log = task?.change_log || [];
    if (editing) {
      const labels = { title: "업무명", start_date: "시작일", target_date: "목표일" };
      const changes = Object.keys(labels).filter(k => String(task[k] || "") !== String(it[k] || "")).map(k => ({ label: labels[k], from: task[k] || "", to: it[k] || "" }));
      if (changes.length) { const reason = g("t_reason"); if (!reason) { $("#t_reason", m).focus(); return err("업무명·일정을 바꾸면 계획 변경 사유를 입력해야 합니다."); }
        log = [...log, { at: new Date().toISOString(), by: S.me?.name || "", reason, changes }].slice(-20); }
    }
    if (log.length) it.change_log = log;
    $("#tSave", m).disabled = true;
    try { await saveToWeeklyReport(task ? { ...stripMeta(task), ...it } : { id: newTaskId(), ...it }); closeModal(); toast("팀워크 주간보고에 저장했습니다."); await loadAll(); if (task) { S.openTask = S.user.id + ":" + task.id; renderDrawer(); } }
    catch (e) { $("#tSave", m).disabled = false; err(dbMsg(e)); }
  };
}
const stripMeta = t => { const { key, owner, week, reportId, reportStatus, history, ...rest } = t; return rest; };
async function saveToWeeklyReport(item) {
  const week = mondayOf(todayKST());
  const own = S.reports.filter(r => r.user_id === S.user.id && r.week_start === week).sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))[0];
  if (own) {
    const items = (own.items || []).map((x, n) => ({ ...x, id: itemId(own, x, n) }));
    const i = items.findIndex(x => x.id === item.id);
    if (i >= 0) items[i] = { ...items[i], ...item }; else items.push(item);
    let q = sb.from("reports").update({ items, updated_at: new Date().toISOString() }).eq("id", own.id);
    if (own.updated_at) q = q.eq("updated_at", own.updated_at);
    const r = await q.select();
    if (r.error) throw r.error;
    if (!r.data?.length) throw new Error("이번 주 보고가 다른 창(팀워크)에서 먼저 수정되었습니다. 새로고침 후 다시 저장해 주세요.");
  } else {
    const r = await sb.from("reports").insert({ user_id: S.user.id, week_start: week, report_date: todayKST(), status: "draft", items: [item], issues: "", next_plan: "", updated_at: new Date().toISOString() }).select().single();
    if (r.error) throw r.error;
  }
}

document.addEventListener("keydown", e => { if (e.key === "Escape") { if ($(".modal")) closeModal(); else if (S.openTask) { S.openTask = null; renderDrawer(); } } });
start();
