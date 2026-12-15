/**
 * 팜빌 협업 관리 — 결과물 업로드 웹 앱 (단독 Apps Script 프로젝트)
 *
 * 소유·실행 계정: doctorville123@gmail.com
 * 저장 위치: 내 드라이브 / 팜빌협력관리 / {실행팀} /  (파일 이름: {YYYYMMDD}_{업무명}_{원본 파일명})
 *
 * 흐름: 팜빌 협업 관리 화면 → 이 웹 앱으로 파일 1개씩 전송(로그인 토큰 포함)
 *       → Supabase 에서 토큰과 등록 계정 여부 확인 → 「팜빌협력관리」 폴더에 저장 → 파일 정보(id·주소) 반환
 *       사용자는 구글에 따로 로그인하지 않습니다. 파일은 doctorville123 계정의 드라이브에 저장됩니다.
 *
 * 배포 (doctorville123@gmail.com 으로 로그인한 상태에서)
 *   1. https://script.google.com → 새 프로젝트 → 이 파일 내용 붙여넣기 → 저장
 *   2. 편집기 상단 함수 선택에서 pvSetup 실행 → 권한 승인 (드라이브·외부 요청)
 *   3. 배포 → 새 배포 → 유형: 웹 앱 / 실행 사용자: 나 / 액세스 권한: 모든 사용자 → 배포
 *   4. 발급된 /exec 주소를 저장소 config.js 의 driveUploadUrl 에 넣음
 *   파일은 기본 비공개입니다. 협력팀이 열어 보려면 「팜빌협력관리」 폴더를 팀원 계정과 공유하거나
 *   아래 PV_LINK_SHARE 를 true 로 바꿔 '링크가 있는 사용자 보기'로 저장하세요.
 */
var PV_SUPABASE_URL = 'https://keamsvxqrtdfnibutcwr.supabase.co';
var PV_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtlYW1zdnhxcnRkZm5pYnV0Y3dyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQyMDEzMzIsImV4cCI6MjEwOTc3NzMzMn0.G6t1zs0DVDWOZ6Gcs6T9zAqz4Zo6pDiUPhfwc-ECwUE';
var PV_FOLDER = '팜빌협력관리';
var PV_LINK_SHARE = false;
var PV_MAX_BYTES = 20 * 1024 * 1024;
var PV_BLOCKED = /\.(exe|bat|cmd|com|msi|scr|ps1|vbs|js|jar|sh|app|dll)$/i;

function doGet() {
  return pvJson_({ ok: true, service: 'pharmville-collab-upload', folder: PV_FOLDER });
}

function doPost(e) {
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var who = pvVerify_(String(b.token || ''));
    if (!who.ok) return pvJson_(who);

    var name = pvSafe_(b.name || 'file', 150) || 'file';
    var mime = String(b.mime || 'application/octet-stream').slice(0, 120);
    if (PV_BLOCKED.test(name)) return pvJson_({ ok: false, error: '실행 파일은 올릴 수 없습니다: ' + name });
    var bytes = Utilities.base64Decode(String(b.b64 || ''));
    if (!bytes.length) return pvJson_({ ok: false, error: '빈 파일입니다: ' + name });
    if (bytes.length > PV_MAX_BYTES) return pvJson_({ ok: false, error: '파일당 20MB 이하만 올릴 수 있습니다: ' + name });

    var team = pvSafe_(b.team || '공통', 40) || '공통';
    var work = pvSafe_(b.work || '', 60);
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    var folder;
    try { folder = pvSub_(pvRoot_(), team); } finally { lock.releaseLock(); }

    var day = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd');
    var file = folder.createFile(Utilities.newBlob(bytes, mime, day + '_' + (work ? work + '_' : '') + name));
    file.setDescription('팜빌 협업 관리 결과물 · ' + team + ' · ' + (b.work || '') + ' · 업로드 ' + who.email);
    if (PV_LINK_SHARE) file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return pvJson_({ ok: true, file: { id: file.getId(), name: name, size: bytes.length, mime: mime, url: file.getUrl() } });
  } catch (err) {
    return pvJson_({ ok: false, error: '업로드 오류: ' + (err && err.message || err) });
  }
}

// 로그인 토큰 확인 → 등록·사용 중 계정인지 DB 함수(is_member)로 확인
function pvVerify_(token) {
  if (!token) return { ok: false, error: '로그인이 필요합니다.' };
  var h = { apikey: PV_ANON_KEY, Authorization: 'Bearer ' + token };
  var u = UrlFetchApp.fetch(PV_SUPABASE_URL + '/auth/v1/user', { headers: h, muteHttpExceptions: true });
  if (u.getResponseCode() !== 200) return { ok: false, error: '로그인이 만료되었습니다. 다시 로그인한 뒤 올려 주세요.' };
  var email = (JSON.parse(u.getContentText()).email || '').toLowerCase();
  var m = UrlFetchApp.fetch(PV_SUPABASE_URL + '/rest/v1/rpc/is_member', {
    method: 'post', contentType: 'application/json', payload: '{}', headers: h, muteHttpExceptions: true
  });
  if (m.getResponseCode() !== 200 || String(m.getContentText()).trim() !== 'true') return { ok: false, error: '등록된 계정만 파일을 올릴 수 있습니다.' };
  return { ok: true, email: email };
}

function pvRoot_() {
  var it = DriveApp.getRootFolder().getFoldersByName(PV_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(PV_FOLDER);
}
function pvSub_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function pvSafe_(s, n) {
  return String(s).replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, n);
}
function pvJson_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 편집기에서 한 번 실행: 드라이브·외부 요청 권한 승인 + 「팜빌협력관리」 폴더 확인(없으면 생성) */
function pvSetup() {
  var folder = pvRoot_();
  var r = UrlFetchApp.fetch(PV_SUPABASE_URL + '/auth/v1/user', { headers: { apikey: PV_ANON_KEY }, muteHttpExceptions: true });
  Logger.log('폴더: ' + folder.getUrl());
  Logger.log('Supabase 연결 확인(401/403이면 정상): ' + r.getResponseCode());
}
