// A contract's status as a small dot and word. Cherry marks a sale: Paying and Fully paid.
// Beside it, when payments are being missed, how close the contract is to a default.
import { CONTRACT_STATUS_LABEL, type ContractStatus, type Standing, standingLabel } from "@/lib/contracts";
import { type Forfeiture, forfeitureLabel } from "@/lib/notices";
import { cn } from "@/lib/utils";

export function ContractStatusBadge({ status, forfeited }: { status: ContractStatus; forfeited?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem]">
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full",
          status === "RESERVED" && "bg-ink",
          (status === "ACTIVE" || status === "COMPLETED") && "bg-cherry",
          status === "CANCELLED" && "border border-silver",
        )}
      />
      <span className={status === "CANCELLED" ? "text-grey" : "text-ink"}>
        {forfeited ? "Forfeited" : CONTRACT_STATUS_LABEL[status]}
      </span>
    </span>
  );
}

/** Lapsed or in default: the notice that's due, or the last one sent. Cherry when something must be done. */
export function ForfeitureNote({ forfeiture, className }: { forfeiture: Forfeiture | null; className?: string }) {
  if (!forfeiture) return null;
  return (
    <p className={cn("text-[0.75rem]", forfeiture.ready ? "font-medium text-cherry" : "text-grey", className)}>
      {forfeitureLabel(forfeiture)}
    </p>
  );
}

/**
 * A contract one missed payment from a default, or in one. Nothing for one missed payment:
 * the late amount already says it. Solid cherry for a default, outlined for one short of it.
 */
export function StandingBadge({ standing, className }: { standing: Standing; className?: string }) {
  if (standing.level !== "AT_RISK" && standing.level !== "DEFAULT") return null;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[0.6875rem] leading-4 font-medium whitespace-nowrap",
        standing.level === "DEFAULT" ? "bg-cherry text-white" : "border border-cherry/60 text-cherry",
        className,
      )}
    >
      {standingLabel(standing)}
    </span>
  );
}
