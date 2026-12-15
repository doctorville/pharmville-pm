# 팜빌 협업 관리

팜빌 협력팀의 목표(OKR)·실행전략·업무·보고서를 한곳에서 관리하는 웹앱입니다.

- 접속 주소: https://doctorville.github.io/pharmville-pm/
- 화면: GitHub Pages (정적 파일) · 데이터: 기존 팜빌 PM **Supabase DB 그대로** (`keamsvxqrtdfnibutcwr`)
- 로그인: **별도 로그인 창**(`login.html`)에서 등록된 메일로 인증코드 로그인 (기존 PM 계정 그대로)

## 메뉴
| 메뉴 | 내용 |
| --- | --- |
| 홈 | 협력팀별 KPI — 전체·진행·완료·지연 업무, 평균 진척도, KR 달성률, 팜빌 지표(누적·신규 회원, MAU, 포인트 사용), 팀 카드, 지연·2주 내 종료 업무 |
| 목표설정 | 연도별(기본 2027년) 목표(Objective) → 핵심 결과(KR, 기준·목표·현재값, 대시보드 지표 자동 연동 가능) · 실행전략(실행팀·기간) |
| 업무관리 | 실행전략 하위 업무 단위. 업무명·실행팀(복수)·시작일·종료일·상태·진척도 / **팀을 선택해 한 일·할 일**(+ 미흡한 점·대응 방안) 기록 / 결과물(드라이브 업로드, HTML·웹 링크) |
| 보고서 | 기간·대상 팀 선택 → 초안(보고요약 · 1.보고 개요 · 2.지표 관리 · 3.업무 성과(실행전략별 한 일·할 일·미흡한 점·대응 방안) · 4.향후 계획 및 이슈 · 참고자료) → 편집·미리보기 → 저장(수정 이력 자동) → Word 다운로드·인쇄 |
| 관리(관리자) | 협력팀 추가·**이름 변경**·순서·사용 중지, 계정 등록·권한·중지·삭제 |

보고서는 [tf-worklog](https://ojungin.github.io/tf-worklog/) 보고서 기능과 같은 방식입니다: '보고의 건' 양식, 회색 보고요약 박스, 본문 표기 규칙, 지표 월별 표 + 선형 그래프(올해 실선·전년 점선), 전년 동기 비교, 참고자료 표, Word(.docx) 출력, 저장 이력·버전 복원, 동시 저장 충돌 확인.

## 권한
- 목표·KR·실행전략·협력팀·계정: 관리자 등록·수정·삭제 (KR 현재값은 구성원도 갱신)
- 업무·기록·결과물: 구성원 등록·수정, 삭제는 작성자 또는 관리자
- 보고서: 구성원 생성·수정, 삭제는 관리자. 이력은 DB 트리거가 자동 기록

## 파일 구성
| 파일 | 역할 |
| --- | --- |
| `index.html`, `assets/app.js`, `assets/app.css` | 앱 화면·동작 |
| `login.html`, `assets/login.js` | 별도 로그인 창 (`?svc=pm` 앱 로그인, `?svc=dash` 닥터빌 대시보드 로그인) |
| `config.js` | Supabase 주소·anon 키, 대시보드(Nhost) 주소, 드라이브 업로드 주소, 기본 연도 |
| `sql/00_base_setup.sql`, `sql/01_base_attachments.sql` | 기존 PM DB 설정 (이미 적용됨, 참고용) |
| `sql/02_collab.sql` | **신규 테이블(pm_*)·RLS** — SQL Editor에서 1회 실행 |
| `sql/03_rename_team.sql` | **협력팀 이름 변경 함수** — SQL Editor에서 1회 실행 (목표·실행전략·업무·기록·결과물·계정의 팀명을 함께 변경) |
| `apps-script/drive_upload.gs` | 결과물 업로드 웹 앱 (doctorville123@gmail.com 계정에 배포) |

기존 파일(`app.js`, `pm.js`, `legacy/`, `firebase-config.js`, `firestore.rules`, `nhost-client.mjs`, `tw-config.js`, `supabase-config.js`, `supabase-*.sql`)은 삭제합니다. 기존 DB 테이블(projects·tasks·history·attachments)은 지우지 않고 그대로 둡니다.

## 적용 순서
1. **DB**: Supabase → SQL Editor → `sql/02_collab.sql` 전체 붙여 넣고 Run (여러 번 실행해도 안전)
2. **드라이브 업로드** (doctorville123@gmail.com 으로 로그인)
   1. https://script.google.com → 새 프로젝트 → `apps-script/drive_upload.gs` 붙여넣기 → 저장
   2. `pvSetup` 실행 → 권한 승인 (내 드라이브에 「팜빌협력관리」 폴더 생성/확인)
   3. 배포 → 새 배포 → 웹 앱 / 실행 사용자: **나** / 액세스: **모든 사용자** → `/exec` 주소를 `config.js`의 `driveUploadUrl`에 입력
   - 파일은 「팜빌협력관리/{실행팀}/」에 `YYYYMMDD_업무명_원본파일명`으로 저장됩니다. 업로드 전 Supabase 로그인 토큰과 등록 계정 여부를 확인합니다.
   - 협력팀이 파일을 열어 보려면 폴더를 공유하거나 스크립트의 `PV_LINK_SHARE`를 `true`로 바꿉니다.
3. **배포**: 이 폴더 내용을 저장소 루트에 올리고 기존 파일 삭제 → GitHub Pages 자동 반영
4. **팜빌 지표**: 홈 → 팜빌 지표 → **대시보드에서 불러오기** → 별도 창에서 닥터빌 대시보드 계정(내부 담당자)으로 로그인
   - 대시보드 DB 저장본 `api|get|pv`(회원정보) · `api|activityPv`(활동성) · `file|data/pv_points.enc.json`(포인트)의 월별 값을 읽어 `pm_metrics`에 저장 → 모든 사용자가 홈·KR·보고서에서 사용
   - 대시보드에서 팜빌 회원·활동성·포인트 메뉴를 갱신한 뒤 다시 불러오면 최신 값이 반영됩니다.

## 보안
- 등록되지 않은 메일은 로그인 계정이 만들어지지 않습니다(기존 DB 트리거).
- 모든 pm_* 테이블은 RLS로 등록·사용 중 계정만 조회 가능합니다. anon 키는 공개되어도 되는 키입니다.
- 대시보드 토큰은 이 브라우저에만 저장되며, 지표는 월별 집계값만 저장합니다.
