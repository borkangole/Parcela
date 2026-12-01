// Data for the History page: every change anyone made, newest first, with the record it was made to.
import "server-only";
import { aliasedTable, and, count, desc, eq, gte, ilike, inArray, isNotNull, lt, or, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  agents,
  auditLogs,
  buyers,
  commissionRules,
  commissions,
  contracts,
  events,
  inquiries,
  lots,
  projects,
  user,
} from "@/db/schema";
import { addDays, dayToDate } from "@/lib/dates";
import { HISTORY_PAGE_SIZE, type HistoryFilters, type HistoryKind } from "@/lib/history";

export type HistoryRecord = {
  kind: string; // "Contract", "Lot", "Buyer"…
  label: string; // "CP-2026-0004", "Lot 466-12", "Maria Santos"
  detail: string | null; // the buyer, the subdivision, the agent…
  href: string | null;
};

export type HistoryRow = {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  actor: string | null;
  actorRole: string | null;
  at: string; // ISO
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  record: HistoryRecord | null; // null when the record is gone
};

export type HistoryPage = {
  rows: HistoryRow[];
  total: number; // for the filters, with the kind applied
  counts: Record<HistoryKind | "all", number>; // per kind, with the other filters applied
  people: { id: string; name: string }[]; // everyone who has made a change
};

/** Which chip an entry falls under. Payments are logged on their contract, so the action decides. */
const kindOf = sql<string>`case
  when ${auditLogs.action} like 'payment.%' then 'payments'
  when ${auditLogs.action} like 'contract.%' then 'contracts'
  when ${auditLogs.entity} = 'lot' then 'lots'
  when ${auditLogs.entity} = 'inquiry' then 'inquiries'
  when ${auditLogs.entity} in ('commission', 'commission_rule') then 'commissions'
  when ${auditLogs.entity} in ('buyer', 'agent', 'user') then 'people'
  when ${auditLogs.entity} = 'event' then 'calendar'
  when ${auditLogs.entity} = 'project' then 'settings'
  else 'other' end`;

/** `%text%`, with the user's own % and _ taken literally. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** A search matches the words of the change, who made it, or the record it was made to. */
function searchCondition(q: string): SQL {
  const p = like(q);
  // Values only, so "status" doesn't match every entry that has a status key.
  const values = (col: typeof auditLogs.after | typeof auditLogs.before) => sql`jsonb_path_query_array(coalesce(${col}, '{}'::jsonb), 'strict $.*')::text`;
  const byEntity = (entity: string, ids: SQL) => and(eq(auditLogs.entity, entity), sql`${auditLogs.entityId} in (${ids})`)!;
  return or(
    ilike(values(auditLogs.after), p),
    ilike(values(auditLogs.before), p),
    ilike(user.name, p),
    byEntity(
      "contract",
      sql`select c.id from ${contracts} c join ${lots} l on l.id = c.lot_id join ${buyers} b on b.id = c.buyer_id
          where c.contract_no ilike ${p} or l.code ilike ${p} or b.full_name ilike ${p}`,
    ),
    byEntity("lot", sql`select id from ${lots} where code ilike ${p}`),
    byEntity("inquiry", sql`select id from ${inquiries} where client_name ilike ${p}`),
    byEntity("buyer", sql`select id from ${buyers} where full_name ilike ${p}`),
    byEntity("agent", sql`select id from ${agents} where full_name ilike ${p}`),
    byEntity("user", sql`select id from ${user} where name ilike ${p} or email ilike ${p}`),
    byEntity("event", sql`select id from ${events} where title ilike ${p}`),
    byEntity(
      "commission",
      sql`select m.id from ${commissions} m join ${contracts} c on c.id = m.contract_id join ${agents} a on a.id = m.agent_id
          where c.contract_no ilike ${p} or a.full_name ilike ${p}`,
    ),
  )!;
}

export async function getHistory(f: HistoryFilters): Promise<HistoryPage> {
  const base: SQL[] = [];
  if (f.who) base.push(eq(auditLogs.actorId, f.who));
  if (f.from) base.push(gte(auditLogs.createdAt, dayToDate(f.from)));
  if (f.to) base.push(lt(auditLogs.createdAt, dayToDate(addDays(f.to, 1))));
  if (f.q) base.push(searchCondition(f.q));
  const withKind = f.kind ? [...base, sql`${kindOf} = ${f.kind}`] : base;

  const [byKind, rows, people] = await Promise.all([
    db
      .select({ kind: kindOf, n: count() })
      .from(auditLogs)
      .leftJoin(user, eq(user.id, auditLogs.actorId))
      .where(and(...base))
      .groupBy(kindOf),
    db
      .select({
        id: auditLogs.id,
        entity: auditLogs.entity,
        entityId: auditLogs.entityId,
        action: auditLogs.action,
        actor: user.name,
        actorRole: user.role,
        at: auditLogs.createdAt,
        before: auditLogs.before,
        after: auditLogs.after,
      })
      .from(auditLogs)
      .leftJoin(user, eq(user.id, auditLogs.actorId))
      .where(and(...withKind))
      // Entries saved together share a moment; the id keeps their order steady between pages.
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(HISTORY_PAGE_SIZE)
      .offset((f.page - 1) * HISTORY_PAGE_SIZE),
    db
      .selectDistinct({ id: user.id, name: user.name })
      .from(auditLogs)
      .innerJoin(user, eq(user.id, auditLogs.actorId))
      .where(isNotNull(auditLogs.actorId))
      .orderBy(user.name),
  ]);

  const counts = { all: 0 } as HistoryPage["counts"];
  for (const r of byKind) {
    counts[r.kind as HistoryKind] = r.n;
    counts.all += r.n;
  }
  const total = f.kind ? (counts[f.kind] ?? 0) : counts.all;
  const records = await getRecords(rows);

  return {
    rows: rows.map((r) => ({
      ...r,
      at: r.at.toISOString(),
      before: (r.before as Record<string, unknown> | null) ?? null,
      after: (r.after as Record<string, unknown> | null) ?? null,
      record: records.get(`${r.entity}:${r.entityId}`) ?? null,
    })),
    total,
    counts,
    people,
  };
}

