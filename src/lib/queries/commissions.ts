// Commissions: what each agent has earned, is owed, and has been paid.
import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { agents, commissions } from "@/db/schema";
import { amountNeeded, type CommissionStatus, type CommissionTrigger } from "@/lib/commissions";
import { defaultRule } from "@/lib/commission-sync";
import { DEFAULT_COMMISSION } from "@/data/terms";
import { dateToDay } from "@/lib/dates";
import { getContracts } from "@/lib/queries/contracts";
import type { ContractStatus } from "@/lib/contracts";

const cents = (s: string | null) => Math.round(Number(s ?? 0) * 100);

export type CommissionRule = {
  id: string;
  rate: number; // the selling agent's %
  leadRate: number; // the lead agent's override %
  trigger: CommissionTrigger;
  triggerPercent: number | null;
};

export async function getCommissionRule(): Promise<CommissionRule> {
  const r = await defaultRule();
  return {
    id: r.id,
    rate: Number(r.rate),
    leadRate: Number(r.leadRate ?? DEFAULT_COMMISSION.leadRate),
    trigger: r.trigger,
    triggerPercent: r.triggerPercent === null ? null : Number(r.triggerPercent),
  };
}

export type CommissionRow = {
  id: string;
  status: CommissionStatus;
  amount: number; // centavos
  rate: number; // %
  ownRate: boolean; // the agent's own rate, not the standard one
  /** SELLING = made the sale; LEAD = the lead agent's override on a team member's sale. */
  role: "SELLING" | "LEAD";
  agentId: string;
  agentName: string;
  /** Who made the sale: the same agent for a selling commission, the team member for a lead's. */
  sellerName: string | null;
  contractId: string;
  contractNo: string;
  contractStatus: ContractStatus;
  buyerName: string;
  lotCode: string;
  price: number;
  /** Verified so far, and what's needed for the commission to be earned (centavos). */
  paid: number;
  needed: number;
  reservedOn: string;
  eligibleOn: string | null;
  paidOn: string | null;
  reference: string | null;
};

export async function getCommissions(
  filter: { agentId?: string; contractId?: string; projectIds?: string[] } = {},
): Promise<CommissionRow[]> {
  const [rows, sales, rule] = await Promise.all([
    db
      .select({ c: commissions, agentName: agents.fullName })
      .from(commissions)
      .innerJoin(agents, eq(agents.id, commissions.agentId))
      .where(
        filter.contractId
          ? eq(commissions.contractId, filter.contractId)
          : filter.agentId
            ? eq(commissions.agentId, filter.agentId)
            : undefined,
      )
      .orderBy(desc(commissions.createdAt)),
    // Only this project's sales, when asked: a commission without its sale here is left out.
    getContracts({ projectIds: filter.projectIds }),
    getCommissionRule(),
  ]);
  const byId = new Map(sales.map((s) => [s.id, s]));

  return rows.flatMap(({ c, agentName }) => {
    const sale = byId.get(c.contractId);
    if (!sale) return [];
    return [
      {
        id: c.id,
        status: c.status,
        amount: cents(c.amount),
        rate: Number(c.rate),
        ownRate: c.ruleId === null,
        role: c.role,
        agentId: c.agentId,
        agentName,
        sellerName: sale.agentName ?? null,
        contractId: c.contractId,
        contractNo: sale.contractNo,
        contractStatus: sale.status,
        buyerName: sale.buyerName,
        lotCode: sale.lotCode,
        price: sale.price,
        paid: sale.paid,
        needed: amountNeeded(rule, sale),
        reservedOn: sale.reservedOn,
        eligibleOn: c.eligibleAt ? dateToDay(c.eligibleAt) : null,
        paidOn: c.paidAt ? dateToDay(c.paidAt) : null,
        reference: c.paymentReference,
      },
    ];
  });
}
