"use client";

// The Inquiries page body: filters, the table, and the panel for adding or opening one.
import { ChevronRight, Plus, Search } from "lucide-react";
import { useState } from "react";
import { Chip, Chips } from "@/components/app/chips";
import { FollowUp, InquirySheet, InquiryStatusBadge } from "@/components/inquiries/inquiry-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import { isOpen } from "@/lib/inquiries";
import type { AgentOption, InquiryRow, LotOption } from "@/lib/queries/inquiries";
import type { AuditEvent } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { matchesLotCode } from "@/data/projects";

type Show = "DUE" | "OPEN" | "RESERVED" | "LOST" | "ALL";

export function InquiriesWorkspace({
  inquiries,
  events,
  lots,
  agents,
  today,
  initialShow,
  initialOpen,
}: {
  inquiries: InquiryRow[];
  events: AuditEvent[];
  lots: LotOption[];
  agents: AgentOption[];
  today: string;
  initialShow: Show;
  /** Open this inquiry's panel on arrival (from the calendar: /inquiries?open=…). */
  initialOpen?: string;
}) {
  const [show, setShow] = useState<Show>(initialShow);
  const [agent, setAgent] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(initialOpen ?? null);
  const [notice, setNotice] = useState<string | null>(null);

  const due = (r: InquiryRow) => isOpen(r.status) && r.followUpOn !== null && r.followUpOn <= today;
  const match: Record<Show, (r: InquiryRow) => boolean> = {
    DUE: due,
    OPEN: (r) => isOpen(r.status),
    RESERVED: (r) => r.status === "RESERVED",
    LOST: (r) => r.status === "LOST",
    ALL: () => true,
  };
  const forAgent = inquiries.filter((r) => !agent || r.agentId === agent);
  const counts = Object.fromEntries((Object.keys(match) as Show[]).map((k) => [k, forAgent.filter(match[k]).length])) as Record<
    Show,
    number
  >;

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const shown = (() => {
    const list = forAgent.filter(
      (r) =>
        match[show](r) &&
        (!q ||
          r.clientName.toLowerCase().includes(q) ||
          (digits.length >= 3 && (r.phone ?? "").replace(/\D/g, "").includes(digits)) ||
          matchesLotCode(r.lotCode ?? "", q)),
    );
    // Due ones first, earliest follow-up first; the rest stay newest-first.
    if (show === "DUE" || show === "OPEN") {
      list.sort((a, b) => (a.followUpOn ?? "9999").localeCompare(b.followUpOn ?? "9999"));
    }
    return list;
  })();

  const openRow = open && open !== "new" ? (inquiries.find((r) => r.id === open) ?? null) : null;

  return (
    <>
      {notice ? (
        <p role="status" className="mb-4 rounded-md border border-border/80 bg-card px-4 py-3 text-[0.875rem] text-ink">
          {notice}
        </p>
      ) : null}
      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <div className="flex flex-col gap-4 border-b border-border/80 p-6 xl:flex-row xl:items-center xl:justify-between">
          <Chips label="Show">
            <Chip active={show === "DUE"} onClick={() => setShow("DUE")} count={counts.DUE}>
              Due
            </Chip>
            <Chip active={show === "OPEN"} onClick={() => setShow("OPEN")} count={counts.OPEN}>
              Open
            </Chip>
            <Chip active={show === "RESERVED"} onClick={() => setShow("RESERVED")} count={counts.RESERVED}>
              Reserved
            </Chip>
            <Chip active={show === "LOST"} onClick={() => setShow("LOST")} count={counts.LOST}>
              Lost
            </Chip>
            <Chip active={show === "ALL"} onClick={() => setShow("ALL")} count={counts.ALL}>
              All
            </Chip>
          </Chips>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
              aria-label="Agent"
              className="h-9 rounded-lg border border-input bg-transparent px-2.5 text-[0.875rem] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="">All agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <div className="relative w-full sm:w-56">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Client, phone or lot"
                aria-label="Find an inquiry"
                className="h-9 pl-8"
              />
            </div>
            <Button className="h-9" onClick={() => setOpen("new")} disabled={agents.length === 0}>
              <Plus />
              Add inquiry
            </Button>
          </div>
        </div>

        {shown.length === 0 ? (
          <Empty show={show} searching={q !== ""} total={inquiries.length} hasAgents={agents.length > 0} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-[0.875rem] md:min-w-[52rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Client</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Lot</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Agent</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Status</th>
                  <th className="py-3 pr-6 pl-3 font-normal md:px-3">Follow up</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Last update</th>
                  <th className="hidden py-3 pr-6 pl-3 md:table-cell">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {shown.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setOpen(r.id)}
                    className={cn("group cursor-pointer transition-colors hover:bg-muted/50", open === r.id && "bg-muted/70")}
                  >
                    <td className="py-3 pr-3 pl-6">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(r.id);
                        }}
                        className="rounded-sm text-left font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {r.clientName}
                      </button>
                      <p className="mt-0.5 flex items-center gap-2 text-[0.75rem] text-grey">
                        <span className="tabular-nums">{r.phone ?? "No phone"}</span>
                        {r.sharedWith.length ? (
                          <span className="rounded-sm bg-cherry/10 px-1.5 py-px text-[0.6875rem] font-medium text-cherry">
                            Also with {r.sharedWith.join(", ")}
                          </span>
                        ) : null}
                      </p>
                      {/* On a phone the lot and agent sit under the name */}
                      <p className="mt-0.5 text-[0.75rem] text-grey md:hidden">
                        {r.lotCode ? `Lot ${r.lotCode} · ` : ""}
                        {r.agentName}
                      </p>
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap md:table-cell text-ink tabular-nums">{r.lotCode ?? <span className="text-silver">—</span>}</td>
                    <td className="hidden px-3 py-3 text-ink md:table-cell">{r.agentName}</td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      <InquiryStatusBadge status={r.status} />
                    </td>
                    <td className="py-3 pr-6 pl-3 md:px-3">
                      <FollowUp inquiry={r} today={today} />
                      <div className="mt-1 md:hidden">
                        <InquiryStatusBadge status={r.status} />
                      </div>
                    </td>
                    <td className="hidden max-w-[16rem] px-3 py-3 md:table-cell">
                      <p className="truncate text-ink">{r.notes ?? <span className="text-silver">—</span>}</p>
                      <p className="mt-0.5 text-[0.75rem] text-grey">{formatDateTime(new Date(r.updatedAt))}</p>
                    </td>
                    <td className="hidden py-3 pr-6 pl-3 text-right md:table-cell">
                      <ChevronRight className="ml-auto size-4 text-silver transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <InquirySheet
        mode={open === "new" ? "new" : open ? "edit" : "closed"}
        inquiry={openRow}
        events={openRow ? events.filter((e) => e.entityId === openRow.id) : []}
        lots={lots}
        agents={agents}
        today={today}
        onClose={() => setOpen(null)}
        onCreated={(id) => setOpen(id)}
        onDeleted={(message) => {
          setOpen(null);
          setNotice(message);
        }}
      />
    </>
  );
}

function Empty({ show, searching, total, hasAgents }: { show: Show; searching: boolean; total: number; hasAgents: boolean }) {
  const text = !hasAgents
    ? "Add an agent first (People → Agents). Every inquiry belongs to an agent."
    : total === 0
      ? "No inquiries yet. Agents add them from their phones, or you can add one here."
      : searching
        ? "No inquiries match that search."
        : show === "DUE"
          ? "No follow-ups due. Everyone's been contacted."
          : "Nothing here.";
  return <p className="px-6 py-14 text-center text-[0.875rem] text-grey">{text}</p>;
}
