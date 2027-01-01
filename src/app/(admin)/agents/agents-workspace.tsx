"use client";

// The Agents page body: filters, the table, and the panel for adding or opening an agent.
import { ChevronRight, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Chip, Chips } from "@/components/app/chips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import type { AgentRow, AuditEvent } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { AgentSheet, LoginBadge } from "./agent-sheet";

type Show = "ACTIVE" | "DEACTIVATED";

export function AgentsWorkspace({
  agents,
  events,
  projects,
}: {
  agents: AgentRow[];
  events: AuditEvent[];
  projects: { id: string; name: string }[];
}) {
  const [show, setShow] = useState<Show>("ACTIVE");
  const [query, setQuery] = useState("");
  // "new" = the add form; an id = that agent; null = closed.
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const counts = { ACTIVE: agents.filter((a) => a.active).length, DEACTIVATED: agents.filter((a) => !a.active).length };
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      agents.filter(
        (a) =>
          (show === "ACTIVE" ? a.active : !a.active) &&
          (!q ||
            a.fullName.toLowerCase().includes(q) ||
            (a.email ?? "").includes(q) ||
            (a.phone ?? "").replace(/\s/g, "").includes(q.replace(/\s/g, ""))),
      ),
    [agents, show, q],
  );

  const openAgent = open && open !== "new" ? (agents.find((a) => a.id === open) ?? null) : null;
  const places = {
    leads: agents.filter((a) => a.role === "LEAD" && a.active).map((a) => ({ id: a.id, name: a.fullName })),
    projects,
  };
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const worksIn = (a: AgentRow) =>
    a.projectIds.length === projects.length ? "All subdivisions" : a.projectIds.map((id) => projectName.get(id) ?? "").join(", ");

  return (
    <>
      {notice ? (
        <p role="status" className="mb-4 rounded-md border border-border/80 bg-card px-4 py-3 text-[0.875rem] text-ink">
          {notice}
        </p>
      ) : null}
      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <div className="flex flex-col gap-4 border-b border-border/80 p-6 sm:flex-row sm:items-center sm:justify-between">
          <Chips label="Show">
            <Chip active={show === "ACTIVE"} onClick={() => setShow("ACTIVE")} count={counts.ACTIVE}>
              Active
            </Chip>
            <Chip active={show === "DEACTIVATED"} onClick={() => setShow("DEACTIVATED")} count={counts.DEACTIVATED}>
              Deactivated
            </Chip>
          </Chips>
          <div className="flex gap-2">
            <div className="relative w-full sm:w-56">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, email or phone"
                aria-label="Find an agent"
                className="h-9 pl-8"
              />
            </div>
            <Button className="h-9" onClick={() => setOpen("new")}>
              <Plus />
              Add agent
            </Button>
          </div>
        </div>

        {shown.length === 0 ? (
          <Empty show={show} searching={q !== ""} total={agents.length} onAdd={() => setOpen("new")} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-[0.875rem] md:min-w-[46rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Agent</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Team</th>
                  <th className="hidden px-3 py-3 font-normal lg:table-cell">Works in</th>
                  <th className="hidden px-3 py-3 font-normal xl:table-cell">Phone</th>
                  <th className="hidden px-3 py-3 text-right font-normal md:table-cell">Commission</th>
                  <th className="hidden px-3 py-3 text-right font-normal md:table-cell">Inquiries</th>
                  <th className="px-3 py-3 text-right font-normal">Sales</th>
                  <th className="py-3 pr-6 pl-3 font-normal md:px-3">Login</th>
                  <th className="hidden py-3 pr-6 pl-3 md:table-cell">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {shown.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setOpen(a.id)}
                    className={cn("group cursor-pointer transition-colors hover:bg-muted/50", open === a.id && "bg-muted/70")}
                  >
                    <td className="py-3 pr-3 pl-6">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(a.id);
                        }}
                        className="rounded-sm text-left font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {a.fullName}
                      </button>
                      <p className="mt-0.5 truncate text-[0.75rem] text-grey">{a.email ?? "No email"}</p>
                      <p className="text-[0.75rem] text-grey md:hidden">
                        {a.role === "LEAD" ? "Lead agent" : a.leadName ? `${a.leadName}'s team` : "Selling agent"} · {worksIn(a)}
                      </p>
                    </td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      {a.role === "LEAD" ? (
                        <>
                          <span className="inline-flex items-center rounded-sm bg-ink px-1.5 py-0.5 text-[0.6875rem] font-medium text-white">
                            Lead
                          </span>
                          <p className="mt-0.5 text-[0.75rem] text-grey">
                            {a.teamSize === 0 ? "No team yet" : `${a.teamSize} ${a.teamSize === 1 ? "agent" : "agents"}`}
                          </p>
                        </>
                      ) : a.leadName ? (
                        <span className="text-ink">{a.leadName}</span>
                      ) : (
                        <span className="text-grey">No lead</span>
                      )}
                    </td>
                    <td className="hidden px-3 py-3 text-ink lg:table-cell">{worksIn(a) || <span className="text-cherry">None</span>}</td>
                    <td className="hidden px-3 py-3 text-ink tabular-nums xl:table-cell">{a.phone ?? <span className="text-silver">—</span>}</td>
                    <td className="hidden px-3 py-3 text-right tabular-nums md:table-cell">
                      {a.commissionRate ? (
                        <span className="text-ink">{Number(a.commissionRate)}%</span>
                      ) : (
                        <span className="text-grey">Default</span>
                      )}
                    </td>
                    <td className="hidden px-3 py-3 text-right text-ink tabular-nums md:table-cell">{a.inquiries}</td>
                    <td className="px-3 py-3 text-right text-ink tabular-nums">{a.sales}</td>
                    <td className="py-3 pr-6 pl-3 md:px-3">
                      <LoginBadge agent={a} />
                      {a.lastActive ? (
                        <p className="mt-0.5 text-[0.75rem] text-grey">Last in {formatDateTime(new Date(a.lastActive))}</p>
                      ) : null}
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

      <AgentSheet
        mode={open === "new" ? "new" : open ? "edit" : "closed"}
        agent={openAgent}
        events={openAgent ? events.filter((e) => e.entityId === openAgent.id) : []}
        places={places}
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

function Empty({ show, searching, total, onAdd }: { show: Show; searching: boolean; total: number; onAdd: () => void }) {
  if (total === 0) {
    return (
      <div className="px-6 py-16 text-center">
        <p className="text-[0.9375rem] font-medium text-ink">Add your first agent</p>
        <p className="mx-auto mt-1.5 max-w-sm text-[0.8125rem] text-grey">
          Agents log inquiries from their phones and earn commission on the sales they bring in.
        </p>
        <Button className="mt-5" onClick={onAdd}>
          <Plus />
          Add agent
        </Button>
      </div>
    );
  }
  return (
    <p className="px-6 py-14 text-center text-[0.875rem] text-grey">
      {searching ? "No agents match that search." : show === "ACTIVE" ? "No active agents." : "No deactivated agents."}
    </p>
  );
}
