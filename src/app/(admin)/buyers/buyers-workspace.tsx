"use client";

// The Buyers page body: search, the table, and a panel to edit a buyer's details.
import { ArrowUpRight, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { type BuyerResult, updateBuyer } from "@/actions/buyers";
import { deleteBuyer } from "@/actions/delete";
import { ContractStatusBadge } from "@/components/contracts/contract-status";
import { DeleteRecord } from "@/components/people/delete-record";
import { History } from "@/components/people/history";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { describeBuyerEvent } from "@/lib/audit-text";
import type { BuyerRow } from "@/lib/queries/contracts";
import type { AuditEvent } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { matchesLotCode } from "@/data/projects";

export function BuyersWorkspace({ buyers, events }: { buyers: BuyerRow[]; events: AuditEvent[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const heading = useRef<HTMLElement>(null);

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const shown = buyers.filter(
    (b) =>
      !q ||
      b.fullName.toLowerCase().includes(q) ||
      (b.email ?? "").includes(q) ||
      (digits.length >= 3 && (b.phone ?? "").replace(/\D/g, "").includes(digits)) ||
      b.contracts.some((c) => matchesLotCode(c.lotCode, q) || (q.length >= 3 && (c.agent ?? "").toLowerCase().includes(q))),
  );
  const buyer = buyers.find((b) => b.id === open) ?? null;

  return (
    <>
      {notice ? (
        <p role="status" className="mb-4 rounded-md border border-border/80 bg-card px-4 py-3 text-[0.875rem] text-ink">
          {notice}
        </p>
      ) : null}
      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <div className="flex justify-end border-b border-border/80 p-6">
          <div className="relative w-full sm:w-64">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, phone, lot or agent"
              aria-label="Find a buyer"
              className="h-9 pl-8"
            />
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="px-6 py-14 text-center text-[0.875rem] text-grey">
            {buyers.length === 0 ? (
              <>
                Buyers are added when you{" "}
                <Link href="/contracts/new" className="text-ink underline-offset-4 hover:underline">
                  reserve a lot
                </Link>
                .
              </>
            ) : (
              "No buyers match that search."
            )}
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-[0.875rem] md:min-w-[44rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-3 pr-3 pl-6 font-normal">Buyer</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Phone</th>
                  <th className="py-3 pr-6 pl-3 font-normal md:px-3">Contracts</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Agent</th>
                  <th className="hidden py-3 pr-6 pl-3 md:table-cell">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {shown.map((b) => (
                  <tr
                    key={b.id}
                    onClick={() => setOpen(b.id)}
                    className={cn("group cursor-pointer transition-colors hover:bg-muted/50", open === b.id && "bg-muted/70")}
                  >
                    <td className="py-3 pr-3 pl-6">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(b.id);
                        }}
                        className="rounded-sm text-left font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {b.fullName}
                      </button>
                      <p className="mt-0.5 text-[0.75rem] text-grey">{b.email ?? "No email"}</p>
                      {b.phone ? <p className="text-[0.75rem] text-grey tabular-nums md:hidden">{b.phone}</p> : null}
                    </td>
                    <td className="hidden px-3 py-3 text-ink tabular-nums md:table-cell">{b.phone ?? <span className="text-silver">—</span>}</td>
                    <td className="py-3 pr-6 pl-3 md:px-3">
                      <ul className="space-y-1">
                        {b.contracts.map((c) => (
                          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span className="min-w-16 whitespace-nowrap text-ink tabular-nums">{c.lotCode}</span>
                            <ContractStatusBadge status={c.status} />
                            <span className="w-full text-[0.75rem] text-grey md:hidden">{c.agent ? `Agent: ${c.agent}` : "Office sale"}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      {/* One line per contract, beside its lot: who brought the buyer in. */}
                      <ul className="space-y-1">
                        {b.contracts.map((c) => (
                          <li key={c.id} className="flex min-h-[1.375rem] items-center whitespace-nowrap">
                            {c.agent ? <span className="text-ink">{c.agent}</span> : <span className="text-grey">Office sale</span>}
                          </li>
                        ))}
                      </ul>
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

      <Sheet open={buyer !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent
          side="right"
          initialFocus={heading}
          overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
          className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[28rem]"
        >
          {buyer ? (
            <>
              <header ref={heading} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
                <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Buyer</p>
                <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
                  {buyer.fullName}
                </SheetTitle>
                <SheetDescription className="mt-2 text-[0.875rem] text-grey">
                  {buyer.contracts.length} {buyer.contracts.length === 1 ? "contract" : "contracts"}
                  {(() => {
                    const agents = [...new Set(buyer.contracts.map((c) => c.agent).filter(Boolean))];
                    return agents.length ? ` · brought in by ${agents.join(" and ")}` : "";
                  })()}
                </SheetDescription>
              </header>
              <section className="border-b border-border/80 px-6 py-5">
                <ul className="space-y-2">
                  {buyer.contracts.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/contracts/${c.id}`}
                        className="flex items-center justify-between gap-3 rounded-md border border-border/80 px-3 py-2.5 text-[0.875rem] transition-colors hover:bg-muted/50"
                      >
                        <span className="min-w-0">
                          <span className="block text-ink">
                            {c.contractNo} · Lot {c.lotCode}
                          </span>
                          <span className="block text-[0.75rem] text-grey">{c.agent ? `Agent: ${c.agent}` : "Office sale, no agent"}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <ContractStatusBadge status={c.status} />
                          <ArrowUpRight className="size-3.5 text-grey" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
              <BuyerForm key={[buyer.id, buyer.fullName, buyer.phone, buyer.email, buyer.address, buyer.notes].join("|")} buyer={buyer} />
              <History events={events.filter((e) => e.entityId === buyer.id)} describe={describeBuyerEvent} />
              <div className="border-t border-border/80 px-6 py-5">
                {buyer.contracts.length ? (
                  // On a contract (even a cancelled one), the buyer stays: receipts and the contract name them.
                  <p className="text-[0.8125rem] text-grey">
                    On {buyer.contracts.length === 1 ? "a contract" : "contracts"}, so this buyer can&apos;t be deleted. Edit the details
                    above instead.
                  </p>
                ) : (
                  <DeleteRecord
                    what={buyer.fullName}
                    consequence="This buyer is on no contract, so only their contact details go."
                    action={() => deleteBuyer({ id: buyer.id })}
                    onDeleted={(message) => {
                      setOpen(null);
                      setNotice(message);
                    }}
                  />
                )}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

function BuyerForm({ buyer }: { buyer: BuyerRow }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<BuyerResult | null>(null);
  const initial = {
    fullName: buyer.fullName,
    phone: buyer.phone ?? "",
    email: buyer.email ?? "",
    address: buyer.address ?? "",
    notes: buyer.notes ?? "",
  };
  const [f, setF] = useState(initial);
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => f[k].trim() !== initial[k]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <form
      className="space-y-4 border-b border-border/80 px-6 py-6"
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        start(async () => setResult(await updateBuyer({ id: buyer.id, ...f })));
      }}
    >
      <Field label="Full name" htmlFor="b-name">
        <Input id="b-name" value={f.fullName} onChange={set("fullName")} required className="h-9" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" htmlFor="b-phone">
          <Input id="b-phone" type="tel" value={f.phone} onChange={set("phone")} className="h-9" />
        </Field>
        <Field label="Email" htmlFor="b-email">
          <Input id="b-email" type="email" value={f.email} onChange={set("email")} className="h-9" />
        </Field>
      </div>
      <Field label="Address" htmlFor="b-address">
        <Input id="b-address" value={f.address} onChange={set("address")} className="h-9" />
      </Field>
      <Field label="Notes" htmlFor="b-notes">
        <Textarea id="b-notes" value={f.notes} onChange={set("notes")} rows={3} />
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!dirty || pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        {result ? (
          <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-grey" : "text-cherry")}>
            {result.ok ? result.message : result.error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}
