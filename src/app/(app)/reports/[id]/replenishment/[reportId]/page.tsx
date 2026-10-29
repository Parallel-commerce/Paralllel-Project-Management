import { ReplenishmentReportView } from "@/components/replenishment-report-view";
import { loadReplenishmentReport } from "@/lib/load-replenishment-report";

export const maxDuration = 300;

export default async function ReplenishmentReportDetailPage({
  params,
}: {
  params: Promise<{ id: string; reportId: string }>;
}) {
  const { id, reportId } = await params;
  const data = await loadReplenishmentReport(id, reportId);
  return (
    <ReplenishmentReportView
      projectId={data.project.id}
      projectName={data.project.name}
      report={data.report}
      lines={data.lines}
      history={data.history}
    />
  );
}
