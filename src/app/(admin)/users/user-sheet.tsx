"use client";

// The panel for one login account: add an admin, or open an account to reset its password,
// sign it out everywhere, or deactivate it.
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { History } from "@/components/people/history";
import { PasswordField, SignInDetails } from "@/components/people/password-pieces";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, formatLongDate } from "@/lib/format";
import { generatePassword } from "@/lib/passwords";
import type { AuditEvent, UserRow } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { createAdmin, resetUserPassword, setUserActive, signOutUser, type UserResult } from "./actions";

type Reveal = { name: string; email: string; password: string };

export function UserSheet({
  mode,
  user,
  meId,
  events,
  onClose,
}: {
  mode: "new" | "edit" | "closed";
  user: UserRow | null;
  meId: string;
  events: AuditEvent[];
  onClose: () => void;
}) {
  const heading = useRef<HTMLElement>(null);
  return (
    <Sheet open={mode !== "closed"} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        initialFocus={heading}
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[28rem]"
      >
        {mode === "new" ? (
          <NewAdmin headingRef={heading} onDone={onClose} />
        ) : user ? (
          <Account key={user.id} user={user} isMe={user.id === meId} events={events} headingRef={heading} />
        ) : (
          <div className="space-y-3 p-6">
            <SheetTitle className="sr-only">Loading account</SheetTitle>
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-7 w-48" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Header({
  headingRef,
  eyebrow,
  title,
  children,
}: {
  headingRef: React.RefObject<HTMLElement | null>;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
      <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">{eyebrow}</p>
      <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">{title}</SheetTitle>
      <SheetDescription className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.875rem] text-grey">
        {children}
      </SheetDescription>
    </header>
  );
}

// ─────────────────────────── Add an admin ───────────────────────────

function NewAdmin({ headingRef, onDone }: { headingRef: React.RefObject<HTMLElement | null>; onDone: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => generatePassword());
  const [created, setCreated] = useState<Reveal | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createAdmin({ name, email, password });
      if (!r.ok) return setError(r.error);
      setCreated({ name: name.trim(), email: email.trim().toLowerCase(), password });
    });
  }

  if (created) {
    return (
      <>
        <Header headingRef={headingRef} eyebrow="Admin added" title={created.name}>
          Can sign in now, with full access.
        </Header>
        <div className="space-y-5 px-6 py-6">
          <SignInDetails {...created} />
          <Button onClick={onDone}>Done</Button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit}>
      <Header headingRef={headingRef} eyebrow="New admin" title="Add an admin">
        Office staff or the owner. Admins can do everything in Parcela. To give an agent a login, use the Agents page.
      </Header>
      <div className="space-y-5 border-b border-border/80 px-6 py-6">
        <Field label="Full name" htmlFor="admin-name">
          <Input id="admin-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required className="h-9" />
        </Field>
        <Field label="Email" htmlFor="admin-email">
          <Input
            id="admin-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            required
            className="h-9"
          />
        </Field>
        <PasswordField id="admin-password" value={password} onChange={setPassword} />
      </div>
      <div className="flex items-center gap-3 px-6 py-6">
        <Button type="submit" disabled={pending || password.length < 8}>
          {pending ? "Adding…" : "Add admin"}
        </Button>
        {error ? (
          <p role="alert" className="text-[0.8125rem] text-cherry">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

// ─────────────────────────── One account ───────────────────────────

function Account({
  user,
  isMe,
  events,
  headingRef,
}: {
  user: UserRow;
  isMe: boolean;
  events: AuditEvent[];
  headingRef: React.RefObject<HTMLElement | null>;
}) {
  const [reveal, setReveal] = useState<Reveal | null>(null);

  return (
    <>
      <Header headingRef={headingRef} eyebrow={user.role === "admin" ? "Admin" : "Agent"} title={user.name}>
        <AccountBadge banned={user.banned} />
        <span aria-hidden>·</span>
        <span>{user.email}</span>
      </Header>

      <section className="space-y-1.5 border-b border-border/80 px-6 py-5 text-[0.8125rem] text-grey">
        <p>Account made {formatLongDate(new Date(user.createdAt))}.</p>
        <p>{user.lastActive ? `Last signed in ${formatDateTime(new Date(user.lastActive))}.` : "Hasn't signed in yet."}</p>
        {user.agentId ? (
          <Link href="/agents" className="inline-flex items-center gap-1 text-ink underline-offset-4 hover:underline">
            Name, phone and commission are on the Agents page
            <ArrowUpRight className="size-3.5" />
          </Link>
        ) : null}
      </section>

      {reveal ? (
        <div className="border-b border-border/80 px-6 py-5">
          <SignInDetails {...reveal} />
        </div>
      ) : null}

      {isMe ? (
        <p className="border-b border-border/80 px-6 py-6 text-[0.8125rem] text-grey">
          This is your account. Another admin can reset your password or deactivate it, but you can&apos;t do that to
          yourself here, so you don&apos;t lock yourself out.
        </p>
      ) : (
        <>
          {!user.banned ? <Password user={user} onReveal={setReveal} /> : null}
          <Status user={user} />
        </>
      )}

      <History events={events} describe={describe} />
    </>
  );
}

function Password({ user, onReveal }: { user: UserRow; onReveal: (r: Reveal) => void }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<UserResult | null>(null);
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState("");

  function reset() {
    setResult(null);
    start(async () => {
      const r = await resetUserPassword({ userId: user.id, password });
      setResult(r);
      if (r.ok) {
        setResetting(false);
        onReveal({ name: user.name, email: user.email, password });
      }
    });
  }

  function signOut() {
    setResult(null);
    start(async () => setResult(await signOutUser({ userId: user.id })));
  }

  return (
    <section className="space-y-3 border-b border-border/80 px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">Sign-in</h3>
      {resetting ? (
        <div className="space-y-3">
          <PasswordField id="user-new-password" label="New password" value={password} onChange={setPassword} />
          <div className="flex gap-2">
            <Button onClick={reset} disabled={pending || password.length < 8}>
              {pending ? "Saving…" : "Set new password"}
            </Button>
            <Button variant="ghost" onClick={() => setResetting(false)} disabled={pending}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[0.8125rem] text-grey">
            Forgot their password, or lost a phone? Reset it, or sign them out of every device.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setPassword(generatePassword());
                setResetting(true);
                setResult(null);
              }}
            >
              Reset password
            </Button>
            <Button variant="outline" onClick={signOut} disabled={pending}>
              Sign out everywhere
            </Button>
          </div>
        </>
      )}
      <Message result={result} />
    </section>
  );
}

function Status({ user }: { user: UserRow }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<UserResult | null>(null);
  const [confirming, setConfirming] = useState(false);

  function send(active: boolean) {
    setResult(null);
    start(async () => {
      const r = await setUserActive({ userId: user.id, active });
      setResult(r);
      if (r.ok) setConfirming(false);
    });
  }

  return (
    <section className="space-y-3 border-b border-border/80 px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">Status</h3>
      {user.banned ? (
        <>
          <p className="text-[0.8125rem] text-grey">
            Deactivated: can&apos;t sign in.{user.agentId ? " Reactivating also makes the agent active again." : ""}
          </p>
          <Button variant="outline" onClick={() => send(true)} disabled={pending}>
            {pending ? "Reactivating…" : "Reactivate"}
          </Button>
        </>
      ) : confirming ? (
        <>
          <p className="text-[0.8125rem] text-ink">
            Deactivate {user.name}? They&apos;ll be signed out and can&apos;t sign in.
            {user.agentId ? " Their agent record is deactivated too; their sales stay on record." : ""}
          </p>
          <div className="flex gap-2">
            <Button variant="destructive" onClick={() => send(false)} disabled={pending}>
              {pending ? "Deactivating…" : "Deactivate"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[0.8125rem] text-grey">Active: can sign in.</p>
          <Button variant="outline" onClick={() => setConfirming(true)}>
            Deactivate
          </Button>
        </>
      )}
      <Message result={result} />
    </section>
  );
}

// ─────────────────────────── Pieces ───────────────────────────

export function AccountBadge({ banned }: { banned: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem]">
      <span aria-hidden className={cn("size-1.5 rounded-full", banned ? "bg-silver" : "bg-ink")} />
      <span className={banned ? "text-grey" : "text-ink"}>{banned ? "Deactivated" : "Active"}</span>
    </span>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}

function Message({ result }: { result: UserResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-grey" : "text-cherry")}>
      {result.ok ? result.message : result.error}
    </p>
  );
}

function describe(e: AuditEvent): string {
  switch (e.action) {
    case "user.created":
      return "Account created";
    case "user.password_reset":
      return "Password reset";
    case "user.signed_out":
      return "Signed out everywhere";
    case "user.deactivated":
      return "Deactivated";
    case "user.reactivated":
      return "Reactivated";
    default:
      return e.action;
  }
}
