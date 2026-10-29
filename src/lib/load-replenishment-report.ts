import { notFound, redirect } from "next/navigation";

import { REPLENISHMENT_PROJECT_ID } from "@/lib/replenishment-project";
import { createClient } from "@/lib/supabase/server";
import type { ReplenishmentReport, ReplenishmentReportLine } from "@/types/database";

export async function loadReplenishmentReport(projectId: string, reportId?: string) {
  if (projectId !== REPLENISHMENT_PROJECT_ID) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: project } = await supabase
    .from("projects")
    .select("id, name")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) notFound();

  const [{ data: membership }, { data: profile }] = await Promise.all([
    supabase
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase.from("profiles").select("is_platform_admin").eq("id", user.id).maybeSingle(),
  ]);

  if (membership?.role !== "admin" && !profile?.is_platform_admin) notFound();

  const { data: history } = await supabase
    .from("replenishment_reports")
    .select("id, report_date, status, line_count, emailed_at, error")
    .eq("project_id", projectId)
    .order("report_date", { ascending: false })
    .limit(12);

  let report: ReplenishmentReport | null = null;
  let lines: ReplenishmentReportLine[] = [];
  const selectedId = reportId ?? history?.[0]?.id ?? null;
  if (selectedId) {
    const { data } = await supabase
      .from("replenishment_reports")
      .select("*")
      .eq("id", selectedId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (reportId && !data) notFound();
    report = data;
    if (data) {
      const { data: lineRows } = await supabase
        .from("replenishment_report_lines")
        .select("*")
        .eq("report_id", data.id)
        .order("sort_order", { ascending: true });
      lines = lineRows ?? [];
    }
  }

  return {
    project,
    report,
    lines,
    history: history ?? [],
  };
}
