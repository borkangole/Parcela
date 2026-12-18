// Numbers for the admin dashboard. Everything is calculated from the records,
// never typed in: contract sales, cash collected, outstanding, past due.
import "server-only";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { planOrder } from "@/data/projects";
import { blocks, inquiries, lots } from "@/db/schema";
import { daysBetween } from "@/lib/dates";
import type { ProjectRef } from "@/lib/project";
import type { LotStatus } from "@/components/lots/lot-status";

export type { LotStatus };

/** "and l.project_id in (…)" for raw queries, or nothing when every subdivision is wanted. */
const inProjects = (ids?: string[]) =>
  ids ? sql`and l.project_id in (${sql.join(ids.length ? ids.map((id) => sql`${id}`) : [sql`null`], sql`, `)})` : sql``;

export async function getProjectLots(project: ProjectRef | null) {
  if (!project) return null;

  const rows = await db
    .select({ code: lots.code, status: lots.status, area: lots.area, block: blocks.name, notes: lots.notes })
    .from(lots)
    .leftJoin(blocks, eq(blocks.id, lots.blockId))
    .where(and(eq(lots.projectId, project.id), eq(lots.type, "SALEABLE")));

  // Plan order: Block 1, 2A, 2B, 3, 4, and A, B, C… within each block.
  const order = planOrder(project.plan);
  rows.sort((a, b) => (order.get(a.code) ?? 1e6) - (order.get(b.code) ?? 1e6) || a.code.localeCompare(b.code));

  const counts: Record<LotStatus, number> = { AVAILABLE: 0, RESERVED: 0, SOLD: 0, UNAVAILABLE: 0 };
  for (const r of rows) counts[r.status]++;

  return {
    project: { name: project.name, slug: project.slug },
    // Where the plan sits on the satellite map (set by the seed from the project's plan)
    placement: project.placement,
    lots: rows.map((r) => ({ ...r, area: Number(r.area) })),
    counts,
    total: rows.length,
  };
}

/**
 * Money, in pesos.
 * - contractSales: total price of every contract that isn't cancelled
 * - collected:     verified, non-voided payments on those contracts, plus what was kept on
 *                  forfeited ones (that money did come in, and stays with AAAC)
 * - outstanding:   still to be paid on the open contracts
 * - pastDue:       per contract, what was due before today minus what was paid (never below 0)
 * For the given subdivisions, or every one when projectIds is left out.
 */
export async function getLedger(projectIds?: string[]) {
  const inProject = inProjects(projectIds);
  const result = await db.execute<{
    contracts: string;
    contract_sales: string;
    scheduled: string;
    collected: string;
    kept: string;
    past_due: string;
    past_due_accounts: string;
  }>(sql`
    with open_contracts as (
      select c.id, c.total_price from contracts c join lots l on l.id = c.lot_id
      where c.status <> 'CANCELLED' ${inProject}
    ),
    paid as (
      select p.contract_id, sum(p.amount) as amount
      from payments p
      join open_contracts c on c.id = p.contract_id
      where p.verified_at is not null and p.voided_at is null
      group by p.contract_id
    ),
    due_so_far as (
      select i.contract_id, sum(i.amount_due) as amount
      from installments i
      join open_contracts c on c.id = i.contract_id
      where i.due_date < date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
      group by i.contract_id
    ),
    late as (
      select greatest(coalesce(d.amount, 0) - coalesce(p.amount, 0), 0) as amount
      from open_contracts c
      left join due_so_far d on d.contract_id = c.id
      left join paid p on p.contract_id = c.id
    )
    select
      (select count(*) from open_contracts)                       as contracts,
      (select coalesce(sum(total_price), 0) from open_contracts)  as contract_sales,
      (select coalesce(sum(i.amount_due), 0) from installments i
         join open_contracts c on c.id = i.contract_id)           as scheduled,
      (select coalesce(sum(amount), 0) from paid)                 as collected,
      (select coalesce(sum(p.amount), 0) from payments p
         join contracts c on c.id = p.contract_id join lots l on l.id = c.lot_id
         where c.forfeited and p.verified_at is not null and p.voided_at is null ${inProject}) as kept,
      (select coalesce(sum(amount), 0) from late)                 as past_due,
      (select count(*) from late where amount > 0)                as past_due_accounts
  `);
  const r = result.rows[0];
  const contractSales = Number(r.contract_sales);
  const scheduled = Number(r.scheduled);
  const collected = Number(r.collected);
  return {
    contracts: Number(r.contracts),
    contractSales,
    collected: collected + Number(r.kept),
    collectedOnSales: collected, // without the kept money, to compare with contract sales
    // Everything still to be paid on the schedules (price plus any interest), minus payments.
    outstanding: Math.max(scheduled - collected, 0),
    pastDue: Number(r.past_due),
    pastDueAccounts: Number(r.past_due_accounts),
  };
}

