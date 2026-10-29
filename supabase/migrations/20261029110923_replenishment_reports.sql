-- Replenishment reports for Star Action Figures. Ordering stays manual.
-- The scheduled job has no user, so report rows are written with the service role.

alter table public.projects
  add column if not exists auto_replenishment_report boolean not null default false;

comment on column public.projects.auto_replenishment_report is
  'When true, email a replenishment report on Monday and Wednesday at 07:00 Africa/Johannesburg.';

update public.projects
set auto_replenishment_report = true
where name = 'Star Action Figures';

create table public.project_replenishment_recipients (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  email text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint project_replenishment_recipients_project_id_fkey
    foreign key (project_id) references public.projects (id) on delete cascade,
  constraint project_replenishment_recipients_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete restrict,
  constraint project_replenishment_recipients_project_email_key unique (project_id, email),
  constraint project_replenishment_recipients_email_format check (
    char_length(email) between 3 and 320
    and email = lower(email)
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  )
);

comment on table public.project_replenishment_recipients is
  'Emails that receive the replenishment report. Admins only. No Parallel account required.';

create index project_replenishment_recipients_created_by_idx
  on public.project_replenishment_recipients (created_by);

alter table public.project_replenishment_recipients enable row level security;

create policy "Admins can view replenishment recipients"
  on public.project_replenishment_recipients for select
  to authenticated
  using (
    (select public.is_platform_admin())
    or public.is_project_admin(project_id)
  );

create policy "Admins can add replenishment recipients"
  on public.project_replenishment_recipients for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (select public.is_platform_admin())
      or public.is_project_admin(project_id)
    )
  );

create policy "Admins can remove replenishment recipients"
  on public.project_replenishment_recipients for delete
  to authenticated
  using (
    (select public.is_platform_admin())
    or public.is_project_admin(project_id)
  );

revoke all on public.project_replenishment_recipients from anon, public;
grant select, insert, delete on public.project_replenishment_recipients to authenticated;

create table public.replenishment_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  report_date date not null,
  status text not null default 'running',
  error text,
  line_count integer not null default 0,
  vendor_count integer not null default 0,
  emailed_at timestamptz,
  recipient_emails text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint replenishment_reports_project_id_fkey
    foreign key (project_id) references public.projects (id) on delete cascade,
  constraint replenishment_reports_project_date_key unique (project_id, report_date),
  constraint replenishment_reports_status_check
    check (status in ('running', 'generated', 'emailed', 'failed')),
  constraint replenishment_reports_line_count_check check (line_count >= 0),
  constraint replenishment_reports_vendor_count_check check (vendor_count >= 0)
);

comment on table public.replenishment_reports is
  'One replenishment snapshot per project per Johannesburg date.';

create index replenishment_reports_project_date_idx
  on public.replenishment_reports (project_id, report_date desc);

drop trigger if exists replenishment_reports_set_updated_at
  on public.replenishment_reports;

create trigger replenishment_reports_set_updated_at
  before update on public.replenishment_reports
  for each row execute function public.set_updated_at();

alter table public.replenishment_reports enable row level security;

create policy "Admins can view replenishment reports"
  on public.replenishment_reports for select
  to authenticated
  using (
    (select public.is_platform_admin())
    or public.is_project_admin(project_id)
  );

revoke all on public.replenishment_reports from anon, public;
grant select on public.replenishment_reports to authenticated;

create table public.replenishment_report_lines (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null,
  vendor text not null,
  product_name text not null,
  sku text not null default '',
  available integer not null,
  incoming integer not null,
  sold_30 integer not null,
  sold_90 integer not null,
  days_remaining double precision not null,
  suggested_qty integer not null,
  sort_order integer not null,
  constraint replenishment_report_lines_report_id_fkey
    foreign key (report_id) references public.replenishment_reports (id) on delete cascade,
  constraint replenishment_report_lines_incoming_check check (incoming >= 0),
  constraint replenishment_report_lines_sold_30_check check (sold_30 >= 0),
  constraint replenishment_report_lines_sold_90_check check (sold_90 >= 0),
  constraint replenishment_report_lines_days_check
    check (days_remaining >= 0 and days_remaining < 30),
  constraint replenishment_report_lines_suggested_check check (suggested_qty >= 1)
);

comment on table public.replenishment_report_lines is
  'Products under 30 days of cover, in vendor then urgency order.';

create index replenishment_report_lines_report_sort_idx
  on public.replenishment_report_lines (report_id, sort_order);

alter table public.replenishment_report_lines enable row level security;

create policy "Admins can view replenishment report lines"
  on public.replenishment_report_lines for select
  to authenticated
  using (
    exists (
      select 1
      from public.replenishment_reports r
      where r.id = replenishment_report_lines.report_id
        and (
          (select public.is_platform_admin())
          or public.is_project_admin(r.project_id)
        )
    )
  );

revoke all on public.replenishment_report_lines from anon, public;
grant select on public.replenishment_report_lines to authenticated;

grant select, insert, update, delete on public.project_replenishment_recipients to service_role;
grant select, insert, update, delete on public.replenishment_reports to service_role;
grant select, insert, update, delete on public.replenishment_report_lines to service_role;
