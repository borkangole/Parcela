"use client";

// The Users page body: filters, the accounts table, and the panel for adding or opening one.
import { ChevronRight, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Chip, Chips } from "@/components/app/chips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import type { AuditEvent, UserRow } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { AccountBadge, UserSheet } from "./user-sheet";

type Show = "ALL" | "admin" | "agent" | "DEACTIVATED";

export function UsersWorkspace({ users, events, meId }: { users: UserRow[]; events: AuditEvent[]; meId: string }) {
  const [show, setShow] = useState<Show>("ALL");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const active = users.filter((u) => !u.banned);
  const counts: Record<Show, number> = {
    ALL: active.length,
    admin: active.filter((u) => u.role === "admin").length,
    agent: active.filter((u) => u.role === "agent").length,
    DEACTIVATED: users.length - active.length,
  };
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      users.filter(
        (u) =>
          (show === "DEACTIVATED" ? u.banned : !u.banned && (show === "ALL" || u.role === show)) &&
          (!q || u.name.toLowerCase().includes(q) || u.email.includes(q)),
      ),
    [users, show, q],
  );
  const openUser = open && open !== "new" ? (users.find((u) => u.id === open) ?? null) : null;

  return (
    <>
      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <div className="flex flex-col gap-4 border-b border-border/80 p-6 lg:flex-row lg:items-center lg:justify-between">
          <Chips label="Show">
            <Chip active={show === "ALL"} onClick={() => setShow("ALL")} count={counts.ALL}>
              Everyone
            </Chip>
            <Chip active={show === "admin"} onClick={() => setShow("admin")} count={counts.admin}>
              Admins
            </Chip>
            <Chip active={show === "agent"} onClick={() => setShow("agent")} count={counts.agent}>
              Agents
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
                placeholder="Name or email"
                aria-label="Find an account"
                className="h-9 pl-8"
              />
            </div>
            <Button className="h-9" onClick={() => setOpen("new")}>
              <Plus />
              Add admin
            </Button>
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="px-6 py-14 text-center text-[0.875rem] text-grey">
            {q ? "No accounts match that search." : "No accounts here."}
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-[0.875rem] md:min-w-[42rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Name</th>
                  <th className="px-3 py-3 font-normal">Role</th>
                  <th className="py-3 pr-6 pl-3 font-normal md:px-3">Status</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Last signed in</th>
                  <th className="hidden py-3 pr-6 pl-3 md:table-cell">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {shown.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => setOpen(u.id)}
                    className={cn("group cursor-pointer transition-colors hover:bg-muted/50", open === u.id && "bg-muted/70")}
                  >
                    <td className="py-3 pr-3 pl-6">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(u.id);
                        }}
                        className="rounded-sm text-left font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {u.name}
                        {u.id === meId ? <span className="ml-2 font-normal text-grey">(you)</span> : null}
                      </button>
                      <p className="mt-0.5 truncate text-[0.75rem] text-grey">{u.email}</p>
                    </td>
                    <td className="px-3 py-3 text-ink">{u.role === "admin" ? "Admin" : "Agent"}</td>
                    <td className="py-3 pr-6 pl-3 md:px-3">
                      <AccountBadge banned={u.banned} />
                    </td>
                    <td className="hidden px-3 py-3 text-grey tabular-nums md:table-cell">
                      {u.lastActive ? formatDateTime(new Date(u.lastActive)) : "Never"}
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

      <UserSheet
        mode={open === "new" ? "new" : open ? "edit" : "closed"}
        user={openUser}
        meId={meId}
        events={openUser ? events.filter((e) => e.entityId === openUser.id) : []}
        onClose={() => setOpen(null)}
      />
    </>
  );
}
