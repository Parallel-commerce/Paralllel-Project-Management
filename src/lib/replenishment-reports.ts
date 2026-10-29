import type { SupabaseClient } from "@supabase/supabase-js";

import { buildReplenishmentEmail } from "@/lib/email-replenishment";
import { formatDate } from "@/lib/format-date";
import { sendHtmlEmailBatch } from "@/lib/notify";
import { REPLENISHMENT_PROJECT_ID } from "@/lib/replenishment-project";
import { resolveStoreAccess } from "@/lib/shopify/connection";
import { fetchReplenishmentLines } from "@/lib/shopify/replenishment";
import type {
  Database,
  ProjectShopifyConnection,
  ReplenishmentReportStatus,
} from "@/types/database";

const STALE_RUNNING_MS = 15 * 60 * 1000;
const LINE_BATCH = 200;

type Db = SupabaseClient<Database>;

export type ReplenishmentRunResult = {
  projectId: string;
  projectName: string;
  status: "generated" | "emailed" | "skipped" | "failed";
  reportId?: string;
  lineCount?: number;
  error?: string;
};

export function johannesburgDateKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function clip(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "Could not build the replenishment report.";
  return message.slice(0, 500);
}

async function claimReport(supabase: Db, projectId: string, reportDate: string) {
  const { data: existing, error } = await supabase
    .from("replenishment_reports")
    .select("id, status, emailed_at, updated_at")
    .eq("project_id", projectId)
    .eq("report_date", reportDate)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (existing?.emailed_at || existing?.status === "emailed") {
    return { kind: "skip" as const, reportId: existing.id, reason: "emailed" as const };
  }
  if (existing?.status === "running") {
    const age = Date.now() - new Date(existing.updated_at).getTime();
    if (age < STALE_RUNNING_MS) {
      return { kind: "skip" as const, reportId: existing.id, reason: "running" as const };
    }
  }

  if (!existing) {
    const { data, error: insertError } = await supabase
      .from("replenishment_reports")
      .insert({
        project_id: projectId,
        report_date: reportDate,
        status: "running" satisfies ReplenishmentReportStatus,
      })
      .select("id")
      .single();
    if (insertError?.code === "23505") {
      return { kind: "skip" as const, reason: "running" as const };
    }
    if (insertError || !data) {
      throw new Error(insertError?.message ?? "Could not start the replenishment report.");
    }
    return { kind: "run" as const, id: data.id };
  }

  const { error: updateError } = await supabase
    .from("replenishment_reports")
    .update({
      status: "running" satisfies ReplenishmentReportStatus,
      error: null,
    })
    .eq("id", existing.id);

  if (updateError) throw new Error(updateError.message);
  return { kind: "run" as const, id: existing.id };
}

async function markFailed(supabase: Db, reportId: string, message: string) {
  await supabase
    .from("replenishment_reports")
    .update({
      status: "failed" satisfies ReplenishmentReportStatus,
      error: message.slice(0, 500),
    })
    .eq("id", reportId);
}

async function replaceLines(
  supabase: Db,
  reportId: string,
  lines: Awaited<ReturnType<typeof fetchReplenishmentLines>>,
) {
  const { error: deleteError } = await supabase
    .from("replenishment_report_lines")
    .delete()
    .eq("report_id", reportId);
  if (deleteError) throw new Error(deleteError.message);

  for (let start = 0; start < lines.length; start += LINE_BATCH) {
    const batch = lines.slice(start, start + LINE_BATCH).map((line, index) => ({
      report_id: reportId,
      sort_order: start + index,
      ...line,
    }));
    const { error } = await supabase.from("replenishment_report_lines").insert(batch);
    if (error) throw new Error(error.message);
  }

  const vendors = new Set(lines.map((line) => line.vendor));
  const { error: updateError } = await supabase
    .from("replenishment_reports")
    .update({
      status: "generated" satisfies ReplenishmentReportStatus,
      error: null,
      line_count: lines.length,
      vendor_count: vendors.size,
      recipient_emails: [],
    })
    .eq("id", reportId);
  if (updateError) throw new Error(updateError.message);
  return vendors.size;
}

