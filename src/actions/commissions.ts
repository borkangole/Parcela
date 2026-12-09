"use server";

// Paying agents their commission, and the company's standard commission rule.
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, commissionRules, commissions } from "@/db/schema";
import { COMMISSION_TRIGGERS } from "@/lib/commissions";
import { defaultRule, syncAllCommissions, syncCommission } from "@/lib/commission-sync";
import { dayToDate, todayInManila } from "@/lib/dates";
import { requirePermission } from "@/lib/session";

export type CommissionResult = { ok: true; message: string } | { ok: false; error: string };

function refresh() {
  for (const p of ["/commissions", "/agents", "/agent", "/dashboard"]) revalidatePath(p);
  revalidatePath("/contracts/[id]", "page");
}

// ─────────────────────────── Pay out ───────────────────────────

const Payout = z.object({
  ids: z.array(z.string().min(1)).min(1, "Pick at least one commission.").max(200),
  paidOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date it was paid.")
    .refine((d) => d <= todayInManila(), "The payout date can't be in the future."),
  reference: z
    .string()
    .trim()
    .min(2, "Enter the voucher, cheque or transfer reference.")
    .max(120),
});

export async function markCommissionsPaid(raw: unknown): Promise<CommissionResult> {
  const user = await requirePermission({ commission: ["manage"] });
  const parsed = Payout.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { ids, paidOn, reference } = parsed.data;

  const paid = await db.transaction(async (tx) => {
    // Only commissions that are ready; one that changed a moment ago is left alone.
    const rows = await tx
      .update(commissions)
      .set({ status: "PAID", paidAt: dayToDate(paidOn), paymentReference: reference })
      .where(and(inArray(commissions.id, ids), eq(commissions.status, "ELIGIBLE")))
      .returning({ id: commissions.id, amount: commissions.amount });
    if (rows.length) {
      await tx.insert(auditLogs).values(
        rows.map((r) => ({
          actorId: user.id,
          action: "commission.paid",
          entity: "commission",
          entityId: r.id,
          before: { status: "ELIGIBLE" },
          after: { status: "PAID", paidOn, reference, amount: r.amount },
        })),
      );
    }
    return rows;
  });

  refresh();
  if (paid.length === 0) return { ok: false, error: "None of those are ready to pay any more. Reload the page." };
  const skipped = ids.length - paid.length;
  return {
    ok: true,
    message:
      `${paid.length === 1 ? "Commission" : `${paid.length} commissions`} marked paid.` +
      (skipped ? ` ${skipped} skipped because they're no longer ready to pay.` : ""),
  };
}

/** For a payout recorded by mistake. The commission goes back to whatever it should be now. */
export async function undoCommissionPayout(raw: unknown): Promise<CommissionResult> {
  const user = await requirePermission({ commission: ["manage"] });
  const parsed = z.object({ id: z.string().min(1), reason: z.string().trim().min(5, "Say why it's undone.").max(500) }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { id, reason } = parsed.data;

  const [was] = await db.select().from(commissions).where(eq(commissions.id, id));
  if (!was) return { ok: false, error: "That commission no longer exists." };
  if (was.status !== "PAID") return { ok: true, message: "It isn't marked paid." };

  await db.transaction(async (tx) => {
    await tx
      .update(commissions)
      .set({ status: "PENDING", paidAt: null, paymentReference: null })
      .where(and(eq(commissions.id, id), eq(commissions.status, "PAID")));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "commission.payout_undone",
      entity: "commission",
      entityId: id,
      before: { status: "PAID", paidAt: was.paidAt, reference: was.paymentReference },
      after: { reason },
    });
    await syncCommission(tx, was.contractId, user.id);
  });
  refresh();
  return { ok: true, message: "Payout undone." };
}

// ─────────────────────────── The standard rule ───────────────────────────

const Rule = z
  .object({
    rate: z.coerce.number().min(0, "The rate can't be negative.").max(20, "That rate looks too high (over 20%)."),
    leadRate: z.coerce
      .number()
      .min(0, "The lead agent's rate can't be negative.")
      .max(20, "The lead agent's rate looks too high (over 20%)."),
    trigger: z.enum(COMMISSION_TRIGGERS),
    triggerPercent: z.coerce.number().min(1).max(100).nullable(),
  })
  .refine((r) => r.trigger !== "ON_PERCENT_PAID" || r.triggerPercent !== null, {
    message: "Enter how much of the price the buyer must have paid.",
  });

export async function updateCommissionRule(raw: unknown): Promise<CommissionResult> {
  const user = await requirePermission({ settings: ["manage"] });
  const parsed = Rule.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const next = {
    rate: parsed.data.rate.toFixed(2),
    leadRate: parsed.data.leadRate.toFixed(2),
    trigger: parsed.data.trigger,
    triggerPercent: parsed.data.trigger === "ON_PERCENT_PAID" ? parsed.data.triggerPercent!.toFixed(2) : null,
  };

  const rule = await defaultRule();
  const before = { rate: rule.rate, leadRate: rule.leadRate, trigger: rule.trigger, triggerPercent: rule.triggerPercent };
  if (
    before.rate === next.rate &&
    before.leadRate === next.leadRate &&
    before.trigger === next.trigger &&
    before.triggerPercent === next.triggerPercent
  ) {
    return { ok: true, message: "Nothing changed." };
  }
  await db.transaction(async (tx) => {
    await tx.update(commissionRules).set(next).where(eq(commissionRules.id, rule.id));
    await tx.insert(auditLogs).values({
      actorId: user.id,
      action: "commission_rule.updated",
      entity: "commission_rule",
      entityId: rule.id,
      before,
      after: next,
    });
  });
  // When-it's-earned applies to every unpaid commission, so bring them up to date.
  const whenChanged = before.trigger !== next.trigger || before.triggerPercent !== next.triggerPercent;
  if (whenChanged) await syncAllCommissions(user.id);
  refresh();
  const notes = [
    before.rate !== next.rate || before.leadRate !== next.leadRate ? "New rates apply to sales made from now on." : "",
    whenChanged ? "Unpaid commissions were checked against the new condition." : "",
  ];
  return { ok: true, message: ["Saved.", ...notes].filter(Boolean).join(" ") };
}