export type MonthPoint = { month: string; sales: number; contracts: number; collected: number; scheduled: number };

/**
 * The last 12 months (Philippine time), oldest first, every month present even when zero:
 * - sales / contracts: value and number of contracts signed that month (not cancelled)
 * - collected:         verified, non-voided payments received that month (kept ones too)
 * - scheduled:         installments that fell due that month
 * For the given subdivisions, or every one when projectIds is left out.
 */
export async function getMonthlyTrend(projectIds?: string[]): Promise<MonthPoint[]> {
  const inProject = inProjects(projectIds);
  const result = await db.execute<{
    month: string;
    sales: string;
    contracts: string;
    collected: string;
    scheduled: string;
  }>(sql`
    with months as (
      select generate_series(
        date_trunc('month', now() at time zone 'Asia/Manila') - interval '11 months',
        date_trunc('month', now() at time zone 'Asia/Manila'),
        interval '1 month'
      ) as m
    ),
    k as (
      select c.* from contracts c join lots l on l.id = c.lot_id
      where c.status <> 'CANCELLED' ${inProject}
    ),
    s as (
      select date_trunc('month', reserved_at at time zone 'Asia/Manila') as m, sum(total_price) as v, count(*) as n
      from k group by 1
    ),
    c as (
      select date_trunc('month', p.paid_at at time zone 'Asia/Manila') as m, sum(p.amount) as v
      from payments p join contracts c on c.id = p.contract_id join lots l on l.id = c.lot_id
      where (c.status <> 'CANCELLED' or c.forfeited) and p.verified_at is not null and p.voided_at is null ${inProject}
      group by 1
    ),
    d as (
      select date_trunc('month', i.due_date at time zone 'Asia/Manila') as m, sum(i.amount_due) as v
      from installments i join k on k.id = i.contract_id group by 1
    )
    select to_char(months.m, 'YYYY-MM') as month,
           coalesce(s.v, 0) as sales, coalesce(s.n, 0) as contracts,
           coalesce(c.v, 0) as collected, coalesce(d.v, 0) as scheduled
    from months
    left join s on s.m = months.m
    left join c on c.m = months.m
    left join d on d.m = months.m
    order by months.m
  `);
  return result.rows.map((r) => ({
    month: r.month,
    sales: Number(r.sales),
    contracts: Number(r.contracts),
    collected: Number(r.collected),
    scheduled: Number(r.scheduled),
  }));
}

/** Open inquiries whose follow-up day is today or already past. */
export async function getFollowUpsDue(today: string) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inquiries)
    .where(and(inArray(inquiries.status, ["NEW", "FOLLOWING_UP"]), lte(inquiries.followUpOn, today)));
  return row?.n ?? 0;
}

/** How many days before a reservation's hold ends we start reminding. */
export const REMIND_DAYS_BEFORE = 5;

export type EndingReservation = {
  id: string;
  contractNo: string;
  lot: string;
  site: string;
  buyer: string;
  phone: string | null;
  agent: string | null;
  until: string; // YYYY-MM-DD, the hold's last day
  daysLeft: number; // 0 = ends today, below 0 = lapsed
  firstDue: number; // centavos, the payment due when the hold ends
  firstDueName: string; // "first down payment", or "full payment" for a cash buyer
};

/**
 * Reservations ending within REMIND_DAYS_BEFORE days, or already lapsed, that haven't moved on
 * to the down payment. For the dashboard (given subdivisions, or all) or one agent's phone.
 */
