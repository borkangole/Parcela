"use client";

// The delete control at the bottom of a record: a quiet link, then a clear "Delete it?" with the
// consequence in words, then the server's answer. Records with history can't be deleted: the
// server says why and what to do instead, and that message shows here.
import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import type { DeleteResult } from "@/actions/delete";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function DeleteRecord({
  what,
  consequence,
  confirmWord,
  action,
  onDeleted,
}: {
  /** "this inquiry", "Ana Cruz", "CN-0004": what the button and question name. */
  what: string;
  /** What happens, in one sentence: "The lot goes back on sale." */
  consequence: string;
  /** If set, the person types this to confirm (for contracts: its number). */
  confirmWord?: string;
  action: (typed: string) => Promise<DeleteResult>;
  onDeleted: (message: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!asking) {
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setAsking(true);
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-md px-1 text-[0.8125rem] text-grey transition-colors outline-none hover:text-cherry focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Trash2 className="size-3.5" />
          Delete {what}
        </button>
        {error ? (
          <p role="alert" className="mt-1 text-[0.8125rem] text-cherry">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const ready = !confirmWord || typed.trim().toUpperCase() === confirmWord.toUpperCase();
  return (
    <div
      role="group"
      aria-label={`Delete ${what}`}
      className="space-y-3 rounded-lg border border-cherry/30 bg-cherry/5 p-4"
    >
      <p className="text-[0.875rem] font-medium text-ink">Delete {what}?</p>
      <p className="text-[0.8125rem] text-ink">
        {consequence} It can&apos;t be undone; the History page keeps a note that it was deleted.
      </p>
      {confirmWord ? (
        <label className="block space-y-1.5">
          <span className="text-[0.8125rem] text-ink">
            Type <span className="font-mono font-medium">{confirmWord}</span> to confirm
          </span>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="h-10" />
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-[0.8125rem] text-cherry">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          type="button"
          className="h-10 bg-cherry text-white hover:bg-cherry/90"
          disabled={!ready || pending}
          onClick={() =>
            start(async () => {
              const r = await action(typed);
              if (r.ok) {
                setAsking(false);
                onDeleted(r.message);
              } else setError(r.error);
            })
          }
        >
          {pending ? "Deleting…" : "Yes, delete"}
        </Button>
        <Button type="button" variant="outline" className="h-10" disabled={pending} onClick={() => setAsking(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
