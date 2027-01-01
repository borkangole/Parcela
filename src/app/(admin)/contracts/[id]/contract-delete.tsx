"use client";

// Deleting a contract made by mistake. The page passes `block` when it can't be deleted (a
// verified payment, a notice, a paid commission): then this says why and points to Cancel.
import { useRouter } from "next/navigation";
import { deleteContract } from "@/actions/delete";
import { DeleteRecord } from "@/components/people/delete-record";

export function DeleteContract({
  id,
  contractNo,
  lotCode,
  fromReport,
  cancelled,
  block,
}: {
  id: string;
  contractNo: string;
  lotCode: string;
  fromReport: boolean;
  cancelled: boolean;
  block: string | null;
}) {
  const router = useRouter();
  if (block) return <p className="text-[0.8125rem] text-grey">Can&apos;t be deleted. {block}</p>;
  const consequence = fromReport
    ? `Its schedule and any unverified receipt go. The agent's report waits again, so you can make the contract once more.`
    : cancelled
      ? "Its schedule and any voided receipts go."
      : `Its schedule and any unverified receipt go, and Lot ${lotCode} is available again.`;
  return (
    <DeleteRecord
      what={contractNo}
      consequence={`Only for a contract made by mistake. ${consequence}`}
      confirmWord={contractNo}
      action={(typed) => deleteContract({ id, confirm: typed })}
      onDeleted={(message) => router.push(`/contracts?deleted=${encodeURIComponent(message)}`)}
    />
  );
}
