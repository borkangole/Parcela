"use client";

// The panel for one agent: add a new one, or open an existing one to edit their details,
// manage their login, and deactivate or reactivate them.
import { useRef, useState, useTransition } from "react";
import { History } from "@/components/people/history";
import { PasswordField, SignInDetails } from "@/components/people/password-pieces";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { describeAgentEvent } from "@/lib/audit-text";
import { formatDateTime, formatLongDate } from "@/lib/format";
import { generatePassword } from "@/lib/passwords";
import type { AgentRow, AuditEvent } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { resetUserPassword, signOutUser } from "../users/actions";
import { deleteAgent } from "@/actions/delete";
import { DeleteRecord } from "@/components/people/delete-record";
import { type AgentResult, createAgent, createAgentLogin, setAgentActive, updateAgent } from "./actions";

type Reveal = { agentId: string; name: string; email: string; password: string };
type Choice = { id: string; name: string };
/** Lead agents to pick from, and the subdivisions, for the agent form. */
type Places = { leads: Choice[]; projects: Choice[] };
type Result = AgentResult | { ok: true; message: string } | { ok: false; error: string };

export function AgentSheet({
  mode,
  agent,
  events,
  places,
  onClose,
  onCreated,
  onDeleted,
}: {
  mode: "new" | "edit" | "closed";
  agent: AgentRow | null;
  events: AuditEvent[];
  places: Places;
  onClose: () => void;
  onCreated: (agentId: string) => void;
  onDeleted: (message: string) => void;
}) {
  // Sign-in details to show once, kept here so they survive the switch from "new" to the saved agent.
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const heading = useRef<HTMLElement>(null);

  function close() {
    setReveal(null);
    onClose();
  }

  return (
    <Sheet open={mode !== "closed"} onOpenChange={(o) => !o && close()}>
      <SheetContent
        side="right"
        initialFocus={heading}
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[28rem]"
      >
        {mode === "new" ? (
          <NewAgent
            headingRef={heading}
            places={places}
            onCreated={(id, r) => {
              if (r) setReveal({ agentId: id, ...r });
              onCreated(id);
            }}
          />
        ) : agent ? (
          <AgentDetails
            key={agent.id}
            agent={agent}
            events={events}
            places={places}
            headingRef={heading}
            reveal={reveal?.agentId === agent.id ? reveal : null}
            onReveal={(r) => setReveal({ agentId: agent.id, ...r })}
            onDeleted={onDeleted}
          />
        ) : (
          <div className="space-y-3 p-6">
            <SheetTitle className="sr-only">Loading agent</SheetTitle>
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-7 w-48" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ─────────────────────────── Add an agent ───────────────────────────

function NewAgent({
  headingRef,
  places,
  onCreated,
}: {
  headingRef: React.RefObject<HTMLElement | null>;
  places: Places;
  onCreated: (id: string, reveal: Omit<Reveal, "agentId"> | null) => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Fields>({
    fullName: "",
    phone: "",
    email: "",
    commissionRate: "",
    role: "SELLING",
    leadAgentId: "",
    // One subdivision: pick it for them. Two or more: the admin chooses.
    projectIds: places.projects.length === 1 ? [places.projects[0].id] : [],
  });
  const [login, setLogin] = useState(true);
  const [password, setPassword] = useState(() => generatePassword());

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createAgent({ ...fields, login, password });
      if (!r.ok) return setError(r.error);
      onCreated(
        r.agentId!,
        login ? { name: fields.fullName.trim(), email: fields.email.trim().toLowerCase(), password } : null,
      );
    });
  }

  return (
    <form onSubmit={submit}>
      <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">New agent</p>
        <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          Add an agent
        </SheetTitle>
        <SheetDescription className="mt-2 text-[0.875rem] text-grey">
          A selling agent, who sells lots, or a lead agent, who heads a team of them.
        </SheetDescription>
      </header>

      <div className="space-y-5 border-b border-border/80 px-6 py-6">
        <AgentFields value={fields} onChange={setFields} places={places} autoFocusName />
      </div>

      <div className="space-y-4 border-b border-border/80 px-6 py-6">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={login}
            onChange={(e) => setLogin(e.target.checked)}
            className="mt-0.5 size-4 accent-ink"
          />
          <span>
            <span className="block text-[0.8125rem] font-medium text-ink">Give them a login</span>
            <span className="block text-[0.8125rem] text-grey">
              So they can see available lots and log inquiries from their phone. Uses their email.
            </span>
          </span>
        </label>
        {login ? <PasswordField id="new-agent-password" value={password} onChange={setPassword} /> : null}
      </div>

      <div className="flex items-center gap-3 px-6 py-6">
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add agent"}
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

// ─────────────────────────── One agent ───────────────────────────

function AgentDetails({
  agent,
  events,
  places,
  headingRef,
  reveal,
  onReveal,
  onDeleted,
}: {
  agent: AgentRow;
  events: AuditEvent[];
  places: Places;
  headingRef: React.RefObject<HTMLElement | null>;
  reveal: Reveal | null;
  onReveal: (r: Omit<Reveal, "agentId">) => void;
  onDeleted: (message: string) => void;
}) {
  return (
    <>
      <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Agent</p>
        <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {agent.fullName}
        </SheetTitle>
        <SheetDescription className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.875rem] text-grey">
          <span className="text-ink">{agent.role === "LEAD" ? "Lead agent" : "Selling agent"}</span>
          <span aria-hidden>·</span>
          <LoginBadge agent={agent} />
          <span aria-hidden>·</span>
          <span>Added {formatLongDate(new Date(agent.createdAt))}</span>
        </SheetDescription>
      </header>

      {reveal ? (
        <div className="border-b border-border/80 px-6 py-5">
          <SignInDetails name={reveal.name} email={reveal.email} password={reveal.password} />
        </div>
      ) : null}

      <Details
        key={[agent.fullName, agent.phone, agent.email, agent.commissionRate, agent.role, agent.leadAgentId, agent.projectIds.join()].join("|")}
        agent={agent}
        places={places}
      />
      <Login agent={agent} onReveal={onReveal} />
      <Activity agent={agent} />
      <Status agent={agent} />
      <History events={events} describe={describeAgentEvent} />
      <div className="border-t border-border/80 px-6 py-5">
        {agent.inquiries || agent.sales ? (
          // Clients or sales: deactivating keeps their history; deleting would lose it.
          <p className="text-[0.8125rem] text-grey">
            {agent.fullName} has {agent.sales ? "sales" : "inquiries"}, so the record stays. Deactivate them above instead.
          </p>
        ) : (
          <DeleteRecord
            what={agent.fullName}
            consequence={`${agent.fullName} has no clients or sales, so only the record${agent.userId ? " and their login" : ""} go.`}
            action={() => deleteAgent({ id: agent.id })}
            onDeleted={onDeleted}
          />
        )}
      </div>
    </>
  );
}

function Details({ agent, places }: { agent: AgentRow; places: Places }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result | null>(null);
  const initial: Fields = {
    fullName: agent.fullName,
    phone: agent.phone ?? "",
    email: agent.email ?? "",
    commissionRate: agent.commissionRate ? String(Number(agent.commissionRate)) : "",
    role: agent.role,
    leadAgentId: agent.leadAgentId ?? "",
    projectIds: agent.projectIds,
  };
  const [fields, setFields] = useState(initial);
  const dirty =
    (["fullName", "phone", "email", "commissionRate", "leadAgentId"] as const).some((k) => fields[k].trim() !== initial[k]) ||
    fields.role !== initial.role ||
    [...fields.projectIds].sort().join() !== [...initial.projectIds].sort().join();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    start(async () => setResult(await updateAgent({ id: agent.id, ...fields })));
  }

  return (
    <form onSubmit={submit} className="space-y-5 border-b border-border/80 px-6 py-6">
      <AgentFields
        value={fields}
        onChange={setFields}
        places={{ ...places, leads: places.leads.filter((l) => l.id !== agent.id) }}
        teamSize={agent.teamSize}
        emailNote={agent.userId ? "They sign in with this email." : undefined}
      />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!dirty || pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Message result={result} />
      </div>
    </form>
  );
}

function Login({ agent, onReveal }: { agent: AgentRow; onReveal: (r: Omit<Reveal, "agentId">) => void }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result | null>(null);
  const [password, setPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  function giveLogin() {
    setResult(null);
    start(async () => {
      const r = await createAgentLogin({ id: agent.id, password });
      setResult(r);
      if (r.ok) onReveal({ name: agent.fullName, email: agent.email ?? "", password });
    });
  }

  function reset() {
    if (!agent.userId) return;
    setResult(null);
    start(async () => {
      const r = await resetUserPassword({ userId: agent.userId, password });
      setResult(r);
      if (r.ok) {
        setResetting(false);
        onReveal({ name: agent.fullName, email: agent.email ?? "", password });
      }
    });
  }

  function signOut() {
    if (!agent.userId) return;
    setResult(null);
    start(async () => setResult(await signOutUser({ userId: agent.userId })));
  }

  return (
    <section className="space-y-3 border-b border-border/80 px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">Login</h3>

      {agent.login === "NONE" ? (
        !agent.active ? (
          <p className="text-[0.8125rem] text-grey">No login. Reactivate the agent to give them one.</p>
        ) : (
          <>
            <p className="text-[0.8125rem] text-grey">
              {agent.email
                ? "No login yet. Give them one so they can log inquiries from their phone."
                : "No login yet. Add their email above first: it's what they sign in with."}
            </p>
            {agent.email ? (
              <div className="space-y-3">
                <PasswordField id="give-login-password" value={password} onChange={setPassword} />
                <Button onClick={giveLogin} disabled={pending || password.length < 8}>
                  {pending ? "Creating…" : "Create login"}
                </Button>
              </div>
            ) : null}
          </>
        )
      ) : agent.login === "DEACTIVATED" ? (
        <p className="text-[0.8125rem] text-grey">Their login is switched off while they&apos;re deactivated.</p>
      ) : (
        <>
          <p className="text-[0.8125rem] text-grey">
            Signs in as <span className="text-ink">{agent.email}</span>
            {agent.lastActive ? ` · last in ${formatDateTime(new Date(agent.lastActive))}` : " · hasn't signed in yet"}
          </p>
          {resetting ? (
            <div className="space-y-3">
              <PasswordField id="reset-password" label="New password" value={password} onChange={setPassword} />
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
          )}
        </>
      )}
      <Message result={result} />
    </section>
  );
}

function Activity({ agent }: { agent: AgentRow }) {
  return (
    <section className="grid grid-cols-2 border-b border-border/80">
      <Figure label="Inquiries" value={agent.inquiries} />
      <Figure label="Sales" value={agent.sales} className="border-l border-border/80" />
    </section>
  );
}

function Figure({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className={cn("px-6 py-5", className)}>
      <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{label}</p>
      <p className="mt-1 text-[1.375rem] font-semibold text-ink tabular-nums">{value}</p>
    </div>
  );
}

function Status({ agent }: { agent: AgentRow }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result | null>(null);
  const [confirming, setConfirming] = useState(false);

  function send(active: boolean) {
    setResult(null);
    start(async () => {
      const r = await setAgentActive({ id: agent.id, active });
      setResult(r);
      if (r.ok) setConfirming(false);
    });
  }

  return (
    <section className="space-y-3 border-b border-border/80 px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">Status</h3>
      {agent.active ? (
        confirming ? (
          <>
            <p className="text-[0.8125rem] text-ink">
              Deactivate {agent.fullName}? {agent.userId ? "They'll be signed out and can't sign in. " : ""}Their
              inquiries, sales and commissions stay on record.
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
            <p className="text-[0.8125rem] text-grey">Active. Shows up when assigning inquiries and sales.</p>
            <Button variant="outline" onClick={() => setConfirming(true)}>
              Deactivate agent
            </Button>
          </>
        )
      ) : (
        <>
          <p className="text-[0.8125rem] text-grey">
            Deactivated. {agent.userId ? "Reactivating turns their login back on with the same password." : ""}
          </p>
          <Button variant="outline" onClick={() => send(true)} disabled={pending}>
            {pending ? "Reactivating…" : "Reactivate agent"}
          </Button>
        </>
      )}
      <Message result={result} />
    </section>
  );
}

// ─────────────────────────── Pieces ───────────────────────────

type Fields = {
  fullName: string;
  phone: string;
  email: string;
  commissionRate: string;
  role: "SELLING" | "LEAD";
  leadAgentId: string;
  projectIds: string[];
};

function AgentFields({
  value,
  onChange,
  places,
  teamSize = 0,
  autoFocusName,
  emailNote,
}: {
  value: Fields;
  onChange: (v: Fields) => void;
  places: Places;
  teamSize?: number;
  autoFocusName?: boolean;
  emailNote?: string;
}) {
  const set = (k: "fullName" | "phone" | "email" | "commissionRate") => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [k]: e.target.value });
  const lead = value.role === "LEAD";
  const toggleProject = (id: string) =>
    onChange({
      ...value,
      projectIds: value.projectIds.includes(id) ? value.projectIds.filter((p) => p !== id) : [...value.projectIds, id],
    });
  return (
    <>
      <Field label="Full name" htmlFor="agent-name">
        <Input id="agent-name" value={value.fullName} onChange={set("fullName")} autoFocus={autoFocusName} required className="h-9" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" htmlFor="agent-phone">
          <Input id="agent-phone" type="tel" value={value.phone} onChange={set("phone")} placeholder="0917 123 4567" className="h-9" />
        </Field>
        <Field label="Email" htmlFor="agent-email" note={emailNote}>
          <Input id="agent-email" type="email" value={value.email} onChange={set("email")} placeholder="name@example.com" className="h-9" />
        </Field>
      </div>

      {/* What kind of agent, and whose team */}
      <fieldset className="space-y-2">
        <legend className="text-[0.8125rem] font-medium text-ink">Type</legend>
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {(
            [
              ["SELLING", "Selling agent", "Sells lots to buyers"],
              ["LEAD", "Lead agent", "Heads a team of selling agents"],
            ] as const
          ).map(([role, name, note]) => (
            <label
              key={role}
              className={cn(
                "cursor-pointer rounded-md border px-3 py-2.5 transition-colors",
                value.role === role ? "border-ink bg-muted/60" : "border-border/80 hover:border-ink/40",
              )}
            >
              <input
                type="radio"
                name="agent-role"
                value={role}
                checked={value.role === role}
                onChange={() => onChange({ ...value, role, leadAgentId: role === "LEAD" ? "" : value.leadAgentId })}
                className="sr-only"
              />
              <span className="block text-[0.8125rem] font-medium text-ink">{name}</span>
              <span className="block text-[0.75rem] text-grey">{note}</span>
            </label>
          ))}
        </div>
        {lead && teamSize > 0 ? (
          <p className="text-[0.75rem] text-grey">
            {teamSize === 1 ? "One selling agent is" : `${teamSize} selling agents are`} on their team.
          </p>
        ) : null}
      </fieldset>

      {!lead ? (
        <Field label="Lead agent" htmlFor="agent-lead" note="Their lead earns an override on every sale they make.">
          <select
            id="agent-lead"
            value={value.leadAgentId}
            onChange={(e) => onChange({ ...value, leadAgentId: e.target.value })}
            className="h-9 w-full rounded-md border border-input bg-transparent px-2.5 text-[0.875rem] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">No lead (not on a team)</option>
            {places.leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      <fieldset className="space-y-2">
        <legend className="text-[0.8125rem] font-medium text-ink">Works in</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {places.projects.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-2 text-[0.875rem] text-ink">
              <input
                type="checkbox"
                checked={value.projectIds.includes(p.id)}
                onChange={() => toggleProject(p.id)}
                className="size-4 accent-ink"
              />
              {p.name}
            </label>
          ))}
        </div>
        <p className="text-[0.75rem] text-grey">They see and sell lots only in these subdivisions.</p>
      </fieldset>

      <Field
        label={lead ? "Override rate" : "Commission rate"}
        htmlFor="agent-rate"
        note={
          lead
            ? "Of the price, on each sale by their team. Leave empty for the standard lead rate."
            : "Of the price, on each sale they make. Leave empty for the standard rate."
        }
      >
        <div className="relative w-36">
          <Input
            id="agent-rate"
            value={value.commissionRate}
            onChange={set("commissionRate")}
            inputMode="decimal"
            placeholder="Standard"
            className="h-9 pr-7 tabular-nums"
          />
          <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[0.875rem] text-grey">
            %
          </span>
        </div>
      </Field>
    </>
  );
}

function Field({
  label,
  htmlFor,
  note,
  children,
}: {
  label: string;
  htmlFor: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children}
      {note ? <p className="text-[0.75rem] text-grey">{note}</p> : null}
    </div>
  );
}

function Message({ result }: { result: Result | null }) {
  if (!result) return null;
  return (
    <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-grey" : "text-cherry")}>
      {result.ok ? result.message : result.error}
    </p>
  );
}

export function LoginBadge({ agent }: { agent: Pick<AgentRow, "login" | "active"> }) {
  const state = !agent.active ? "Deactivated" : agent.login === "ACTIVE" ? "Can sign in" : "No login";
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem]">
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          state === "Can sign in" ? "bg-ink" : state === "No login" ? "border border-silver" : "bg-silver",
        )}
      />
      <span className={state === "Can sign in" ? "text-ink" : "text-grey"}>{state}</span>
    </span>
  );
}
