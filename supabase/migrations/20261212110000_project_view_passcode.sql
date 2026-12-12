-- Code-protected, read-only project overview for external stakeholders.
create table if not exists public.project_share_codes (
  project_id uuid primary key references public.projects(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[a-f0-9]{64}$'),
  is_enabled boolean not null default true,
  created_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.project_share_codes enable row level security;
revoke all on public.project_share_codes from anon, authenticated;

create or replace function public.create_project_share_code(p_project_id uuid, p_code_hash text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_code_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid code hash';
  end if;

  select company_id into v_company_id from public.projects where id = p_project_id;
  if v_company_id is null or not public.is_company_owner(v_company_id) then
    raise exception 'Only the company owner can manage project sharing';
  end if;

  insert into public.project_share_codes(project_id, code_hash, is_enabled, created_by, updated_at)
  values (p_project_id, p_code_hash, true, auth.uid(), now())
  on conflict (project_id) do update
    set code_hash = excluded.code_hash,
        is_enabled = true,
        created_by = auth.uid(),
        updated_at = now();
end;
$$;

create or replace function public.revoke_project_share_code(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select company_id into v_company_id from public.projects where id = p_project_id;
  if v_company_id is null or not public.is_company_owner(v_company_id) then
    raise exception 'Only the company owner can manage project sharing';
  end if;

  update public.project_share_codes
  set is_enabled = false, updated_at = now()
  where project_id = p_project_id;
end;
$$;

create or replace function public.get_project_share_status(p_project_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select company_id into v_company_id from public.projects where id = p_project_id;
  if v_company_id is null or not public.is_company_owner(v_company_id) then
    raise exception 'Only the company owner can manage project sharing';
  end if;

  return coalesce((select is_enabled from public.project_share_codes where project_id = p_project_id), false);
end;
$$;

create or replace function public.get_public_project_view(p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
stable
as $$
declare
  v_project public.projects%rowtype;
  v_project_id uuid;
  v_activities jsonb;
  v_budget jsonb;
  v_monthly_actuals jsonb;
  v_progress jsonb;
begin
  if p_code_hash is null or p_code_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select p.id into v_project_id
  from public.project_share_codes s
  join public.projects p on p.id = s.project_id
  where s.code_hash = p_code_hash
    and s.is_enabled
  limit 1;

  if v_project_id is null then
    return null;
  end if;

  select * into v_project from public.projects where id = v_project_id;

  with activity_data as (
    select
      a.id,
      a.parent_id,
      a.name,
      a."order",
      a.duration_days,
      a.done,
      a.start_date,
      a.actual_start_date,
      a.actual_end_date,
      case
        when a.linked_contract_id is not null then coalesce(
          (select c.total_value from public.contracts c where c.id = a.linked_contract_id and c.status = 'approved'),
          case when a.budget_type = 'boq' then coalesce(a.boq_qty, 0) * coalesce(a.boq_unit_price, 0)
               when a.budget_type = 'lumpsum' then coalesce(a.planned_amount, 0)
               else 0 end
        )
        when a.budget_type = 'boq' then coalesce(a.boq_qty, 0) * coalesce(a.boq_unit_price, 0)
        when a.budget_type = 'lumpsum' then coalesce(a.planned_amount, 0)
        else 0
      end as planned_amount,
      case when a.budget_type = 'estimated' then coalesce(a.planned_amount, 0) else 0 end as estimated_amount,
      coalesce((
        select sum(e.amount)
        from public.budget_actual_entries e
        where e.activity_id = a.id and e.status = 'approved'
      ), 0) as actual_amount
    from public.activities a
    where a.project_id = v_project_id
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', id,
      'parentId', parent_id,
      'name', name,
      'durationDays', duration_days,
      'done', done,
      'startDate', start_date,
      'actualStartDate', actual_start_date,
      'actualEndDate', actual_end_date,
      'plannedAmount', planned_amount,
      'estimatedAmount', estimated_amount,
      'actualAmount', actual_amount
    ) order by "order"), '[]'::jsonb),
    jsonb_build_object(
      'planned', coalesce(sum(planned_amount), 0),
      'estimated', coalesce(sum(estimated_amount), 0),
      'actual', coalesce(sum(actual_amount), 0)
    ),
    jsonb_build_object(
      'completed', count(*) filter (where done),
      'total', count(*)
    )
  into v_activities, v_budget, v_progress
  from activity_data;

  select coalesce(jsonb_agg(jsonb_build_object('month', month, 'amount', amount) order by month), '[]'::jsonb)
  into v_monthly_actuals
  from (
    select to_char(date_trunc('month', e.date), 'YYYY-MM') as month, sum(e.amount) as amount
    from public.budget_actual_entries e
    join public.activities a on a.id = e.activity_id
    where a.project_id = v_project_id and e.status = 'approved'
    group by date_trunc('month', e.date)
  ) m;

  return jsonb_build_object(
    'project', jsonb_build_object(
      'name', v_project.name,
      'managerName', v_project.manager_name,
      'location', v_project.location,
      'area', v_project.area,
      'unitsCount', v_project.units_count,
      'projectType', v_project.project_type,
      'status', v_project.status,
      'themeColor', v_project.theme_color,
      'themeIcon', v_project.theme_icon
    ),
    'budget', v_budget,
    'progress', v_progress,
    'activities', v_activities,
    'monthlyActuals', v_monthly_actuals,
    'generatedAt', now()
  );
end;
$$;

revoke all on function public.create_project_share_code(uuid, text) from public, anon;
revoke all on function public.revoke_project_share_code(uuid) from public, anon;
revoke all on function public.get_project_share_status(uuid) from public, anon;
revoke all on function public.get_public_project_view(text) from public;

grant execute on function public.create_project_share_code(uuid, text) to authenticated;
grant execute on function public.revoke_project_share_code(uuid) to authenticated;
grant execute on function public.get_project_share_status(uuid) to authenticated;
grant execute on function public.get_public_project_view(text) to anon, authenticated;

notify pgrst, 'reload schema';
