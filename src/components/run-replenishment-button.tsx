"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { runReplenishmentReportNow } from "@/lib/actions/replenishment";

export function RunReplenishmentButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run() {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await runReplenishmentReportNow(projectId);
      if ("error" in result) {
        setError(result.error);
        router.refresh();
        return;
      }
      setMessage(result.message);
      router.refresh();
    });
  }

  return (
    <div>
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
      >
        {pending ? "Building report…" : "Run now"}
      </button>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Builds today&apos;s report so you can check it here. The email goes out
        on Monday and Wednesday at 7:00.
      </p>
      {message ? <p className="mt-3 text-sm">{message}</p> : null}
      {error ? (
        <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
