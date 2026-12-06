"use client";

// Everyone named on the contract as a buyer, with ways to reach them. The first is the
// main buyer; others (a spouse, a sibling) can be added or taken off here.
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addContractBuyer, removeContractBuyer } from "@/actions/contracts";
import {
  type BuyerChoice,
  type BuyerEntry,
  BuyerEntryFields,
  buyerPayload,
  buyerReady,
  emptyBuyer,
} from "@/components/contracts/buyer-entry";
import { Button } from "@/components/ui/button";

type Person = { id: string; fullName: string; phone: string | null; email: string | null; address: string | null };

const MAX_BUYERS = 4;

export function ContractBuyers({
  contractId,
  main,
  others,
  choices,
  canEdit,
}: {
  contractId: string;
  main: Person;
  others: Person[];
  choices: BuyerChoice[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState<BuyerEntry | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const taken = [main.id, ...others.map((o) => o.id)];

  const run = (fn: () => ReturnType<typeof addContractBuyer>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <div className="space-y-4">
      <PersonBlock person={main} note={others.length ? "Main buyer" : undefined} />
      {others.map((o) => (
        <div key={o.id} className="border-t border-border/70 pt-4">
          <PersonBlock
            person={o}
            action={
              canEdit ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => removeContractBuyer({ id: contractId, buyerId: o.id }))}
                  className="inline-flex items-center gap-1 text-[0.75rem] text-grey transition-colors hover:text-cherry disabled:opacity-50"
                  aria-label={`Take ${o.fullName} off the contract`}
                >
                  <X className="size-3.5" aria-hidden />
                  Remove
                </button>
              ) : null
            }
          />
        </div>
      ))}

      {canEdit && adding ? (
        <form
          className="space-y-3 border-t border-border/70 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addContractBuyer({ id: contractId, buyer: buyerPayload(adding) }),
              () => setAdding(null),
            );
          }}
        >
          <p className="text-[0.8125rem] font-medium text-ink">Add a buyer</p>
          <BuyerEntryFields entry={adding} onChange={setAdding} buyers={choices} taken={taken} idPrefix="add-buyer" />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending || !buyerReady(adding)}>
              {pending ? "Adding…" : "Add to contract"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(null)}>
              Never mind
            </Button>
          </div>
        </form>
      ) : canEdit && others.length + 1 < MAX_BUYERS ? (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setAdding(emptyBuyer());
          }}
          className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink underline-offset-4 hover:underline"
        >
          <Plus className="size-3.5" aria-hidden />
          Add another buyer
        </button>
      ) : null}

      {message ? (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-[0.8125rem] text-grey" : "text-[0.8125rem] text-cherry"}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}

function PersonBlock({ person, note, action }: { person: Person; note?: string; action?: React.ReactNode }) {
  const tel = person.phone ? person.phone.replace(/[^\d+]/g, "") : null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-medium text-ink">{person.fullName}</p>
        {action ?? (note ? <span className="text-[0.75rem] text-grey">{note}</span> : null)}
      </div>
      <dl className="mt-2 space-y-1 text-[0.8125rem]">
        {person.phone && tel ? (
          <Row k="Phone">
            <a href={`tel:${tel}`} className="text-ink underline-offset-4 hover:underline">
              {person.phone}
            </a>
          </Row>
        ) : null}
        {person.email ? <Row k="Email">{person.email}</Row> : null}
        {person.address ? <Row k="Address">{person.address}</Row> : null}
      </dl>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-grey">{k}</dt>
      <dd className="text-right text-ink tabular-nums">{children}</dd>
    </div>
  );
}
