-- A prospect is either a fixed project price or a monthly support package.
-- The board counts a package as twelve months.

alter table public.companies
  add column if not exists value_mode text,
  add column if not exists support_package text;

update public.companies
set value_mode = 'fixed'
where project_value is not null
  and value_mode is null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'companies_value_mode_check'
      and conrelid = 'public.companies'::regclass
  ) then
    alter table public.companies
      add constraint companies_value_mode_check
      check (value_mode is null or value_mode in ('fixed', 'package'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'companies_support_package_check'
      and conrelid = 'public.companies'::regclass
  ) then
    alter table public.companies
      add constraint companies_support_package_check
      check (
        support_package is null
        or support_package in (
          'maintain',
          'optimise',
          'accelerate',
          'growth',
          'growth_plus'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'companies_prospect_value_shape_check'
      and conrelid = 'public.companies'::regclass
  ) then
    alter table public.companies
      add constraint companies_prospect_value_shape_check
      check (
        (
          value_mode is null
          and support_package is null
        )
        or (
          value_mode = 'fixed'
          and support_package is null
        )
        or (
          value_mode = 'package'
          and support_package is not null
          and project_value is null
        )
      );
  end if;
end $$;

comment on column public.companies.value_mode is
  'fixed = one-off project_value. package = monthly support package, shown as a year on the board.';
comment on column public.companies.support_package is
  'Monthly support package. Null unless value_mode is package.';
