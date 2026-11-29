"use server";

// Adding, changing and cancelling calendar events. Admins can do it for anyone; an agent
// only for themselves, and only on events they added.
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, events, inquiries } from "@/db/schema";
import { EVENT_KINDS } from "@/lib/calendar";
import { can } from "@/lib/permissions";
import { getAgentForUser } from "@/lib/queries/inquiries";
import { requirePermission } from "@/lib/session";

export type EventResult = { ok: true; message: string; id: string } | { ok: false; error: string };

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null);
const time = z
  .string()
  .trim()
  .transform((s) => s || null)
  .refine((s) => s === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(s), "Enter the time like 14:30.");

const Event = z
  .object({
    id: z.string().optional(),
    kind: z.enum(EVENT_KINDS),
    title: z.string().trim().min(2, "Give the event a title.").max(120),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the day."),
    startTime: time,
    endTime: time,
    place: optional(200),
    notes: optional(1000),
    agentId: optional(60),
    forEveryone: z.boolean().default(false),
    inquiryId: optional(60),
    lotId: optional(60),
  })
  .refine((e) => !e.endTime || e.startTime, { message: "Add a start time, or clear the end time." })
  .refine((e) => !e.endTime || !e.startTime || e.endTime > e.startTime, { message: "The end time must be after the start." });

function refresh() {
  for (const p of ["/calendar", "/agent/calendar", "/dashboard"]) revalidatePath(p);
}

export async function saveEvent(raw: unknown): Promise<EventResult> {
  const user = await requirePermission({ event: ["manage"] });
  const parsed = Event.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const d = parsed.data;
  const isAdmin = can(user.role, { agent: ["manage"] });

  // An agent's events are always their own.
  if (!isAdmin) {
    const me = await getAgentForUser(user.id);
    if (!me || !me.active) return { ok: false, error: "Your login isn't linked to an active agent." };
    d.agentId = me.id;
    d.forEveryone = false;
  }
  if (d.forEveryone) d.agentId = null;

  // A linked client must be one this person may see; the event follows the client's agent.
  if (d.inquiryId) {
    const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, d.inquiryId));
    if (!inq || (!isAdmin && inq.agentId !== d.agentId)) return { ok: false, error: "That client isn't one of yours." };
    if (!d.lotId) d.lotId = inq.lotId;
  }

  const values = {
    kind: d.kind,
    title: d.title,
    day: d.day,
    startTime: d.startTime,
    endTime: d.endTime,
    place: d.place,
    notes: d.notes,
    agentId: d.agentId,
    forEveryone: d.forEveryone,
    inquiryId: d.inquiryId,
    lotId: d.lotId,
  };

  if (!d.id) {
    const [created] = await db.transaction(async (tx) => {
      const rows = await tx
        .insert(events)
        .values({ ...values, createdById: user.id })
        .returning({ id: events.id });
      await tx.insert(auditLogs).values({
        actorId: user.id,
        action: "event.created",
        entity: "event",
        entityId: rows[0].id,
        after: values,
      });
      return rows;
    });
    refresh();
    return { ok: true, id: created.id, message: "Added to the calendar." };
  }

  const [was] = await db.select().from(events).where(eq(events.id, d.id));
  if (!was) return { ok: false, error: "That event no longer exists." };
  if (!isAdmin && was.createdById !== user.id) return { ok: false, error: "Only the office can change this event." };
  if (was.cancelledAt) return { ok: false, error: "This event is cancelled." };

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of Object.keys(values) as (keyof typeof values)[]) {
    if (was[k] !== values[k]) {
      before[k] = was[k];
      after[k] = values[k];
    }
  }
  if (Object.keys(after).length === 0) return { ok: true, id: was.id, message: "Nothing changed." };

  await db.transaction(async (tx) => {
    await tx.update(events).set(values).where(eq(events.id, was.id));
    await tx.insert(auditLogs).values({ actorId: user.id, action: "event.updated", entity: "event", entityId: was.id, before, after });
  });
  refresh();
  return { ok: true, id: was.id, message: "Saved." };
}

export async function cancelEvent(raw: unknown): Promise<EventResult> {
  const user = await requirePermission({ event: ["manage"] });
  const parsed = z.object({ id: z.string().min(1) }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." };

  const [was] = await db.select().from(events).where(eq(events.id, parsed.data.id));
  if (!was) return { ok: false, error: "That event no longer exists." };
  if (!can(user.role, { agent: ["manage"] }) && was.createdById !== user.id) {
    return { ok: false, error: "Only the office can cancel this event." };
  }
  if (was.cancelledAt) return { ok: true, id: was.id, message: "Already cancelled." };

  await db.transaction(async (tx) => {
    await tx
      .update(events)
      .set({ cancelledAt: new Date() })
      .where(and(eq(events.id, was.id)));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "event.cancelled",
      entity: "event",
      entityId: was.id,
      before: { title: was.title, day: was.day },
    });
  });
  refresh();
  return { ok: true, id: was.id, message: "Event cancelled. It stays on the calendar, crossed out." };
}