async function emailReport(
  supabase: Db,
  input: {
    reportId: string;
    projectId: string;
    projectName: string;
    reportDate: string;
    lines: Awaited<ReturnType<typeof fetchReplenishmentLines>>;
  },
): Promise<ReplenishmentRunResult> {
  const { data: recipients, error } = await supabase
    .from("project_replenishment_recipients")
    .select("email")
    .eq("project_id", input.projectId);
  if (error) throw new Error(error.message);

  const emails = [...new Set((recipients ?? []).map((row) => row.email))];
  if (emails.length === 0) {
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      status: "generated",
      reportId: input.reportId,
      lineCount: input.lines.length,
      error: "No replenishment recipients saved, so nothing was emailed.",
    };
  }

  const built = buildReplenishmentEmail({
    projectId: input.projectId,
    projectName: input.projectName,
    reportId: input.reportId,
    reportDateLabel: formatDate(input.reportDate),
    lines: input.lines,
  });
  const result = await sendHtmlEmailBatch(emails, built.subject, built.text, built.html);
  if ("skipped" in result) {
    const message = "Email is not configured, so the report was saved but not sent.";
    await markFailed(supabase, input.reportId, message);
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      status: "failed",
      reportId: input.reportId,
      lineCount: input.lines.length,
      error: message,
    };
  }

  if (result.sent.length === 0) {
    const message = result.failures.join("; ") || "Could not send the replenishment report.";
    await markFailed(supabase, input.reportId, message);
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      status: "failed",
      reportId: input.reportId,
      lineCount: input.lines.length,
      error: message.slice(0, 500),
    };
  }

  const failureNote = result.failures.length ? result.failures.join("; ").slice(0, 500) : null;
  const { error: updateError } = await supabase
    .from("replenishment_reports")
    .update({
      status: "emailed" satisfies ReplenishmentReportStatus,
      emailed_at: new Date().toISOString(),
      recipient_emails: result.sent,
      error: failureNote,
    })
    .eq("id", input.reportId);
  if (updateError) throw new Error(updateError.message);

  return {
    projectId: input.projectId,
    projectName: input.projectName,
    status: "emailed",
    reportId: input.reportId,
    lineCount: input.lines.length,
    error: failureNote ?? undefined,
  };
}

export async function runProjectReplenishment(
  supabase: Db,
  input: { projectId: string; projectName: string; send: boolean; now?: Date },
): Promise<ReplenishmentRunResult> {
  if (input.projectId !== REPLENISHMENT_PROJECT_ID) {
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      status: "failed",
      error: "Replenishment reports are only available for Star Action Figures.",
    };
  }

  const now = input.now ?? new Date();
  const reportDate = johannesburgDateKey(now);
  const claimed = await claimReport(supabase, input.projectId, reportDate);
  if (claimed.kind === "skip") {
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      status: "skipped",
      reportId: claimed.reportId,
      error:
        claimed.reason === "emailed"
          ? "Today's replenishment report was already emailed."
          : "A replenishment report is already running.",
    };
  }

  try {
    const { data: connection, error: connectionError } = await supabase
      .from("project_shopify_connections")
      .select("*")
      .eq("project_id", input.projectId)
      .maybeSingle();
    if (connectionError) throw new Error(connectionError.message);
    const access = resolveStoreAccess(connection as ProjectShopifyConnection | null);
    if ("error" in access) throw new Error(access.error);

    const lines = await fetchReplenishmentLines(access.shop, access.accessToken, now);
    await replaceLines(supabase, claimed.id, lines);
    if (!input.send) {
      return {
        projectId: input.projectId,
        projectName: input.projectName,
        status: "generated",
        reportId: claimed.id,
        lineCount: lines.length,
      };
    }
    return emailReport(supabase, {
      reportId: claimed.id,
      projectId: input.projectId,
      projectName: input.projectName,
      reportDate,
      lines,
    });
  } catch (error) {
    const message = clip(error);
    await markFailed(supabase, claimed.id, message);
    return {
      projectId: input.projectId,
      projectName: input.projectName,
      status: "failed",
      reportId: claimed.id,
      error: message,
    };
  }
}

export async function runScheduledReplenishmentReports(supabase: Db, now = new Date()) {
  const { data: project, error } = await supabase
    .from("projects")
    .select("id, name, auto_replenishment_report")
    .eq("id", REPLENISHMENT_PROJECT_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);

  if (!project?.auto_replenishment_report) {
    return {
      results: [
        {
          projectId: REPLENISHMENT_PROJECT_ID,
          projectName: project?.name ?? "Star Action Figures",
          status: "skipped" as const,
          error: "Replenishment reports are turned off.",
        },
      ],
    };
  }

  const result = await runProjectReplenishment(supabase, {
    projectId: project.id,
    projectName: project.name,
    send: true,
    now,
  });
  return { results: [result] };
}
