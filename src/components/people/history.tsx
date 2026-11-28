// A record's history: what changed, who changed it, when. Newest first.
import { formatDateTime } from "@/lib/format";
import type { AuditEvent } from "@/lib/queries/people";

export function History({ events, describe }: { events: AuditEvent[]; describe: (e: AuditEvent) => string }) {
  return (
    <section className="px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">History</h3>
      {events.length === 0 ? (
        <p className="mt-3 text-[0.8125rem] text-grey">No changes yet.</p>
      ) : (
        <ol className="mt-4 space-y-4 border-l border-border pl-4">
          {events.map((e) => (
            <li key={e.id} className="relative text-[0.8125rem]">
              <span aria-hidden className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full border border-silver bg-card" />
              <p className="text-ink">{describe(e)}</p>
              <p className="mt-0.5 text-grey">
                {e.actor ?? "Someone"} · {formatDateTime(new Date(e.at))}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
