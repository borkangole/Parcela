// Numbers for the admin dashboard. Everything is calculated from the records,
// never typed in: contract sales, cash collected, outstanding, past due.
import "server-only";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { planOrder } from "@/data/projects";
import { blocks, inquiries, lots } from "@/db/schema";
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
 * - collected:     verified, non-voided payments on those contracts
 * - outstanding:   contractSales - collected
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
    collected,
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
 * - collected:         verified, non-voided payments received that month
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
      from payments p join k on k.id = p.contract_id
      where p.verified_at is not null and p.voided_at is null group by 1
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

/** Reservations whose hold date has passed without the contract moving on (given subdivisions, or all). */
export async function getLapsedReservations(today: string, projectIds?: string[]) {
  const inProject = inProjects(projectIds);
  const result = await db.execute<{ id: string; contract_no: string; lot: string; buyer: string; until: Date }>(sql`
    select c.id, c.contract_no, l.code as lot, b.full_name as buyer, c.reservation_expires_at as until
    from contracts c
    join lots l on l.id = c.lot_id
    join buyers b on b.id = c.buyer_id
    where c.status = 'RESERVED' ${inProject}
      and c.reservation_expires_at < (${today}::date)::timestamp at time zone 'Asia/Manila'
    order by c.reservation_expires_at
  `);
  return result.rows.map((r) => ({ ...r, until: new Date(r.until) }));
}
