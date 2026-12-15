-- ─────────────────────────────────────────────────────────────
-- 팜빌 협업 관리 · 신규 테이블 (기존 Supabase DB 그대로 사용)
-- 전제: 00_base_setup.sql 이 이미 실행되어 accounts / is_member() / is_admin() / my_email() 이 있음
-- Supabase 대시보드 → SQL Editor → 새 쿼리에 전체를 붙여 넣고 Run (여러 번 실행해도 안전)
-- 기존 projects / tasks / history / attachments 테이블은 건드리지 않습니다.
-- ─────────────────────────────────────────────────────────────

-- ── 공통: 수정 시각·수정자 자동 기록 ─────────────────────────────
create or replace function public.pm_touch() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(nullif(new.created_by,''), public.my_email());
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := public.my_email();
  return new;
end $$;

-- ── 협력팀 ───────────────────────────────────────────────────────
create table if not exists public.pm_teams (
  name        text primary key check (length(trim(name)) > 0),
  color       text not null default '',
  sort        int  not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
insert into public.pm_teams(name, sort) values
  ('콘텐츠운영팀',1),('개발팀',2),('마케팅팀',3),('영업팀',4),('디자인팀',5),('CH본부',6),('더샵',7),('제로샵',8)
on conflict (name) do nothing;

-- ── 목표(OKR) : Objective → Key Result / 실행전략 ───────────────
create table if not exists public.pm_objectives (
  id          uuid primary key default gen_random_uuid(),
  year        int  not null check (year between 2020 and 2100),
  title       text not null check (length(trim(title)) > 0),
  description text not null default '',
  sort        int  not null default 0,
  created_at  timestamptz not null default now(),
  created_by  text,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists pm_objectives_year_idx on public.pm_objectives(year, sort);

-- metric_key: 대시보드 지표와 연결하면 현재값을 자동 계산
--   members_new(신규 회원 합계) · members_cum(누적 회원) · mau(월평균 MAU) · visits(방문수 합계)
--   views(조회수 합계) · points_earn(포인트 적립 합계) · points_use(포인트 사용 합계)
create table if not exists public.pm_key_results (
  id           uuid primary key default gen_random_uuid(),
  objective_id uuid not null references public.pm_objectives(id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  unit         text not null default '',
  baseline     numeric,
  target       numeric,
  current      numeric,
  metric_key   text not null default '',
  team         text not null default '',
  sort         int  not null default 0,
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create index if not exists pm_kr_obj_idx on public.pm_key_results(objective_id, sort);

create table if not exists public.pm_strategies (
  id           uuid primary key default gen_random_uuid(),
  objective_id uuid not null references public.pm_objectives(id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  description  text not null default '',
  teams        text[] not null default '{}',
  start        date,
  due          date,
  sort         int  not null default 0,
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text,
  check (start is null or due is null or start <= due)
);
create index if not exists pm_str_obj_idx on public.pm_strategies(objective_id, sort);

-- ── 업무 : 실행전략 하위 업무 단위 ─────────────────────────────
create table if not exists public.pm_works (
  id           uuid primary key default gen_random_uuid(),
  strategy_id  uuid not null references public.pm_strategies(id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  teams        text[] not null default '{}',
  start        date,
  due          date,
  status       text not null default '진행' check (status in ('대기','진행','완료','보류')),
  progress     int  not null default 0 check (progress between 0 and 100),
  note         text not null default '',
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text,
  check (start is null or due is null or start <= due)
);
create index if not exists pm_works_str_idx on public.pm_works(strategy_id);

-- 팀별 한 일 / 할 일 기록 (하나의 업무에 여러 팀이 각각 입력)
create table if not exists public.pm_work_logs (
  id           uuid primary key default gen_random_uuid(),
  work_id      uuid not null references public.pm_works(id) on delete cascade,
  team         text not null check (length(trim(team)) > 0),
  log_date     date not null default (now() at time zone 'Asia/Seoul')::date,
  done         text not null default '',
  todo         text not null default '',
  issue        text not null default '',   -- 미흡한 점
  action       text not null default '',   -- 대응 방안
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create index if not exists pm_logs_work_idx on public.pm_work_logs(work_id, log_date);

-- 결과물 : 구글 드라이브 업로드 파일 또는 HTML·웹 링크
create table if not exists public.pm_outputs (
  id           uuid primary key default gen_random_uuid(),
  work_id      uuid not null references public.pm_works(id) on delete cascade,
  team         text not null default '',
  kind         text not null check (kind in ('file','link')),
  name         text not null check (length(trim(name)) > 0),
  url          text not null check (url ~* '^https?://'),
  drive_id     text,
  size         bigint,
  mime         text,
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create index if not exists pm_outputs_work_idx on public.pm_outputs(work_id);

-- ── 보고서 (tf-worklog 방식: 초안 → 편집 → 저장, 저장 이력 자동 기록) ──
create table if not exists public.pm_reports (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  period_s     date not null,
  period_e     date not null,
  content      jsonb not null,
  created_at   timestamptz not null default now(),
  created_by   text,
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create table if not exists public.pm_report_revisions (
  id           bigint generated always as identity primary key,
  report_id    uuid not null references public.pm_reports(id) on delete cascade,
  action       text not null check (action in ('create','update')),
  content      jsonb not null,
  by_email     text not null default public.my_email(),
  at           timestamptz not null default now()
);
create index if not exists pm_rev_idx on public.pm_report_revisions(report_id, at desc);

create or replace function public.pm_log_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.pm_report_revisions(report_id, action, content, by_email) values (new.id, 'create', new.content, public.my_email());
  elsif new.content is distinct from old.content then
    insert into public.pm_report_revisions(report_id, action, content, by_email) values (new.id, 'update', new.content, public.my_email());
  end if;
  return null;
end $$;
revoke all on function public.pm_log_report() from public;

-- ── 지표 저장본 (닥터빌 대시보드의 팜빌 회원정보·활동성·포인트 월별 집계) ──
create table if not exists public.pm_metrics (
  key          text primary key,           -- 'pv'
  data         jsonb not null,
  updated_at   timestamptz not null default now(),
  updated_by   text
);

-- ── 트리거 연결 ─────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['pm_teams','pm_objectives','pm_key_results','pm_strategies','pm_works','pm_work_logs','pm_outputs','pm_reports'] loop
    execute format('drop trigger if exists %I on public.%I', t||'_touch', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.pm_touch()', t||'_touch', t);
  end loop;
end $$;
drop trigger if exists pm_reports_log on public.pm_reports;
create trigger pm_reports_log after insert or update on public.pm_reports for each row execute function public.pm_log_report();

-- ── 화면 표시용: 등록 계정 이름·팀 (accounts는 관리자만 전체 조회 가능하므로 함수로 제공) ──
create or replace function public.pm_people() returns table(email text, name text, team text, role text)
language sql stable security definer set search_path = public as $$
  select a.email, a.name, a.team, a.role from public.accounts a where a.active and public.is_member()
$$;
grant execute on function public.pm_people() to authenticated;

create or replace function public.pm_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'email', public.my_email(),
    'member', public.is_member(),
    'admin', public.is_admin(),
    'super', public.is_super(),
    'name', coalesce((select name from public.accounts where email = public.my_email()), public.my_email()),
    'team', coalesce((select team from public.accounts where email = public.my_email()), ''))
$$;
grant execute on function public.pm_me() to authenticated;

-- ── 행 단위 보안(RLS) ───────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['pm_teams','pm_objectives','pm_key_results','pm_strategies','pm_works','pm_work_logs','pm_outputs','pm_reports','pm_report_revisions','pm_metrics'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists %I on public.%I', t||'_sel', t);
    execute format('drop policy if exists %I on public.%I', t||'_ins', t);
    execute format('drop policy if exists %I on public.%I', t||'_upd', t);
    execute format('drop policy if exists %I on public.%I', t||'_del', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member())', t||'_sel', t);
  end loop;
end $$;
grant select, insert, update, delete on public.pm_teams, public.pm_objectives, public.pm_key_results, public.pm_strategies,
  public.pm_works, public.pm_work_logs, public.pm_outputs, public.pm_reports, public.pm_metrics to authenticated;
grant select on public.pm_report_revisions to authenticated;

-- 협력팀·목표(OKR·실행전략): 관리자만 등록·수정·삭제
create policy pm_teams_ins on public.pm_teams for insert to authenticated with check (public.is_admin());
create policy pm_teams_upd on public.pm_teams for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pm_teams_del on public.pm_teams for delete to authenticated using (public.is_admin());
create policy pm_objectives_ins on public.pm_objectives for insert to authenticated with check (public.is_admin());
create policy pm_objectives_upd on public.pm_objectives for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pm_objectives_del on public.pm_objectives for delete to authenticated using (public.is_admin());
create policy pm_strategies_ins on public.pm_strategies for insert to authenticated with check (public.is_admin());
create policy pm_strategies_upd on public.pm_strategies for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pm_strategies_del on public.pm_strategies for delete to authenticated using (public.is_admin());
-- KR: 관리자 전체, 현재값은 구성원도 갱신 가능
create policy pm_key_results_ins on public.pm_key_results for insert to authenticated with check (public.is_admin());
create policy pm_key_results_upd on public.pm_key_results for update to authenticated using (public.is_member()) with check (public.is_member());
create policy pm_key_results_del on public.pm_key_results for delete to authenticated using (public.is_admin());

-- 업무·기록·결과물: 구성원 등록·수정, 삭제는 작성자 또는 관리자
create policy pm_works_ins on public.pm_works for insert to authenticated with check (public.is_member());
create policy pm_works_upd on public.pm_works for update to authenticated using (public.is_member()) with check (public.is_member());
create policy pm_works_del on public.pm_works for delete to authenticated using (public.is_admin() or created_by = public.my_email());
create policy pm_work_logs_ins on public.pm_work_logs for insert to authenticated with check (public.is_member());
create policy pm_work_logs_upd on public.pm_work_logs for update to authenticated using (public.is_member()) with check (public.is_member());
create policy pm_work_logs_del on public.pm_work_logs for delete to authenticated using (public.is_admin() or created_by = public.my_email());
create policy pm_outputs_ins on public.pm_outputs for insert to authenticated with check (public.is_member());
create policy pm_outputs_upd on public.pm_outputs for update to authenticated using (public.is_member()) with check (public.is_member());
create policy pm_outputs_del on public.pm_outputs for delete to authenticated using (public.is_admin() or created_by = public.my_email());

-- 보고서: 구성원 생성·수정, 삭제는 관리자 / 이력은 트리거 전용
create policy pm_reports_ins on public.pm_reports for insert to authenticated with check (public.is_member());
create policy pm_reports_upd on public.pm_reports for update to authenticated using (public.is_member()) with check (public.is_member());
create policy pm_reports_del on public.pm_reports for delete to authenticated using (public.is_admin());

-- 지표 저장본: 구성원이 대시보드 로그인 후 갱신
create policy pm_metrics_ins on public.pm_metrics for insert to authenticated with check (public.is_member());
create policy pm_metrics_upd on public.pm_metrics for update to authenticated using (public.is_member()) with check (public.is_member());
