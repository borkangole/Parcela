// One forfeiture notice as a letter to the buyer, on one A4 page. It says what was true the day
// it was sent, so printing it again later gives the same letter.
// The wording is ours until AAAC gives its own letters (asked for, Dec 2026).
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PrintButton } from "@/components/app/print-button";
import { Skeleton } from "@/components/ui/skeleton";
import { addDays, formatDayWithYear } from "@/lib/dates";
import { formatNumber, formatPesoExact } from "@/lib/format";
import { type Notice, NOTICE_DELIVERY_LABEL, type NoticeNumber, ORDINAL } from "@/lib/notices";
import { buyerNames, getContract } from "@/lib/queries/contracts";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Notice | Parcela" };

const peso = (c: number) => formatPesoExact(c / 100);
const TITLE: Record<NoticeNumber, string> = { 1: "First notice", 2: "Second notice", 3: "Third and final notice" };

export default function NoticePage({ params }: PageProps<"/contracts/[id]/notices/[noticeId]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[60rem] w-full max-w-[52rem] rounded-lg" />}>
      <Letter params={params} />
    </Suspense>
  );
}

async function Letter({ params }: Pick<PageProps<"/contracts/[id]/notices/[noticeId]">, "params">) {
  await connection();
  await requirePermission({ contract: ["view"], agent: ["manage"] });
  const { id, noticeId } = await params;
  const c = await getContract(id);
  const n = c?.notices.find((x) => x.id === noticeId);
  if (!c || !n) notFound();

  // The earlier letters of the same case, which this one refers to.
  const earlier = c.notices.filter((x) => x.since === n.since && x.reason === n.reason && x.number < n.number);
  const payBy = formatDayWithYear(addDays(n.nextOn, -1));
  const lapsed = n.reason === "RESERVATION_LAPSED";
  const cash = !c.schedule.some((l) => l.kind === "DOWN_PAYMENT");

  return (
    <div className="dash-enter space-y-6">
      {/* On screen only: where this is, and the print button */}
      <div className="mx-auto flex max-w-[52rem] flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          <Link href="/contracts" className="hover:text-ink">
            Contracts
          </Link>{" "}
          /{" "}
          <Link href={`/contracts/${c.id}`} className="hover:text-ink">
            {c.contractNo}
          </Link>{" "}
          / {ORDINAL[n.number]} notice
        </p>
        <div className="flex items-center gap-2">
          <Link
            href={`/contracts/${c.id}#notices`}
            className="inline-flex h-9 items-center rounded-md px-3 text-[0.875rem] text-grey transition-colors hover:text-ink"
          >
            Back to contract
          </Link>
          <PrintButton />
        </div>
      </div>

      <article className="mx-auto max-w-[52rem] rounded-lg border border-border/80 bg-white px-6 py-8 text-[0.9375rem] leading-relaxed text-ink shadow-xs sm:px-14 sm:py-12 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-ink pb-5">
          <div>
            <p className="text-[1.125rem] font-semibold tracking-[-0.01em]">AAAC Corporation</p>
            <p className="mt-0.5 text-[0.8125rem] text-grey">
              {c.site.name}
              {c.site.location ? ` · ${c.site.location}` : ""}
            </p>
          </div>
          <div className="text-[0.8125rem] text-grey sm:text-right print:text-right">
            <p className="text-ink">{formatDayWithYear(n.issuedOn)}</p>
            <p>Contract {c.contractNo}</p>
            <p>{NOTICE_DELIVERY_LABEL[n.delivery]}</p>
          </div>
        </header>

        <div className="mt-8">
          <p className="font-medium">{buyerNames(c.buyer.fullName, c.coBuyers)}</p>
          {c.buyer.address ? <p className="text-grey">{c.buyer.address}</p> : null}
        </div>

        <h1 className="mt-8 text-[1.125rem] font-semibold tracking-[-0.01em]">
          {TITLE[n.number]}: {lapsed ? "your reservation has ended" : "payments past due"}
        </h1>
        <p className="text-[0.875rem] text-grey">
          Lot {c.lot.code}
          {c.lot.block ? `, Block ${c.lot.block}` : ""}, {formatNumber(c.lot.area)} sq.m., {c.site.name}
        </p>

        <div className="mt-6 space-y-4">
          <p>Dear {buyerNames(c.buyer.fullName, c.coBuyers)},</p>
          {earlier.length ? (
            <p>
              We wrote to you on {earlier.map((x) => formatDayWithYear(x.issuedOn)).join(" and ")} about your{" "}
              {lapsed ? "reservation" : "account"}. {n.number === 3 ? "This is our third and final notice." : "This is our second notice."}
            </p>
          ) : null}
          {lapsed ? (
            <p>
              Your reservation of this lot ended on {formatDayWithYear(n.since)}. We have not received the full{" "}
              {cash ? "payment" : "first down payment"} due that day, so the sale cannot go ahead yet.
            </p>
          ) : (
            <p>
              {n.missedPayments} payments in a row under your contract have not been paid in full. The oldest was due on{" "}
              {formatDayWithYear(n.since)}.
            </p>
          )}

          <dl className="grid grid-cols-2 border border-ink/80 print:break-inside-avoid">
            <div className="border-r border-ink/80 px-4 py-3">
              <dt className="font-mono text-[0.625rem] tracking-[0.16em] text-grey uppercase">Amount to pay</dt>
              <dd className="mt-1 text-[1.125rem] font-semibold tabular-nums">{peso(n.amountDue)}</dd>
            </div>
            <div className="px-4 py-3">
              <dt className="font-mono text-[0.625rem] tracking-[0.16em] text-grey uppercase">On or before</dt>
              <dd className="mt-1 text-[1.125rem] font-semibold tabular-nums">{payBy}</dd>
            </div>
          </dl>

          <p>{whatHappensNext(n, lapsed)}</p>
          <p>
            If you have already paid, please send us a copy of your receipt. If you need to talk about your account, please contact
            our office before {formatDayWithYear(n.nextOn)} and quote contract {c.contractNo}.
          </p>
        </div>

        <div className="mt-10 flex flex-wrap justify-between gap-x-10 gap-y-8 print:break-inside-avoid">
          <div className="w-60">
            <p>Sincerely,</p>
            <div className="h-12 border-b border-ink" />
            <p className="mt-1 min-h-[1.25rem] text-[0.8125rem] font-medium uppercase">{c.site.ownerName ?? ""}</p>
            <p className="text-[0.75rem] text-grey">For AAAC Corporation</p>
          </div>
          {/* Proof the buyer got it: signed on the office's copy */}
          <div className="w-60">
            <p>Received by:</p>
            <div className="h-12 border-b border-ink" />
            <p className="mt-1 min-h-[1.25rem] text-[0.8125rem]">&nbsp;</p>
            <p className="text-[0.75rem] text-grey">Name, signature and date</p>
          </div>
        </div>
      </article>
    </div>
  );
}

function whatHappensNext(n: Notice, lapsed: boolean): string {
  if (n.number < 3) {
    return `If we do not receive it, we will send you ${
      n.number === 1 ? "a second notice" : "a third and final notice"
    }. After three notices, AAAC Corporation may forfeit your ${lapsed ? "reservation" : "contract"} and offer the lot to other buyers.`;
  }
  return lapsed
    ? "If we do not receive it, AAAC Corporation may forfeit your reservation, keep the payments already made, and offer the lot to other buyers."
    : "If we do not receive it, AAAC Corporation may end your contract and offer the lot to other buyers, as your contract and the law allow.";
}
