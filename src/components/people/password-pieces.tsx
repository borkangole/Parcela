"use client";

// Setting a password for someone else, and showing it once so it can be passed on.
import { Check, Copy, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { generatePassword, MIN_PASSWORD } from "@/lib/passwords";
import { cn } from "@/lib/utils";

/** A password box with a Generate button. Shown as plain text: the admin has to pass it on. */
export function PasswordField({
  id,
  value,
  onChange,
  label = "Temporary password",
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const short = value.length > 0 && value.length < MIN_PASSWORD;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={short || undefined}
          className="h-9 font-mono"
        />
        <Button type="button" variant="outline" className="h-9" onClick={() => onChange(generatePassword())}>
          <RefreshCw />
          Generate
        </Button>
      </div>
      <p className={cn("text-[0.75rem]", short ? "text-cherry" : "text-grey")}>
        {short ? "At least 8 characters." : "At least 8 characters. You'll see it again after saving, to pass on."}
      </p>
    </div>
  );
}

/** Shown once after saving: the sign-in details to give to the person, with a copy button. */
export function SignInDetails({ name, email, password }: { name: string; email: string; password: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Parcela sign-in\nEmail: ${email}\nPassword: ${password}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the details are on screen to copy by hand.
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-ink/15 bg-muted/50 p-4">
      <p className="text-[0.8125rem] text-ink">
        Give these to <span className="font-medium">{name}</span> in person or by text. Parcela won&apos;t show this
        password again.
      </p>
      <dl className="space-y-1.5 font-mono text-[0.8125rem]">
        <div className="flex gap-3">
          <dt className="w-20 shrink-0 text-grey">Email</dt>
          <dd className="break-all text-ink">{email}</dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-20 shrink-0 text-grey">Password</dt>
          <dd className="text-ink">{password}</dd>
        </div>
      </dl>
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        {copied ? <Check /> : <Copy />}
        {copied ? "Copied" : "Copy both"}
      </Button>
    </div>
  );
}
