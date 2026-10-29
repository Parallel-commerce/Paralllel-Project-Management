import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { runScheduledReplenishmentReports } from "@/lib/replenishment-reports";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 300;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization");
  return header === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createServiceClient();
    const result = await runScheduledReplenishmentReports(supabase);
    revalidatePath("/reports");
    for (const item of result.results) {
      revalidatePath(`/reports/${item.projectId}`);
      revalidatePath(`/reports/${item.projectId}/replenishment`);
      if (item.reportId) {
        revalidatePath(`/reports/${item.projectId}/replenishment/${item.reportId}`);
      }
    }
    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Could not generate the replenishment report.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
