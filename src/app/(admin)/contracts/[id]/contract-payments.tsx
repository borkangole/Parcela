"use client";

// The Payments section of a contract page: what's been received, and the button to record more.
import { Plus } from "lucide-react";
import { useState } from "react";
import { PaymentsTable } from "@/components/payments/payments-table";
import { type PayableContract, RecordPaymentSheet } from "@/components/payments/record-payment";
import { Button } from "@/components/ui/button";
import type { PaymentRow } from "@/lib/queries/contracts";

export function ContractPayments({
  contract,
  payments,
  open,
  today,
  suggestedReceipt,
  meId,
  canRecord,
  canVerify,
  canVoid,
}: {
  contract: PayableContract;
  payments: PaymentRow[];
  open: boolean; // still taking payments
  today: string;
  suggestedReceipt: string;
  meId: string;
  canRecord: boolean;
  canVerify: boolean;
  canVoid: boolean;
}) {
  const [recording, setRecording] = useState(false);
  return (
    <section className="min-w-0 rounded-lg border border-border/80 bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 px-6 py-5">
        <h2 className="text-[0.875rem] font-semibold text-ink">Payments</h2>
        {open && canRecord ? (
          <Button size="sm" onClick={() => setRecording(true)}>
            <Plus />
            Record payment
          </Button>
        ) : null}
      </div>
      {payments.length === 0 ? (
        <p className="px-6 py-8 text-center text-[0.875rem] text-grey">
          No payments yet. {open ? "Start with the reservation fee." : ""}
        </p>
      ) : (
        <PaymentsTable payments={payments} showContract={false} canVerify={canVerify} canVoid={canVoid} meId={meId} />
      )}
      <RecordPaymentSheet
        open={recording}
        onClose={() => setRecording(false)}
        contracts={[contract]}
        fixedContractId={contract.id}
        today={today}
        suggestedReceipt={suggestedReceipt}
        canVerify={canVerify}
      />
    </section>
  );
}
