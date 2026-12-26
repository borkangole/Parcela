"use client";

// Attach a proof of payment: a photo of the deposit slip, a GCash screenshot, or a PDF. The file
// uploads as soon as it's picked (big phone photos are made smaller first), and the form sends
// the id it gets back. ProofLink opens one.
import { FileText, Paperclip, X } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_SIDE = 1800; // pixels: plenty to read a receipt

/** A photo over ~1.5 MB or wider than MAX_SIDE comes back as a smaller JPEG; anything else as it is. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // the server checks what it is
  }
}

export function ProofPicker({
  id,
  onChange,
  onBusy,
}: {
  id: string;
  /** The uploaded proof's id, or null when none (or removed). */
  onChange: (proofId: string | null) => void;
  /** True while a file is uploading: the form waits for it. */
  onBusy?: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<
    { kind: "none" } | { kind: "busy"; name: string } | { kind: "done"; name: string; preview: string | null } | { kind: "error"; message: string }
  >({ kind: "none" });

  async function pick(file: File | undefined) {
    if (!file) return;
    onChange(null);
    setState({ kind: "busy", name: file.name });
    onBusy?.(true);
    try {
      const small = await shrink(file);
      if (small.size > MAX_BYTES) throw new Error("That file is over 8 MB. Send a smaller photo.");
      const body = new FormData();
      body.append("file", small);
      const res = await fetch("/api/proofs", { method: "POST", body });
      const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !json.id) throw new Error(json.error ?? "The file didn't upload. Try again.");
      onChange(json.id);
      setState({ kind: "done", name: small.name, preview: small.type.startsWith("image/") ? URL.createObjectURL(small) : null });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : "The file didn't upload. Try again." });
    } finally {
      onBusy?.(false);
      if (input.current) input.current.value = "";
    }
  }

  function clear() {
    if (state.kind === "done" && state.preview) URL.revokeObjectURL(state.preview);
    setState({ kind: "none" });
    onChange(null);
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {state.kind === "done" ? (
        <div className="flex items-center gap-3 rounded-md border border-border/80 bg-card p-2">
          {state.preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file
            <img src={state.preview} alt="" className="size-12 shrink-0 rounded object-cover" />
          ) : (
            <span className="grid size-12 shrink-0 place-items-center rounded bg-muted text-grey">
              <FileText className="size-5" />
            </span>
          )}
          <p className="min-w-0 flex-1 truncate text-[0.8125rem] text-ink">{state.name}</p>
          <button
            type="button"
            onClick={clear}
            aria-label="Remove the file"
            className="grid size-8 place-items-center rounded-md text-grey outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          className={cn(
            "flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border text-[0.875rem] text-ink hover:border-silver",
            state.kind === "busy" && "pointer-events-none opacity-60",
          )}
        >
          <Paperclip className="size-4" />
          {state.kind === "busy" ? `Uploading ${state.name}…` : "Attach a photo or PDF"}
        </label>
      )}
      {state.kind === "error" ? (
        <p role="alert" className="text-[0.8125rem] text-cherry">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}

/** Opens a proof of payment in a new tab. */
export function ProofLink({ proofId, className }: { proofId: string; className?: string }) {
  return (
    <a
      href={`/api/proofs/${proofId}`}
      target="_blank"
      rel="noopener"
      className={cn(
        "inline-flex items-center gap-1 text-[0.8125rem] font-medium text-ink underline-offset-4 hover:underline [&_svg]:size-3.5",
        className,
      )}
    >
      <Paperclip />
      Proof
    </a>
  );
}
