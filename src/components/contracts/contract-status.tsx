// A contract's status as a small dot and word. Cherry marks a sale: Paying and Fully paid.
import { CONTRACT_STATUS_LABEL, type ContractStatus } from "@/lib/contracts";
import { cn } from "@/lib/utils";

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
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
      <span className={status === "CANCELLED" ? "text-grey" : "text-ink"}>{CONTRACT_STATUS_LABEL[status]}</span>
    </span>
  );
}