/** What each entry was made to, looked up in one query per kind of record. */
async function getRecords(rows: { entity: string; entityId: string }[]): Promise<Map<string, HistoryRecord>> {
  const ids = (entity: string) => [...new Set(rows.filter((r) => r.entity === entity).map((r) => r.entityId))];
  const out = new Map<string, HistoryRecord>();
  const put = (entity: string, id: string, record: HistoryRecord) => out.set(`${entity}:${id}`, record);
  const target = aliasedTable(user, "target");

  const want = {
    contract: ids("contract"),
    lot: ids("lot"),
    inquiry: ids("inquiry"),
    buyer: ids("buyer"),
    agent: ids("agent"),
    user: ids("user"),
    commission: ids("commission"),
    rule: ids("commission_rule"),
    event: ids("event"),
    project: ids("project"),
  };
  const when = <T>(list: string[], run: () => Promise<T[]>) => (list.length ? run() : Promise.resolve([] as T[]));

  const [cs, ls, qs, bs, as, us, ms, rs, es, ps] = await Promise.all([
    when(want.contract, () =>
      db
        .select({ id: contracts.id, no: contracts.contractNo, lot: lots.code, buyer: buyers.fullName })
        .from(contracts)
        .innerJoin(lots, eq(lots.id, contracts.lotId))
        .innerJoin(buyers, eq(buyers.id, contracts.buyerId))
        .where(inArray(contracts.id, want.contract)),
    ),
    when(want.lot, () =>
      db
        .select({ id: lots.id, code: lots.code, site: projects.name })
        .from(lots)
        .innerJoin(projects, eq(projects.id, lots.projectId))
        .where(inArray(lots.id, want.lot)),
    ),
    when(want.inquiry, () =>
      db
        .select({ id: inquiries.id, name: inquiries.clientName, agent: agents.fullName })
        .from(inquiries)
        .innerJoin(agents, eq(agents.id, inquiries.agentId))
        .where(inArray(inquiries.id, want.inquiry)),
    ),
    when(want.buyer, () => db.select({ id: buyers.id, name: buyers.fullName }).from(buyers).where(inArray(buyers.id, want.buyer))),
    when(want.agent, () => db.select({ id: agents.id, name: agents.fullName }).from(agents).where(inArray(agents.id, want.agent))),
    when(want.user, () =>
      db.select({ id: target.id, name: target.name, email: target.email }).from(target).where(inArray(target.id, want.user)),
    ),
    when(want.commission, () =>
      db
        .select({ id: commissions.id, no: contracts.contractNo, agent: agents.fullName })
        .from(commissions)
        .innerJoin(contracts, eq(contracts.id, commissions.contractId))
        .innerJoin(agents, eq(agents.id, commissions.agentId))
        .where(inArray(commissions.id, want.commission)),
    ),
    when(want.rule, () =>
      db.select({ id: commissionRules.id, name: commissionRules.name }).from(commissionRules).where(inArray(commissionRules.id, want.rule)),
    ),
    when(want.event, () =>
      db.select({ id: events.id, title: events.title, day: events.day }).from(events).where(inArray(events.id, want.event)),
    ),
    when(want.project, () => db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, want.project))),
  ]);

  for (const c of cs) put("contract", c.id, { kind: "Contract", label: c.no, detail: `${c.buyer} · Lot ${c.lot}`, href: `/contracts/${c.id}` });
  for (const l of ls)
    put("lot", l.id, { kind: "Lot", label: `Lot ${l.code}`, detail: l.site, href: `/lots?lot=${encodeURIComponent(l.code)}` });
  for (const q of qs) put("inquiry", q.id, { kind: "Inquiry", label: q.name, detail: q.agent, href: `/inquiries?open=${q.id}` });
  for (const b of bs) put("buyer", b.id, { kind: "Buyer", label: b.name, detail: null, href: "/buyers" });
  for (const a of as) put("agent", a.id, { kind: "Agent", label: a.name, detail: null, href: "/agents" });
  for (const u of us) put("user", u.id, { kind: "Login", label: u.name, detail: u.email, href: "/users" });
  for (const m of ms) put("commission", m.id, { kind: "Commission", label: m.no, detail: m.agent, href: "/commissions" });
  for (const r of rs) put("commission_rule", r.id, { kind: "Commission rule", label: r.name, detail: null, href: "/commissions" });
  for (const e of es)
    put("event", e.id, { kind: "Calendar", label: e.title, detail: null, href: `/calendar?month=${e.day.slice(0, 7)}` });
  for (const p of ps) put("project", p.id, { kind: "Subdivision", label: p.name, detail: null, href: "/settings" });
  return out;
}
