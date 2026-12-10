-- Expected project value in GBP. Pipeline totals on the prospect board sum this column.

alter table public.companies
  add column if not exists project_value numeric(12, 2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'companies_project_value_nonnegative'
      and conrelid = 'public.companies'::regclass
  ) then
    alter table public.companies
      add constraint companies_project_value_nonnegative
      check (project_value is null or project_value >= 0);
  end if;
end $$;

comment on column public.companies.project_value is
  'Expected project value in GBP. Null when unset.';
