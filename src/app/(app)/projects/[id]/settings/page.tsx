import { notFound } from "next/navigation";

import { AdminOnly } from "@/components/admin-only";
import { AutomaticReportSettings } from "@/components/automatic-report-settings";
import { ProjectDeleteSettings, ProjectSettings } from "@/components/project-settings";
import { ReplenishmentReportSettings } from "@/components/replenishment-report-settings";
import { ReportRecipientSettings } from "@/components/report-recipient-settings";
import { StoreSetupForm } from "@/components/store-setup-form";
import { requireSessionUser } from "@/lib/auth";
import { projectLogoPublicUrl } from "@/lib/project-logo";
import { projectEngagementFromRow } from "@/lib/project-type";
import { normalizeScheduledWeekdays } from "@/lib/scheduled-weekdays";
import { CANONICAL_APP_URL } from "@/lib/app-url";
import { REPLENISHMENT_PROJECT_ID } from "@/lib/replenishment-project";
import { toPublicConnection } from "@/lib/shopify/connection";
import { SHOPIFY_CALLBACK_PATH } from "@/lib/shopify/oauth";
import type {
  ProjectRole,
  ProjectShopifyConnection,
  ProjectThemeGit,
} from "@/types/database";

export default async function ProjectSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; connected?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { supabase, user } = await requireSessionUser();

  const [{ data: project }, { data: membership }, { data: profile }] =
    await Promise.all([
      supabase
        .from("projects")
        .select(
          "id, name, description, logo_path, scheduled_weekdays, auto_weekly_report, auto_monthly_report, auto_replenishment_report, project_engagement(project_type, schedule_anchor_date)",
        )
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("project_members")
        .select("role")
        .eq("project_id", id)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("is_platform_admin")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

  if (!project) {
    notFound();
  }

  const role = (membership?.role ?? "client") as ProjectRole;
  const isAdmin = role === "admin" || !!profile?.is_platform_admin;
  if (!isAdmin) {
    notFound();
  }

  const [
    { data: connectionRow },
    { data: themeGitRow },
    { data: recipientRows },
    { data: replenishmentRecipientRows },
  ] = await Promise.all([
    supabase
      .from("project_shopify_connections")
      .select("*")
      .eq("project_id", id)
      .maybeSingle(),
    supabase
      .from("project_theme_git")
      .select("*")
      .eq("project_id", id)
      .maybeSingle(),
    supabase
      .from("project_report_recipients")
      .select("email")
      .eq("project_id", id)
      .order("created_at", { ascending: true }),
    id === REPLENISHMENT_PROJECT_ID
      ? supabase
          .from("project_replenishment_recipients")
          .select("email")
          .eq("project_id", id)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as { email: string }[] }),
  ]);

  const engagement = projectEngagementFromRow(project.project_engagement);
  const connection = connectionRow
    ? toPublicConnection(connectionRow as ProjectShopifyConnection)
    : null;
  const themeGit = (themeGitRow as ProjectThemeGit | null) ?? null;

  return (
    <div>
      <h1 className="font-display text-2xl tracking-tight sm:text-3xl">Settings</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Project details, report recipients, Shopify connection, and the live
        theme git repo. Clients never see this page.
      </p>

      {query.connected === "1" ? (
        <p className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
          Shopify store connected.
        </p>
      ) : null}
      {query.error ? (
        <p className="mt-4 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--danger)]">
          {query.error}
        </p>
      ) : null}

      <AdminOnly className="mt-8">
        <div className="space-y-8 p-5">
          <ProjectSettings
            projectId={id}
            name={project.name}
            description={project.description}
            logoUrl={projectLogoPublicUrl(project.logo_path)}
            scheduledWeekdays={normalizeScheduledWeekdays(
              project.scheduled_weekdays,
            )}
            projectType={engagement.projectType}
            scheduleAnchorDate={engagement.scheduleAnchorDate}
          />
          <AutomaticReportSettings
            projectId={id}
            weekly={project.auto_weekly_report}
            monthly={project.auto_monthly_report}
          />
          <ReportRecipientSettings
            projectId={id}
            emails={(recipientRows ?? []).map((row) => row.email)}
          />
          {id === REPLENISHMENT_PROJECT_ID ? (
            <ReplenishmentReportSettings
              projectId={id}
              enabled={project.auto_replenishment_report}
              emails={(replenishmentRecipientRows ?? []).map((row) => row.email)}
            />
          ) : null}
          <StoreSetupForm
            projectId={id}
            connection={connection}
            themeGit={themeGit}
            shopifyAppUrl={CANONICAL_APP_URL}
            shopifyRedirectUrl={`${CANONICAL_APP_URL}${SHOPIFY_CALLBACK_PATH}`}
            replenishmentEnabled={project.auto_replenishment_report}
          />
          <ProjectDeleteSettings projectId={id} name={project.name} />
        </div>
      </AdminOnly>
    </div>
  );
}
