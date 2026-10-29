"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { replenishmentReportPath } from "@/lib/report-paths";
import { REPLENISHMENT_PROJECT_ID } from "@/lib/replenishment-project";
import { runProjectReplenishment } from "@/lib/replenishment-reports";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function requireReplenishmentAdmin(projectId: string): Promise<
  | { error: string }
  | {
      ok: true;
      supabase: Awaited<ReturnType<typeof createClient>>;
      user: { id: string };
    }
> {
  if (projectId !== REPLENISHMENT_PROJECT_ID) {
    return { error: "Replenishment reports are only available for Star Action Figures." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: membership }, { data: profile }] = await Promise.all([
    supabase
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("is_platform_admin")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  if (membership?.role !== "admin" && !profile?.is_platform_admin) {
    return { error: "Only project admins can manage the replenishment report." };
  }

  return { ok: true as const, supabase, user };
}

function normalizeEmail(raw: string): { email: string } | { error: string } {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 320 || !EMAIL_RE.test(email)) {
    return { error: `“${email || raw.trim()}” is not a valid email address.` };
  }
  return { email };
}

function revalidateReplenishment(projectId: string, reportId?: string) {
  revalidatePath(`/projects/${projectId}/settings`);
  revalidatePath("/reports");
  revalidatePath(`/reports/${projectId}`);
  revalidatePath(replenishmentReportPath(projectId));
  if (reportId) revalidatePath(replenishmentReportPath(projectId, reportId));
}

export async function setReplenishmentReportEnabled(
  projectId: string,
  enabled: boolean,
): Promise<{ error: string } | { success: true }> {
  const admin = await requireReplenishmentAdmin(projectId);
  if (!("ok" in admin)) return { error: admin.error };

  const { error } = await admin.supabase
    .from("projects")
    .update({ auto_replenishment_report: enabled })
    .eq("id", projectId);
  if (error) return { error: error.message };

  revalidateReplenishment(projectId);
  return { success: true };
}

export async function addReplenishmentRecipient(
  projectId: string,
  rawEmail: string,
): Promise<{ error: string } | { success: true; email: string }> {
  const admin = await requireReplenishmentAdmin(projectId);
  if (!("ok" in admin)) return { error: admin.error };

  const parsed = normalizeEmail(rawEmail);
  if ("error" in parsed) return parsed;

  const { error } = await admin.supabase.from("project_replenishment_recipients").insert({
    project_id: projectId,
    email: parsed.email,
    created_by: admin.user.id,
  });
  if (error && error.code !== "23505") return { error: error.message };

  revalidateReplenishment(projectId);
  return { success: true, email: parsed.email };
}

export async function removeReplenishmentRecipient(
  projectId: string,
  rawEmail: string,
): Promise<{ error: string } | { success: true }> {
  const admin = await requireReplenishmentAdmin(projectId);
  if (!("ok" in admin)) return { error: admin.error };

  const parsed = normalizeEmail(rawEmail);
  if ("error" in parsed) return parsed;

  const { error } = await admin.supabase
    .from("project_replenishment_recipients")
    .delete()
    .eq("project_id", projectId)
    .eq("email", parsed.email);
  if (error) return { error: error.message };

  revalidateReplenishment(projectId);
  return { success: true };
}

export async function runReplenishmentReportNow(
  projectId: string,
): Promise<{ error: string } | { success: true; message: string }> {
  const admin = await requireReplenishmentAdmin(projectId);
  if (!("ok" in admin)) return { error: admin.error };

  const { data: project, error } = await admin.supabase
    .from("projects")
    .select("name")
    .eq("id", projectId)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!project) return { error: "Project not found." };

  const result = await runProjectReplenishment(createServiceClient(), {
    projectId,
    projectName: project.name,
    send: false,
  });
  revalidateReplenishment(projectId, result.reportId);

  if (result.status === "failed") {
    return { error: result.error ?? "Could not build the replenishment report." };
  }
  if (result.status === "skipped") {
    if (result.error?.includes("already running")) {
      return { error: result.error };
    }
    return {
      success: true,
      message: result.error ?? "Today's replenishment report is already saved.",
    };
  }

  const count = result.lineCount ?? 0;
  return {
    success: true,
    message:
      count === 0
        ? "Nothing is under 30 days of cover. Today's report is saved. Monday and Wednesday's email sends it once recipients are saved."
        : `Saved ${count} product${count === 1 ? "" : "s"} to reorder. Monday and Wednesday's email sends this report.`,
  };
}
