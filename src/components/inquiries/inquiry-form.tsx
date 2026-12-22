"use client";

// The inquiry form, used by admins on the Inquiries page and by agents on their phones.
// Big touch targets, native pickers, and quick buttons for the follow-up day.
import { Map as MapIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { type InquiryResult, saveInquiry } from "@/actions/inquiries";
import { LotMapPicker } from "@/components/inquiries/lot-map-picker";
import { STATUS_LABEL } from "@/components/lots/lot-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addDays, formatDay } from "@/lib/dates";
import {
  INQUIRY_SOURCE_LABEL,
  INQUIRY_SOURCES,
  INQUIRY_STATUS_LABEL,
  type InquirySource,
  type InquiryStatus,
  MANUAL_STATUSES,
} from "@/lib/inquiries";
import type { AgentOption, InquiryRow, LotOption } from "@/lib/queries/inquiries";
import { cn } from "@/lib/utils";

export function InquiryForm({
  inquiry,
  defaultLotId,
  lots,
  agents,
  today,
  onSaved,
}: {
  /** Absent = a new inquiry. */
  inquiry?: InquiryRow;
  /** For a new inquiry started from a lot. */
  defaultLotId?: string;
  lots: LotOption[];
  /** Given only to admins, who choose the agent. */
  agents?: AgentOption[];
  today: string;
  onSaved: (r: Extract<InquiryResult, { ok: true }>) => void;
}) {
  const editing = Boolean(inquiry);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [clientName, setClientName] = useState(inquiry?.clientName ?? "");
  const [phone, setPhone] = useState(inquiry?.phone ?? "");
  const [lotId, setLotId] = useState(inquiry?.lotId ?? defaultLotId ?? "");
  const [source, setSource] = useState<InquirySource | "">(inquiry?.source ?? "");
  const [followUpOn, setFollowUpOn] = useState(inquiry ? (inquiry.followUpOn ?? "") : addDays(today, 1));
  const [status, setStatus] = useState<InquiryStatus>(inquiry?.status ?? "NEW");
  const [agentId, setAgentId] = useState(inquiry?.agentId ?? "");
  const [note, setNote] = useState("");
  // The map opens by itself on a new inquiry with no lot yet.
  const [showMap, setShowMap] = useState(!inquiry && !defaultLotId);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await saveInquiry({
        id: inquiry?.id,
        clientName,
        phone,
        lotId,
        source,
        followUpOn: status === "LOST" ? "" : followUpOn,
        status: editing ? status : undefined,
        note,
        agentId: agents ? agentId : undefined,
      });
      if (!r.ok) return setError(r.error);
      setNote("");
      onSaved(r);
    });
  }

  // Only agents who work in the picked lot's subdivision.
  const pickedSite = lots.find((l) => l.id === lotId)?.site ?? null;

  // Lots to offer: available ones, plus the one already picked (whatever its status).
  // Admins see every lot, with its status.
  const pickable = lots.filter((l) => agents || l.status === "AVAILABLE" || l.id === inquiry?.lotId);
  // Grouped by block, and by project when there's more than one.
  const manyProjects = new Set(lots.map((l) => l.project)).size > 1;
  const byBlock = new Map<string, LotOption[]>();
  for (const l of pickable) {
    const key = `${manyProjects ? `${l.project} · ` : ""}Block ${l.block ?? "Other"}`;
    byBlock.set(key, [...(byBlock.get(key) ?? []), l]);
  }

  // [day, label] pairs for the quick buttons.
  const quick: [string, string][] = [
    [today, "Today"],
    [addDays(today, 1), "Tomorrow"],
    [addDays(today, 3), "In 3 days"],
    [addDays(today, 7), "Next week"],
  ];

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client's name" htmlFor="inq-name">
          <Input
            id="inq-name"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            autoComplete="off"
            autoFocus={!editing}
            required
            className="h-10"
          />
        </Field>
        <Field label="Phone" htmlFor="inq-phone">
          <Input
            id="inq-phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0917 123 4567"
            autoComplete="off"
            className="h-10"
          />
        </Field>
      </div>

      <Field label="Lot they're interested in" htmlFor="inq-lot">
        <select
          id="inq-lot"
          value={lotId}
          onChange={(e) => setLotId(e.target.value)}
          className="h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        >
          <option value="">Not decided yet</option>
          {[...byBlock.entries()].map(([block, ls]) => (
            <optgroup key={block} label={block}>
              {ls.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code}
                  {l.status !== "AVAILABLE" ? ` (${STATUS_LABEL[l.status]})` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          type="button"
          aria-expanded={showMap}
          onClick={() => setShowMap((v) => !v)}
          className="flex items-center gap-1.5 rounded-sm text-[0.8125rem] font-medium text-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
        >
          <MapIcon />
          {showMap ? "Hide the map" : "Pick it on the map"}
        </button>
        {showMap ? (
          <LotMapPicker
            // Every lot, so sold and reserved ones show as such; only pickable ones can be picked.
            lots={lots}
            value={lotId}
            onPick={setLotId}
            // Agents (no agent list) offer only available lots; the office can note any.
            canPick={(l) => Boolean(agents) || l.status === "AVAILABLE" || l.id === inquiry?.lotId}
          />
        ) : null}
      </Field>

      {editing ? (
        <div className="space-y-2">
          <p className="text-[0.8125rem] font-medium text-ink">Status</p>
          {inquiry?.status === "RESERVED" ? (
            <p className="text-[0.8125rem] text-grey">Reserved a lot. The status now follows their contract.</p>
          ) : (
            <Choices
              label="Status"
              options={MANUAL_STATUSES.map((s) => [s, INQUIRY_STATUS_LABEL[s]])}
              value={status}
              onChange={(v) => setStatus(v as InquiryStatus)}
            />
          )}
        </div>
      ) : null}

      {status !== "LOST" ? (
        <div className="space-y-2">
          <label htmlFor="inq-follow" className="block text-[0.8125rem] font-medium text-ink">
            Follow up on
          </label>
          <Choices
            label="Follow up on"
            options={[...quick, ["", "No date"]]}
            value={quick.some(([d]) => d === followUpOn) || followUpOn === "" ? followUpOn : "custom"}
            onChange={setFollowUpOn}
          />
          <div className="flex items-center gap-3">
            <Input
              id="inq-follow"
              type="date"
              value={followUpOn}
              min={editing ? undefined : today}
              onChange={(e) => setFollowUpOn(e.target.value)}
              className="h-10 w-auto"
            />
            {followUpOn ? <span className="text-[0.8125rem] text-grey">{formatDay(followUpOn)}</span> : null}
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <p className="text-[0.8125rem] font-medium text-ink">
          Where they heard about it <span className="font-normal text-grey">(optional)</span>
        </p>
        <Choices
          label="Source"
          options={INQUIRY_SOURCES.map((s) => [s, INQUIRY_SOURCE_LABEL[s]])}
          value={source}
          onChange={(v) => setSource((v === source ? "" : v) as InquirySource | "")}
        />
      </div>

      {agents ? (
        <Field label="Agent" htmlFor="inq-agent">
          <select
            id="inq-agent"
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            required
            className="h-10 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
          >
            <option value="" disabled>
              Pick an agent
            </option>
            {agents
              .filter((a) => !pickedSite || a.sites.includes(pickedSite) || a.id === agentId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {pickedSite && !a.sites.includes(pickedSite) ? " (not in this subdivision)" : ""}
                </option>
              ))}
            {inquiry && !agents.some((a) => a.id === inquiry.agentId) ? (
              <option value={inquiry.agentId}>{inquiry.agentName} (deactivated)</option>
            ) : null}
          </select>
        </Field>
      ) : null}

      <Field label={editing ? "What happened?" : "Notes"} htmlFor="inq-note">
        <Textarea
          id="inq-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={1000}
          placeholder={
            editing ? "e.g. Called, will visit the site on Saturday with his wife" : "e.g. Wants a corner lot near the road"
          }
        />
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending} className="h-10 px-5">
          {pending ? "Saving…" : editing ? "Save" : "Add inquiry"}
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

/** A row of toggle buttons, easy to hit with a thumb. */
function Choices({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, text]) => (
        <button
          key={v || "none"}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-9 rounded-md border px-3 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === v ? "border-ink bg-ink text-white" : "border-border/80 text-ink hover:border-silver hover:bg-muted/50",
          )}
        >
          {text}
        </button>
      ))}
    </div>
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
