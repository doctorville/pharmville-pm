// 팜빌 협업 관리 — 별도 로그인 창
//  login.html?svc=pm   : 팜빌 협업 관리(Supabase) 메일 인증코드 로그인
//  login.html?svc=dash : 닥터빌 대시보드(Nhost) 메일 인증코드 로그인 — 팜빌 지표 불러오기용
// 로그인 결과(세션)는 같은 주소(origin)의 저장소에 남고, 원래 창에 알린 뒤 이 창은 닫힙니다.
(function () {
  'use strict';
  var C = window.PV_CONFIG || {};
  var svc = new URLSearchParams(location.search).get('svc') === 'dash' ? 'dash' : 'pm';
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var body = $('#lgBody');
  var DASH_STORE = 'pv-collab.dash.session';

  if (svc === 'dash') {
    $('#lgTitle').textContent = '닥터빌 대시보드 로그인';
    $('#lgSub').textContent = '팜빌 회원정보·활동성·포인트 지표를 불러오기 위한 대시보드 계정 로그인입니다';
    document.title = '대시보드 로그인 · 팜빌 협업 관리';
  }

  function done() {
    try { if (window.opener && !window.opener.closed) window.opener.postMessage({ type: 'pv-login', svc: svc }, location.origin); } catch (e) {}
    body.innerHTML = '<p class="ok">로그인되었습니다. 이 창은 자동으로 닫힙니다.</p><p class="muted">닫히지 않으면 이 창을 닫고 원래 화면으로 돌아가세요.</p>';
    setTimeout(function () { window.close(); }, 700);
  }

  // ── 인증 백엔드 ───────────────────────────────────────────────
  var api;
  if (svc === 'pm') {
    if (!window.supabase) { body.innerHTML = '<p class="err">로그인 모듈을 불러오지 못했습니다. 새로고침 해주세요.</p>'; return; }
    var sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { storageKey: 'pv-collab-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    api = {
      check: function () { return sb.auth.getSession().then(function (r) { return !!(r.data && r.data.session); }); },
      registered: function (email) { return sb.rpc('is_registered', { p_email: email }).then(function (r) { if (r.error) throw r.error; return !!r.data; }); },
      send: function (email) { return sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true } }).then(function (r) { if (r.error) throw r.error; }); },
      verify: function (email, code) { return sb.auth.verifyOtp({ email: email, token: code, type: 'email' }).then(function (r) { if (r.error) throw r.error; }); }
    };
  } else {
    var authUrl = 'https://' + C.dashNhostSubdomain + '.auth.' + C.dashNhostRegion + '.nhost.run/v1';
    var post = function (path, b) {
      return fetch(authUrl + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(function (r) {
        return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {} if (!r.ok) { var er = new Error((j && (j.message || j.error)) || ('HTTP ' + r.status)); er.status = r.status; throw er; } return j; });
      });
    };
    api = {
      check: function () { try { var s = JSON.parse(localStorage.getItem(DASH_STORE) || 'null'); return Promise.resolve(!!(s && s.expiresAt > Date.now() + 60000)); } catch (e) { return Promise.resolve(false); } },
      registered: function () { return Promise.resolve(true); },
      send: function (email) { return post('/signin/otp/email', { email: email }); },
      verify: function (email, code) {
        return post('/signin/otp/email/verify', { email: email, otp: code }).then(function (j) {
          var s = j && j.session; if (!s) throw new Error('인증코드가 맞지 않습니다.');
          localStorage.setItem(DASH_STORE, JSON.stringify({ accessToken: s.accessToken, refreshToken: s.refreshToken, expiresAt: Date.now() + Number(s.accessTokenExpiresIn || 900) * 1000, user: s.user ? { id: s.user.id, email: s.user.email, displayName: s.user.displayName } : null }));
        });
      }
    };
  }
  var msg = function (e) {
    var m = String((e && e.message) || e || '');
    if (/rate|seconds|too many/i.test(m)) return '잠시 후 다시 시도해 주세요. (요청이 너무 잦습니다)';
    if (/expired|invalid|token|otp/i.test(m)) return '인증코드가 맞지 않거나 만료되었습니다.';
    if (/등록되지|Database error/i.test(m)) return '등록되지 않은 계정입니다. 관리자에게 계정 등록을 요청하세요.';
    return m || '처리하지 못했습니다.';
  };

  function viewEmail(prev) {
    body.innerHTML = '<form id="fE"><label class="lbl" for="em">메일 주소</label><input class="input" id="em" type="email" autocomplete="email" required value="' + esc(prev || '') + '" placeholder="name@company.com">' +
      '<p class="err" id="er"></p><button class="btn primary wide" type="submit">인증코드 받기</button></form>';
    $('#em').focus();
    $('#fE').onsubmit = function (ev) {
      ev.preventDefault();
      var email = $('#em').value.trim().toLowerCase(), b = this.querySelector('button');
      b.disabled = true; b.textContent = '보내는 중…'; $('#er').textContent = '';
      api.registered(email).then(function (ok) { if (!ok) throw new Error('등록되지 않은 계정입니다. 관리자에게 계정 등록을 요청하세요.'); return api.send(email); })
        .then(function () { viewCode(email); })
        .catch(function (e) { $('#er').textContent = msg(e); b.disabled = false; b.textContent = '인증코드 받기'; });
    };
  }
  function viewCode(email) {
    body.innerHTML = '<p class="muted"><b>' + esc(email) + '</b>로 보낸 인증코드를 입력하세요.</p><form id="fC"><label class="lbl" for="cd">인증코드</label>' +
      '<input class="input code" id="cd" inputmode="numeric" autocomplete="one-time-code" required maxlength="10" placeholder="000000">' +
      '<p class="err" id="er"></p><button class="btn primary wide" type="submit">로그인</button></form>' +
      '<div class="lg-f"><button class="link" id="back">메일 다시 입력</button><button class="link" id="again">코드 다시 받기</button></div>';
    $('#cd').focus();
    $('#back').onclick = function () { viewEmail(email); };
    $('#again').onclick = function () { api.send(email).then(function () { $('#er').textContent = '인증코드를 다시 보냈습니다.'; }, function (e) { $('#er').textContent = msg(e); }); };
    $('#fC').onsubmit = function (ev) {
      ev.preventDefault();
      var b = this.querySelector('button'); b.disabled = true; b.textContent = '확인 중…'; $('#er').textContent = '';
      api.verify(email, $('#cd').value.replace(/\s/g, '')).then(done).catch(function (e) { $('#er').textContent = msg(e); b.disabled = false; b.textContent = '로그인'; });
    };
  }
  api.check().then(function (ok) {
    if (ok) { body.innerHTML = '<p class="ok">이미 로그인되어 있습니다.</p><div class="lg-f"><button class="btn primary" id="go">계속</button><button class="link" id="other">다른 계정으로 로그인</button></div>';
      $('#go').onclick = done; $('#other').onclick = function () { viewEmail(); };
    } else viewEmail();
  });
})();
