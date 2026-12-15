-- ─────────────────────────────────────────────────────────────
-- 팜빌 협업 관리 · 협력팀 이름 변경 기능
-- Supabase 대시보드 → SQL Editor → 새 쿼리에 전체를 붙여 넣고 Run (여러 번 실행해도 안전)
--
-- 팀 이름은 여러 테이블에 글자로 저장되어 있어, 이름을 바꿀 때 아래를 한 번에(트랜잭션) 함께 바꿉니다.
--   pm_teams.name · pm_key_results.team · pm_strategies.teams · pm_works.teams
--   pm_work_logs.team · pm_outputs.team · accounts.team
-- 이미 저장된 보고서 본문(pm_reports.content)은 작성 당시 기록이므로 바꾸지 않습니다.
-- ─────────────────────────────────────────────────────────────

create or replace function public.pm_rename_team(p_old text, p_new text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_old text := trim(coalesce(p_old, ''));
  v_new text := trim(coalesce(p_new, ''));
  n_kr int; n_str int; n_work int; n_log int; n_out int; n_acc int;
begin
  if not public.is_admin() then
    raise exception '관리자만 팀 이름을 바꿀 수 있습니다.';
  end if;
  if v_new = '' then
    raise exception '새 팀명을 입력하세요.';
  end if;
  if length(v_new) > 40 then
    raise exception '팀명은 40자 이내로 입력하세요.';
  end if;
  if v_old = v_new then
    return json_build_object('ok', true, 'changed', false);
  end if;
  if not exists (select 1 from public.pm_teams where name = v_old) then
    raise exception '변경할 팀(%)이 없습니다.', v_old;
  end if;
  if exists (select 1 from public.pm_teams where name = v_new) then
    raise exception '이미 있는 팀명입니다: %', v_new;
  end if;

  update public.pm_teams set name = v_new where name = v_old;

  update public.pm_key_results set team = v_new where team = v_old;
  get diagnostics n_kr = row_count;

  update public.pm_strategies set teams = array_replace(teams, v_old, v_new) where v_old = any(teams);
  get diagnostics n_str = row_count;

  update public.pm_works set teams = array_replace(teams, v_old, v_new) where v_old = any(teams);
  get diagnostics n_work = row_count;

  update public.pm_work_logs set team = v_new where team = v_old;
  get diagnostics n_log = row_count;

  update public.pm_outputs set team = v_new where team = v_old;
  get diagnostics n_out = row_count;

  update public.accounts set team = v_new where team = v_old;
  get diagnostics n_acc = row_count;

  return json_build_object('ok', true, 'changed', true, 'old', v_old, 'new', v_new,
    'key_results', n_kr, 'strategies', n_str, 'works', n_work, 'logs', n_log, 'outputs', n_out, 'accounts', n_acc);
end $$;

revoke all on function public.pm_rename_team(text, text) from public, anon;
grant execute on function public.pm_rename_team(text, text) to authenticated;
