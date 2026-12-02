-- Make generated-app metadata idempotent for concurrent saves/config initialization.
-- Do not discard or merge existing rows automatically: duplicated legacy rows
-- need an owner-aware data migration before this constraint can be applied.
do $$
begin
  if exists (
    select 1
    from public.generated_apps
    where appigen_project_id is not null
    group by owner_id, appigen_project_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate generated_apps owner/project rows exist; review and reconcile them before applying the uniqueness migration.';
  end if;
end;
$$;

create unique index if not exists generated_apps_owner_project_unique
  on public.generated_apps (owner_id, appigen_project_id);
