"use client";

// Change your own password. Used on the Settings page (admins) and the Account tab (agents).
import { Eye, EyeOff } from "lucide-react";
import { useState, useTransition } from "react";
import { changeOwnPassword, type SettingsResult } from "@/actions/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function ChangePasswordForm({ className }: { className?: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [show, setShow] = useState(false);
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, start] = useTransition();

  const mismatch = confirm.length > 0 && next !== confirm;
  const short = next.length > 0 && next.length < 8;

  return (
    <form
      className={cn("space-y-4", className)}
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        start(async () => {
          const r = await changeOwnPassword({ currentPassword: current, newPassword: next, confirm, signOutOthers });
          setResult(r);
          if (r.ok) {
            setCurrent("");
            setNext("");
            setConfirm("");
          }
        });
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="pw-current" className="block text-[0.8125rem] font-medium text-ink">
          Current password
        </label>
        <Input
          id="pw-current"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className="h-10"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="pw-new" className="block text-[0.8125rem] font-medium text-ink">
            New password
          </label>
          <Input
            id="pw-new"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={short || undefined}
            aria-describedby="pw-new-note"
            className="h-10"
          />
          <p id="pw-new-note" className={cn("text-[0.75rem]", short ? "text-cherry" : "text-grey")}>
            At least 8 characters.
          </p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="pw-confirm" className="block text-[0.8125rem] font-medium text-ink">
            New password again
          </label>
          <Input
            id="pw-confirm"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={mismatch || undefined}
            className="h-10"
          />
          {mismatch ? <p className="text-[0.75rem] text-cherry">Doesn&apos;t match yet.</p> : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-[0.8125rem] text-ink">
            <input
              type="checkbox"
              className="size-4 accent-ink"
              checked={signOutOthers}
              onChange={(e) => setSignOutOthers(e.target.checked)}
            />
            Sign out my other phones and computers
          </label>
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="inline-flex w-fit items-center gap-1.5 text-[0.75rem] text-grey hover:text-ink"
          >
            {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {show ? "Hide passwords" : "Show passwords"}
          </button>
        </div>
        <Button type="submit" className="h-10 sm:h-9" disabled={pending || !current || next.length < 8 || next !== confirm}>
          {pending ? "Changing…" : "Change password"}
        </Button>
      </div>

      {result ? (
        <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-ink" : "text-cherry")}>
          {result.ok ? result.message : result.error}
        </p>
      ) : null}
    </form>
  );
}
