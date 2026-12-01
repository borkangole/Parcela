// The calendar: events people added, plus the dates the records already hold (payments due,
// reservations ending, follow-ups, commissions). One list, so the month view and the
// agent's agenda show exactly the same things.
import "server-only";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { agents, events, inquiries, lots, user } from "@/db/schema";
import { type CalendarItem, type EventData, sortItems } from "@/lib/calendar";
import { formatPesoExact } from "@/lib/format";
import { getCommissions } from "@/lib/queries/commissions";
import { getContracts } from "@/lib/queries/contracts";

const peso = (c: number) => formatPesoExact(c / 100);

/**
 * Everything between two days (inclusive). With `agentId`, only what that agent should see:
 * their own follow-ups, their buyers' dates, their commissions, events assigned to them or
 * added by them, and events for everyone. `forAgentApp` makes links point at the phone pages.
 */
export async function getCalendarItems(opts: {
  from: string;
  to: string;
  today: string;
  agentId?: string;
  userId?: string;
  forAgentApp?: boolean;
  /** Only these subdivisions' payments and commissions; all of them when left out. */
  projectIds?: string[];
}): Promise<CalendarItem[]> {
  const { from, to, today, agentId } = opts;
  const inRange = (d: string | null | undefined): d is string => !!d && d >= from && d <= to;
  const items: CalendarItem[] = [];

  const [contracts, commissions, followUps, evs] = await Promise.all([
    getContracts({ projectIds: opts.projectIds }),
    getCommissions({ ...(agentId ? { agentId } : {}), projectIds: opts.projectIds }),
    db
      .select({
        id: inquiries.id,
        clientName: inquiries.clientName,
        followUpOn: inquiries.followUpOn,
        agentId: inquiries.agentId,
        agentName: agents.fullName,
        lotCode: lots.code,
      })
      .from(inquiries)
      .innerJoin(agents, eq(agents.id, inquiries.agentId))
      .leftJoin(lots, eq(lots.id, inquiries.lotId))
      .where(
        and(
          inArray(inquiries.status, ["NEW", "FOLLOWING_UP"]),
          gte(inquiries.followUpOn, from),
          lte(inquiries.followUpOn, to),
          agentId ? eq(inquiries.agentId, agentId) : undefined,
        ),
      ),
    getEvents(from, to),
  ]);

  // Payments due and reservations ending, on open sales (an agent: their own sales only).
  for (const c of contracts) {
    if (c.status !== "RESERVED" && c.status !== "ACTIVE") continue;
    if (agentId && c.agentId !== agentId) continue;
    const href = opts.forAgentApp ? null : `/contracts/${c.id}`;
    for (const l of c.lines) {
      if (l.state === "PAID" || !inRange(l.dueOn)) continue;
      items.push({
        id: `due-${c.id}-${l.number}`,
        layer: "PAYMENT_DUE",
        day: l.dueOn,
        time: null,
        title: c.buyerName,
        detail: `${l.label} · ${peso(l.amount - l.paid)}${l.paid ? " left" : ""} · Lot ${c.lotCode}`,
        href,
        late: l.state === "LATE",
      });
    }
    if (c.status === "RESERVED" && inRange(c.reservationExpiresOn)) {
      items.push({
        id: `hold-${c.id}`,
        layer: "RESERVATION_ENDS",
        day: c.reservationExpiresOn,
        time: null,
        title: `Reservation ends: Lot ${c.lotCode}`,
        detail: `${c.buyerName} · ${c.contractNo}`,
        href,
        late: c.reservationExpiresOn < today,
      });
    }
  }

  for (const f of followUps) {
    items.push({
      id: `follow-${f.id}`,
      layer: "FOLLOW_UP",
      day: f.followUpOn!,
      time: null,
      title: `Follow up: ${f.clientName}`,
      detail: [agentId ? null : f.agentName, f.lotCode ? `Lot ${f.lotCode}` : null].filter(Boolean).join(" · ") || null,
      href: opts.forAgentApp ? `/agent?open=${f.id}` : `/inquiries?open=${f.id}`,
      late: f.followUpOn! < today,
    });
  }

  for (const c of commissions) {
    const href = opts.forAgentApp ? null : "/commissions";
    if (c.status === "ELIGIBLE" && inRange(c.eligibleOn)) {
      items.push({
        id: `com-${c.id}`,
        layer: "COMMISSION",
        day: c.eligibleOn,
        time: null,
        title: `Commission ready: ${agentId ? `Lot ${c.lotCode}` : c.agentName}`,
        detail: `${peso(c.amount)} · ${c.contractNo}`,
        href,
      });
    } else if (c.status === "PAID" && inRange(c.paidOn)) {
      items.push({
        id: `com-${c.id}`,
        layer: "COMMISSION",
        day: c.paidOn,
        time: null,
        title: `Commission paid: ${agentId ? `Lot ${c.lotCode}` : c.agentName}`,
        detail: `${peso(c.amount)}${c.reference ? ` · ${c.reference}` : ""}`,
        href,
        done: true,
      });
    }
  }

  for (const e of evs) {
    if (agentId && !(e.agentId === agentId || e.forEveryone || (opts.userId && e.createdById === opts.userId))) continue;
    const who = agentId ? null : e.forEveryone ? "Everyone" : e.agentName;
    items.push({
      id: `event-${e.id}`,
      layer: "EVENT",
      day: e.day,
      time: e.startTime,
      title: e.title,
      detail: [who, e.place, e.lotCode ? `Lot ${e.lotCode}` : null].filter(Boolean).join(" · ") || null,
      href: null,
      done: e.cancelled,
      event: e,
    });
  }

  return sortItems(items);
}

async function getEvents(from: string, to: string): Promise<EventData[]> {
  const creator = alias(user, "creator");
  const rows = await db
    .select({
      e: events,
      agentName: agents.fullName,
      inquiryName: inquiries.clientName,
      lotCode: lots.code,
      createdBy: creator.name,
    })
    .from(events)
    .leftJoin(agents, eq(agents.id, events.agentId))
    .leftJoin(inquiries, eq(inquiries.id, events.inquiryId))
    .leftJoin(lots, eq(lots.id, events.lotId))
    .leftJoin(creator, eq(creator.id, events.createdById))
    .where(and(gte(events.day, from), lte(events.day, to)))
    .orderBy(asc(events.day), asc(events.startTime));

  return rows.map(({ e, ...r }) => ({
    id: e.id,
    kind: e.kind,
    title: e.title,
    day: e.day,
    startTime: e.startTime,
    endTime: e.endTime,
    place: e.place,
    notes: e.notes,
    agentId: e.agentId,
    agentName: r.agentName,
    forEveryone: e.forEveryone,
    inquiryId: e.inquiryId,
    inquiryName: r.inquiryName,
    lotId: e.lotId,
    lotCode: r.lotCode,
    cancelled: e.cancelledAt !== null,
    createdBy: r.createdBy,
    createdById: e.createdById,
  }));
}

/** Open inquiries to link an event to (an agent: their own). */
export async function getInquiryChoices(agentId?: string) {
  return db
    .select({ id: inquiries.id, clientName: inquiries.clientName, agentId: inquiries.agentId, lotId: inquiries.lotId })
    .from(inquiries)
    .where(and(inArray(inquiries.status, ["NEW", "FOLLOWING_UP"]), agentId ? eq(inquiries.agentId, agentId) : undefined))
    .orderBy(asc(inquiries.clientName));
}
