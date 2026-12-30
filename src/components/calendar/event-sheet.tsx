"use client";

// Add or change a calendar event (a site visit, a signing, a meeting). Used by the admin
// calendar and the agent's phone. Slides in from the right, or up from the bottom on a phone.
import { useRef, useState, useTransition } from "react";
import { cancelEvent, type EventResult, saveEvent } from "@/actions/calendar";
import { Field, Select } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { EVENT_KIND_LABEL, EVENT_KINDS, type EventData, type EventKind } from "@/lib/calendar";
import { formatDayWithYear } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type InquiryChoice = { id: string; clientName: string; agentId: string; lotId: string | null };
export type Choice = { id: string; label: string };

export function EventSheet({
  open,
  event,
  day,
  agents,
  inquiries,
  lots,
  canEdit,
  side = "right",
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The event to change, or null to add one. */
  event: EventData | null;
  /** The day a new event starts on. */
  day: string;
  /** Admins pick whose event it is; agents don't get this (it's always theirs). */
  agents?: Choice[];
  inquiries: InquiryChoice[];
  lots: Choice[];
  canEdit: boolean;
  side?: "right" | "bottom";
  onClose: () => void;
  onSaved: (r: EventResult) => void;
}) {
  const heading = useRef<HTMLElement>(null);
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={side}
        initialFocus={heading}
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
        className={cn(
          "gap-0 overflow-y-auto p-0",
          side === "right" ? "data-[side=right]:w-full data-[side=right]:sm:max-w-[30rem]" : "max-h-[92dvh] rounded-t-2xl",
        )}
      >
        <header ref={heading} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
          <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
            {event ? EVENT_KIND_LABEL[event.kind] : "New event"}
          </p>
          <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
            {event ? event.title : "Add to the calendar"}
          </SheetTitle>
          <SheetDescription className="mt-2 text-[0.875rem] text-grey">
            {event
              ? event.cancelled
                ? "Cancelled. It stays on the calendar, crossed out."
                : `${formatDayWithYear(event.day)}${event.createdBy ? ` · added by ${event.createdBy}` : ""}`
              : "A site visit, a signing, a meeting: anything with a date."}
          </SheetDescription>
        </header>
        {open ? (
          // Keyed so the form starts fresh for each event and each new one.
          <EventForm
            key={event?.id ?? `new-${day}`}
            event={event}
            day={day}
            agents={agents}
            inquiries={inquiries}
            lots={lots}
            canEdit={canEdit && !event?.cancelled}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function EventForm({
  event,
  day,
  agents,
  inquiries,
  lots,
  canEdit,
  onClose,
  onSaved,
}: {
  event: EventData | null;
  day: string;
  agents?: Choice[];
  inquiries: InquiryChoice[];
  lots: Choice[];
  canEdit: boolean;
  onClose: () => void;
  onSaved: (r: EventResult) => void;
}) {
  const [kind, setKind] = useState<EventKind>(event?.kind ?? "SITE_VISIT");
  const [title, setTitle] = useState(event?.title ?? "");
  const [titleTouched, setTitleTouched] = useState(Boolean(event));
  const [date, setDate] = useState(event?.day ?? day);
  const [startTime, setStartTime] = useState(event?.startTime ?? "");
  const [endTime, setEndTime] = useState(event?.endTime ?? "");
  const [place, setPlace] = useState(event?.place ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const [who, setWho] = useState(event ? (event.forEveryone ? "EVERYONE" : (event.agentId ?? "")) : "");
  const [inquiryId, setInquiryId] = useState(event?.inquiryId ?? "");
  const [lotId, setLotId] = useState(event?.lotId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [confirmCancel, setConfirmCancel] = useState(false);

  // A linked client was cancelled or closed since: keep showing their name.
  const inquiryOptions =
    event?.inquiryId && !inquiries.some((i) => i.id === event.inquiryId)
      ? [...inquiries, { id: event.inquiryId, clientName: event.inquiryName ?? "Client", agentId: event.agentId ?? "", lotId: null }]
      : inquiries;

  // Suggest a title from the kind and the client, until the person types their own.
  function suggest(nextKind: EventKind, nextInquiry: string) {
    if (titleTouched) return;
    const client = inquiryOptions.find((i) => i.id === nextInquiry)?.clientName;
    setTitle(client ? `${EVENT_KIND_LABEL[nextKind]}: ${client}` : "");
  }

  function pickInquiry(id: string) {
    setInquiryId(id);
    const inq = inquiryOptions.find((i) => i.id === id);
    if (inq) {
      if (agents) setWho(inq.agentId);
      if (inq.lotId && !lotId) setLotId(inq.lotId);
    }
    suggest(kind, id);
  }

  const disabled = !canEdit || pending;

  return (
    <form
      className="space-y-5 px-6 py-6"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveEvent({
            id: event?.id,
            kind,
            title,
            day: date,
            startTime,
            endTime,
            place,
            notes,
            agentId: who === "EVERYONE" ? "" : who,
            forEveryone: who === "EVERYONE",
            inquiryId,
            lotId,
          });
          if (!r.ok) return setError(r.error);
          onSaved(r);
        });
      }}
    >
      <fieldset disabled={disabled} className="space-y-5">
        <Field label="What" htmlFor="ev-kind">
          <div role="group" aria-label="Kind of event" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" id="ev-kind">
            {EVENT_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  suggest(k, inquiryId);
                }}
                className={cn(
                  "h-9 rounded-md border text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                  kind === k ? "border-ink bg-ink text-white" : "border-border/80 text-ink hover:border-silver",
                )}
              >
                {EVENT_KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Client" htmlFor="ev-inquiry" note="Optional. Links the event to their inquiry.">
          <Select id="ev-inquiry" value={inquiryId} onChange={(e) => pickInquiry(e.target.value)}>
            <option value="">No client</option>
            {inquiryOptions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.clientName}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Title" htmlFor="ev-title">
          <Input
            id="ev-title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleTouched(true);
            }}
            placeholder="e.g. Site visit: Reyes family"
            className="h-10"
          />
        </Field>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-[1fr_7rem_7rem]">
          <Field label="Day" htmlFor="ev-day">
            <Input id="ev-day" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
          </Field>
          <Field label="From" htmlFor="ev-start">
            <Input id="ev-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-10" />
          </Field>
          <Field label="To" htmlFor="ev-end">
            <Input id="ev-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-10" />
          </Field>
        </div>
        <p className="-mt-3 text-[0.75rem] text-grey">Leave the times empty for an all-day event.</p>

        {agents ? (
          <Field label="For" htmlFor="ev-who" note="Agents see their own events and events for everyone.">
            <Select id="ev-who" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">The office only</option>
              <option value="EVERYONE">Everyone</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Where" htmlFor="ev-place">
            <Input
              id="ev-place"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              placeholder={kind === "SITE_VISIT" ? "Costa Preciosa" : "e.g. AAA Realty office"}
              className="h-10"
            />
          </Field>
          <Field label="Lot" htmlFor="ev-lot">
            <Select id="ev-lot" value={lotId} onChange={(e) => setLotId(e.target.value)}>
              <option value="">No lot</option>
              {lots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Notes" htmlFor="ev-notes">
          <Textarea id="ev-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
        </Field>
      </fieldset>

      {error ? <p className="text-[0.8125rem] text-cherry">{error}</p> : null}

      {canEdit ? (
        <div className="flex flex-col-reverse gap-2 border-t border-border/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
          {event ? (
            confirmCancel ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await cancelEvent({ id: event.id });
                      if (!r.ok) return setError(r.error);
                      onSaved(r);
                    })
                  }
                >
                  Yes, cancel it
                </Button>
                <Button type="button" variant="ghost" onClick={() => setConfirmCancel(false)} disabled={pending}>
                  Keep it
                </Button>
              </div>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setConfirmCancel(true)} disabled={pending}>
                Cancel event
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2 sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Close
            </Button>
            <Button type="submit" disabled={pending || title.trim().length < 2 || !date}>
              {pending ? "Saving…" : event ? "Save" : "Add event"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end border-t border-border/80 pt-5">
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </form>
  );
}