export async function getEndingReservations(today: string, only: { projectIds?: string[]; agentId?: string } = {}) {
  const inProject = inProjects(only.projectIds);
  const byAgent = only.agentId ? sql`and c.agent_id = ${only.agentId}` : sql``;
  const result = await db.execute<{
    id: string;
    contract_no: string;
    lot: string;
    site: string;
    buyer: string;
    phone: string | null;
    agent: string | null;
    until: string;
    first_due: string | null;
    first_kind: string | null;
  }>(sql`
    select c.id, c.contract_no, l.code as lot, p.name as site, b.full_name as buyer, b.phone, a.full_name as agent,
      to_char(c.reservation_expires_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as until,
      (select i.amount_due from installments i where i.contract_id = c.id and i.kind <> 'RESERVATION'
        order by i.due_date, i.number limit 1) as first_due,
      (select i.kind from installments i where i.contract_id = c.id and i.kind <> 'RESERVATION'
        order by i.due_date, i.number limit 1) as first_kind
    from contracts c
    join lots l on l.id = c.lot_id
    join projects p on p.id = l.project_id
    join buyers b on b.id = c.buyer_id
    left join agents a on a.id = c.agent_id
    where c.status = 'RESERVED' ${inProject} ${byAgent}
      and c.reservation_expires_at < ((${today}::date + ${sql.raw(String(REMIND_DAYS_BEFORE + 1))})::timestamp at time zone 'Asia/Manila')
    order by c.reservation_expires_at
  `);
  return result.rows.map(
    (r): EndingReservation => ({
      id: r.id,
      contractNo: r.contract_no,
      lot: r.lot,
      site: r.site,
      buyer: r.buyer,
      phone: r.phone,
      agent: r.agent,
      until: r.until,
      daysLeft: daysBetween(today, r.until),
      firstDue: Math.round(Number(r.first_due ?? 0) * 100),
      firstDueName: r.first_kind === "DOWN_PAYMENT" ? "first down payment" : r.first_kind === "BALANCE" ? "full payment" : "first payment",
    }),
  );
}

export type AgentRank = { id: string; name: string; sales: number; value: number }; // value in centavos

/**
 * The monthly top 5: agents ranked by sales made (reserved) in a month, then by their value.
 * Cancelled sales don't count. This month and last month, plus the active agents with no sale
 * yet this month (given subdivisions, or all).
 */
export async function getTopAgents(today: string, projectIds?: string[]) {
  const inProject = inProjects(projectIds);
  const thisMonth = `${today.slice(0, 7)}-01`;
  const [y, m] = today.split("-").map(Number);
  const lastMonth = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  const manila = (day: string) => sql`(${day}::date)::timestamp at time zone 'Asia/Manila'`;

  const rank = async (from: string, to: string) => {
    const result = await db.execute<{ id: string; name: string; sales: number; value: string }>(sql`
      select a.id, a.full_name as name, count(*)::int as sales, sum(c.total_price) as value
      from contracts c
      join agents a on a.id = c.agent_id
      join lots l on l.id = c.lot_id
      where c.status <> 'CANCELLED' ${inProject}
        and c.reserved_at >= ${manila(from)} and c.reserved_at < ${manila(to)}
      group by a.id, a.full_name
      order by sales desc, value desc, a.full_name
      limit 5
    `);
    return result.rows.map((r): AgentRank => ({ id: r.id, name: r.name, sales: r.sales, value: Math.round(Number(r.value) * 100) }));
  };
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const [current, previous, quiet] = await Promise.all([
    rank(thisMonth, nextMonth),
    rank(lastMonth, thisMonth),
    db.execute<{ name: string }>(sql`
      select a.full_name as name from agents a
      where a.active and a.role = 'SELLING'
        and exists (select 1 from agent_projects ap join lots l on l.project_id = ap.project_id
                    where ap.agent_id = a.id ${inProject})
        and not exists (select 1 from contracts c where c.agent_id = a.id and c.status <> 'CANCELLED'
                        and c.reserved_at >= ${manila(thisMonth)})
      order by a.full_name
    `),
  ]);
  return { thisMonth: current, lastMonth: previous, quiet: quiet.rows.map((r) => r.name), monthStart: thisMonth, lastMonthStart: lastMonth };
}
