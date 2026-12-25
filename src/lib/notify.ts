// Who gets Parcela's emails, and the emails sent when something happens. The daily summary is
// in digest.ts. Each person can turn emails off in their account (user_settings.emails).
import "server-only";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/auth-schema";
import { agents, userSettings } from "@/db/schema";
import { sendEmail } from "./email";

export type Recipient = { name: string; email: string; userId: string | null };

const wantsEmail = or(isNull(userSettings.emails), eq(userSettings.emails, true));
const notBanned = or(isNull(user.banned), eq(user.banned, false));

/**
 * Agents who get emails: active, with an email address, and not turned off. Their contact
 * email on the Agents page comes first, then their login's.
 */
export async function agentRecipients(): Promise<(Recipient & { agentId: string; role: "SELLING" | "LEAD"; leadAgentId: string | null })[]> {
  const rows = await db
    .select({
      agentId: agents.id,
      name: agents.fullName,
      role: agents.role,
      leadAgentId: agents.leadAgentId,
      contact: agents.email,
      login: user.email,
      userId: agents.userId,
    })
    .from(agents)
    .leftJoin(user, eq(user.id, agents.userId))
    .leftJoin(userSettings, eq(userSettings.userId, agents.userId))
    .where(and(eq(agents.active, true), wantsEmail, or(isNull(agents.userId), notBanned)));
  return rows.flatMap((r) => {
    const email = (r.contact || r.login || "").trim();
    return email.includes("@") ? [{ ...r, email }] : [];
  });
}

/** The office: admin logins that are active and haven't turned emails off. */
export async function adminRecipients(): Promise<Recipient[]> {
  const rows = await db
    .select({ name: user.name, email: user.email, userId: user.id })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(and(eq(user.role, "admin"), notBanned, wantsEmail));
  return rows;
}

/** The office answered a reservation the agent reported. Sent after the change is saved. */
export async function emailReportDecision(
  agentId: string,
  d: { lot: string; buyer: string; confirmed: boolean; contractNo?: string; reason?: string },
) {
  const to = (await agentRecipients()).find((r) => r.agentId === agentId);
  if (!to) return;
  await sendEmail({
    to: to.email,
    subject: d.confirmed ? `Confirmed: ${d.buyer}, Lot ${d.lot}` : `Not confirmed: ${d.buyer}, Lot ${d.lot}`,
    intro: `Hi ${to.name.split(" ")[0]},`,
    lines: d.confirmed
      ? [{ text: `The office confirmed your reservation for ${d.buyer} on Lot ${d.lot}. It's contract ${d.contractNo}.` }]
      : [
          { text: `The office didn't confirm your reservation for ${d.buyer} on Lot ${d.lot}.` },
          { text: `Reason: ${d.reason}` },
          { text: "The lot is back on sale. Talk to the office if this looks wrong." },
        ],
    button: { label: "Open Parcela", href: "/agent" },
  });
}

