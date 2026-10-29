"use client";

import { useState, useTransition } from "react";

import {
  addReplenishmentRecipient,
  removeReplenishmentRecipient,
  setReplenishmentReportEnabled,
} from "@/lib/actions/replenishment";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseEmailList(raw: string) {
  return raw
    .split(/[,;\n]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function ReplenishmentReportSettings({
  projectId,
  enabled,
  emails,
}: {
  projectId: string;
  enabled: boolean;
  emails: string[];
}) {
  const [on, setOn] = useState(enabled);
  const [savedEmails, setSavedEmails] = useState(emails);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function saveEnabled(next: boolean) {
    setOn(next);
    setError(null);
    startTransition(async () => {
      const result = await setReplenishmentReportEnabled(projectId, next);
      if ("error" in result) {
        setOn(on);
        setError(result.error);
      }
    });
  }

  function addEmails() {
    const next = parseEmailList(draft);
    if (next.length === 0) return;
    const invalid = next.find((email) => !EMAIL_RE.test(email) || email.length > 320);
    if (invalid) {
      setError(`“${invalid}” is not a valid email address.`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const saved: string[] = [];
      for (const email of next) {
        const result = await addReplenishmentRecipient(projectId, email);
        if ("error" in result) {
          if (saved.length) {
            setSavedEmails((current) => [...new Set([...current, ...saved])]);
          }
          setError(result.error);
          return;
        }
        saved.push(result.email);
      }
      setSavedEmails((current) => [...new Set([...current, ...saved])]);
      setDraft("");
    });
  }

  function removeEmail(email: string) {
    setError(null);
    startTransition(async () => {
      const result = await removeReplenishmentRecipient(projectId, email);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setSavedEmails((current) => current.filter((item) => item !== email));
    });
  }

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="font-medium">Replenishment report</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Monday and Wednesday at 7:00, email products under 30 days of cover,
        grouped by vendor. Nothing is ordered automatically.
      </p>
      <label className="mt-4 flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(event) => saveEnabled(event.target.checked)}
          className="mt-0.5 accent-[var(--accent)]"
        />
        <span>
          <span className="font-medium">Send the replenishment report</span>
          <span className="mt-0.5 block text-[var(--muted)]">
            Uses available and incoming stock, plus sales from the last 30 and
            90 days.
          </span>
        </span>
      </label>

      <h3 className="mt-6 text-sm font-medium">Replenishment recipients</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">
        These addresses receive the buying report only. They do not need a
        Parallel login, and they do not receive the performance reports.
      </p>
      {savedEmails.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {savedEmails.map((email) => (
            <li key={email} className="flex items-center justify-between gap-3 text-sm">
              <span>{email}</span>
              <button
                type="button"
                onClick={() => removeEmail(email)}
                disabled={pending}
                className="text-xs text-[var(--muted)] hover:text-[var(--danger)] disabled:opacity-60"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-[var(--muted)]">
          No addresses yet. The report is still saved, and the email waits
          until you add one.
        </p>
      )}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addEmails();
            }
          }}
          placeholder="name@example.com"
          aria-label="Replenishment recipient email"
          className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-white px-3 py-2 text-[var(--foreground)] outline-none ring-[var(--accent)] focus:ring-2"
        />
        <button
          type="button"
          onClick={addEmails}
          disabled={pending || !draft.trim()}
          className="rounded-md border border-[var(--border)] bg-white px-4 py-2 text-sm font-medium hover:bg-[var(--surface-2)] disabled:opacity-60"
        >
          {pending ? "Saving…" : "Add"}
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--muted)]">
        Separate multiple addresses with commas.
      </p>
      {error ? (
        <p className="mt-3 text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
