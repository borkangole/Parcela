// A contract's history entries, in words.
import { TAX_PARTY_LABEL, TAXES, type TaxParty } from "@/lib/contracts";
import { formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import type { AuditEvent } from "@/lib/queries/people";

export function describeContractEvent(e: AuditEvent): string {
  const after = e.after ?? {};
  switch (e.action) {
    case "contract.created":
      return `Reserved Lot ${after.lot} at ${formatPesoExact(Number(after.price))} (${formatPesoExact(Number(after.total))} in all)`;
    case "contract.extended":
      return `Reservation extended to ${formatDay(String(after.until))}`;
    case "contract.cancelled":
      return `Cancelled: ${after.reason}${after.refund ? ` · refund ${formatPesoExact(Number(after.refund))}` : ""}`;
    case "contract.taxes_changed":
      return TAXES.filter(([k]) => (e.before ?? {})[k] !== after[k])
        .map(([k, label]) => `${label}: ${TAX_PARTY_LABEL[after[k] as TaxParty] ?? after[k]}`)
        .join(" · ");
    default:
      return e.action;
  }
}
