// A receipt for one payment, to hand to the buyer, in AAAC's own words: who paid, how much
// (in words and figures), for which lot and which part of the price, what it paid for, and
// what is left, signed by the owner and whoever prepared it. Prints two copies on one A4
// sheet, the buyer's and the office's, with a line to cut between them.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Fragment, Suspense } from "react";
import { PrintButton } from "@/components/app/print-button";
import { Skeleton } from "@/components/ui/skeleton";
import { dateToDay, formatDayWithYear } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/payments";
import { buyerNames, getContract, getPaymentContractId } from "@/lib/queries/contracts";
import { type AppliedLine, appliedTo, pesosInWords, purposeWords, type Words } from "@/lib/receipt";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Receipt | Parcela" };

const peso = (c: number) => formatPesoExact(c / 100);

/**
 * Rows the "Applied to" table may take: fewer when two copies share the A4 sheet, so both
 * still fit on one page. A payment that covers more lines says the rest in one row.
 */
const ROWS = { one: 8, two: 3 };

export default function ReceiptPage({ params, searchParams }: PageProps<"/payments/[id]/receipt">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[40rem] w-full max-w-[52rem] rounded-lg" />}>
      <Receipt params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Receipt({ params, searchParams }: Pick<PageProps<"/payments/[id]/receipt">, "params" | "searchParams">) {
  await connection();
  const user = await requirePermission({ payment: ["view"] });
  const { id } = await params;
  const one = (await searchParams).copies === "1";

  const contractId = await getPaymentContractId(id);
  const c = contractId ? await getContract(contractId) : null;
  const p = c?.payments.find((x) => x.id === id);
  if (!c || !p) notFound();

  // What was paid ahead of this payment decides what it paid for. Verified payments
  // count in the order they were paid; one still being checked comes after all of them.
  const inOrder = (a: typeof p, b: typeof p) => a.paidOn.localeCompare(b.paidOn) || a.recordedAt.localeCompare(b.recordedAt);
  const counted = c.payments.filter((x) => x.status !== "VOID").sort(inOrder);
  const verifiedBefore = counted.filter((x) => x.status === "VERIFIED" && inOrder(x, p) < 0);
  const pendingBefore = counted.filter((x) => x.status === "PENDING" && inOrder(x, p) < 0);
  const before =
    p.status === "PENDING"
      ? c.paid + pendingBefore.reduce((n, x) => n + x.amount, 0)
      : verifiedBefore.reduce((n, x) => n + x.amount, 0);
  const total = c.schedule.reduce((n, l) => n + l.amount, 0);
  const applied = p.status === "VOID" ? null : appliedTo(c.schedule, before, p.amount);
  const balanceAfter = Math.max(total - before - p.amount, 0);

  const copy = {
    c,
    p,
    applied,
    purpose: applied ? purposeWords({ price: c.price, schedule: c.schedule }, applied.lines) : null,
    balanceAfter,
    printedOn: formatDayWithYear(c.today),
    printedBy: user.name,
  };

  return (
    <div className="dash-enter space-y-6">
      {/* On screen only: where this is, how many copies, and the print button */}
      <div className="mx-auto flex max-w-[52rem] flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          <Link href="/payments" className="hover:text-ink">
            Payments
          </Link>{" "}
          /{" "}
          <Link href={`/contracts/${c.id}`} className="hover:text-ink">
            {c.contractNo}
          </Link>{" "}
          / Receipt {p.receiptNo}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border/80 p-0.5 text-[0.8125rem]" role="group" aria-label="Copies">
            <CopiesLink href={`/payments/${p.id}/receipt`} active={!one}>
              Buyer + office copy
            </CopiesLink>
            <CopiesLink href={`/payments/${p.id}/receipt?copies=1`} active={one}>
              One copy
            </CopiesLink>
          </div>
          <Link
            href={`/contracts/${c.id}`}
            className="inline-flex h-9 items-center rounded-md px-3 text-[0.875rem] text-grey transition-colors hover:text-ink"
          >
            Back to contract
          </Link>
          <PrintButton>Print receipt</PrintButton>
        </div>
      </div>

      {/* The sheet: an A4 page on screen, the page itself when printed */}
      <article className="mx-auto max-w-[52rem] rounded-lg border border-border/80 bg-white px-10 py-8 text-ink shadow-xs print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <Copy {...copy} label={one ? null : "Buyer's copy"} />
        {one ? null : (
          <>
            <div className="relative my-8 border-t border-dashed border-silver print:my-[9mm]" aria-hidden>
              <span className="absolute -top-2 left-1/2 -translate-x-1/2 bg-white px-3 font-mono text-[0.5625rem] tracking-[0.2em] text-grey uppercase">
                Cut here
              </span>
            </div>
            <Copy {...copy} label="Office copy" />
          </>
        )}
      </article>
    </div>
  );
}

type CopyProps = {
  c: NonNullable<Awaited<ReturnType<typeof getContract>>>;
  p: NonNullable<Awaited<ReturnType<typeof getContract>>>["payments"][number];
  applied: { lines: AppliedLine[]; extra: number } | null;
  purpose: Words | null;
  balanceAfter: number;
  printedOn: string;
  printedBy: string;
  label: string | null;
};

function Copy({ c, p, applied, purpose, balanceAfter, printedOn, printedBy, label }: CopyProps) {
  const voided = p.status === "VOID";
  const pending = p.status === "PENDING";
  const lines = applied?.lines ?? [];
  const room = (label ? ROWS.two : ROWS.one) - (applied?.extra ? 1 : 0);
  const fits = lines.length <= room;
  const shown = fits ? lines : lines.slice(0, room - 1);
  const more = fits ? [] : lines.slice(room - 1);
  const moreTotal = more.reduce((n, l) => n + l.applied, 0);

  return (
    <section className="relative break-inside-avoid" aria-label={label ?? "Receipt"}>
      {voided ? (
        <p
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 rounded-md border-4 border-cherry/70 px-6 py-1 text-[3.5rem] font-bold tracking-[0.2em] text-cherry/70"
        >
          VOID
        </p>
      ) : null}

      <header className="flex items-start justify-between gap-6 border-b-2 border-ink pb-4">
        <div>
          <p className="text-[1.0625rem] font-semibold tracking-[-0.01em]">AAAC Corporation</p>
          <p className="mt-0.5 text-[0.75rem] text-grey">
            {c.site.name}
            {c.site.location ? ` · ${c.site.location}` : ""}
          </p>
        </div>
        <div className="text-right">
          {label ? <p className="mb-1 font-mono text-[0.5625rem] tracking-[0.2em] text-grey uppercase">{label}</p> : null}
          <p className="font-mono text-[0.75rem] font-medium tracking-[0.2em] uppercase">Acknowledgement receipt</p>
          <p className="mt-0.5 text-[0.8125rem]">
            No. <span className="font-mono font-medium">{p.receiptNo}</span>
          </p>
          <p className="text-[0.75rem] text-grey">{formatDayWithYear(p.paidOn)}</p>
        </div>
      </header>

      {/* AAAC's own wording, with the blanks filled in */}
      <p className="mt-4 indent-8 text-[0.875rem] leading-[1.7]">
        This is to acknowledge the receipt of the amount of{" "}
        <strong className={cn("font-semibold", voided && "line-through")}>
          {pesosInWords(p.amount)} ({peso(p.amount)})
        </strong>{" "}
        from <strong className="font-semibold">{buyerNames(c.buyer.fullName, c.coBuyers)}</strong> for Lot {c.lot.code}
        {c.lot.block ? `, Block ${c.lot.block}` : ""}, {c.site.name} (Contract {c.contractNo})
        {purpose ? (
          <>
            , as{" "}
            {purpose.map((w, i) =>
              w.strong ? (
                <strong key={i} className="font-semibold">
                  {w.text}
                </strong>
              ) : (
                <Fragment key={i}>{w.text}</Fragment>
              ),
            )}
          </>
        ) : null}
        .
      </p>
      <p className="mt-2 text-[0.75rem] text-grey">
        Payment method: {PAYMENT_METHOD_LABEL[p.method]}
        {p.referenceNo ? (
          <>
            {" "}
            · Ref. <span className="font-mono text-[0.6875rem] text-ink">{p.referenceNo}</span>
          </>
        ) : null}
      </p>

      {voided ? (
        <p className="mt-4 border-l-2 border-cherry bg-muted/50 px-3 py-2 text-[0.75rem]">
          Voided{p.voidedAt ? ` on ${formatDayWithYear(dateToDay(new Date(p.voidedAt)))}` : ""}
          {p.voidedBy ? ` by ${p.voidedBy}` : ""}: {p.voidReason}. This payment does not count toward the balance.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-[minmax(0,1fr)_13rem] print:grid-cols-[minmax(0,1fr)_13rem]">
          {/* What this payment paid for */}
          <div>
            <p className="font-mono text-[0.5625rem] tracking-[0.16em] text-grey uppercase">
              {pending ? "Will pay for, once verified" : "Applied to"}
            </p>
            <table className="mt-1 w-full text-[0.75rem]">
              <tbody className="divide-y divide-border/70">
                {shown.map((l) => (
                  <tr key={l.number}>
                    <td className="py-1 pr-2">{l.label}</td>
                    <td className="py-1 pr-2 text-grey tabular-nums">Due {formatDayWithYear(l.dueOn)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{peso(l.applied)}</td>
                    <td className="py-1 text-right text-grey">
                      {l.settled
                        ? pending
                          ? l.applied === l.amount
                            ? "Pays it in full"
                            : "Finishes it"
                          : l.applied === l.amount
                            ? "Paid in full"
                            : "Now paid in full"
                        : `Part of ${peso(l.amount)}`}
                    </td>
                  </tr>
                ))}
                {more.length ? (
                  <tr className="text-grey">
                    <td className="py-1 pr-2" colSpan={2}>
                      {more.length} more: {more[0].label} to {more.at(-1)!.label}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{peso(moreTotal)}</td>
                    <td className="py-1" />
                  </tr>
                ) : null}
                {applied?.extra ? (
                  <tr className="text-grey">
                    <td className="py-1 pr-2" colSpan={2}>
                      More than the schedule
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{peso(applied.extra)}</td>
                    <td className="py-1" />
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          {/* What is left */}
          <div className="self-start border border-ink/80 px-4 py-3">
            <p className="font-mono text-[0.5625rem] tracking-[0.16em] text-grey uppercase">Balance after this payment</p>
            <p className="mt-1 text-[1.0625rem] font-semibold tabular-nums">{peso(balanceAfter)}</p>
            <p className="mt-0.5 text-[0.6875rem] leading-snug text-grey">
              {balanceAfter === 0 ? "Fully paid" : pending ? "Once this payment is verified" : `As of ${formatDayWithYear(p.paidOn)}`}
            </p>
          </div>
        </div>
      )}

      {pending ? (
        <p className="mt-3 text-[0.75rem] text-grey">
          This payment is being checked. It counts toward the balance once AAAC Corporation verifies it.
        </p>
      ) : null}

      {/* Signatures, as on AAAC's own receipt, and the small print */}
      <div className="mt-5 flex flex-wrap justify-end gap-x-10 gap-y-6">
        <Signature name={c.site.ownerName} role="Owner" />
        <Signature name={p.recordedBy} role="Prepared by" />
      </div>
      <p className="mt-3 text-[0.6875rem] leading-snug text-grey">
        This acknowledges a payment received. It is not an official receipt or a sales invoice. Please quote contract{" "}
        {c.contractNo} with every payment. Printed {printedOn} by {printedBy}.
      </p>
    </section>
  );
}

/** A line to sign over, with the name printed under it (blank when nobody is set). */
function Signature({ name, role }: { name: string | null | undefined; role: string }) {
  return (
    <div className="w-52 text-center">
      <div className="h-8 border-b border-ink" />
      <p className="mt-1 min-h-[1.125rem] text-[0.75rem] font-medium uppercase">{name ?? ""}</p>
      <p className="text-[0.6875rem] text-grey">{role}</p>
    </div>
  );
}

function CopiesLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      replace
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex h-8 items-center rounded-[5px] px-2.5 transition-colors",
        active ? "bg-ink text-white" : "text-grey hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}
