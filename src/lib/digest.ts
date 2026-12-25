// The 7 AM email. Each agent gets what needs doing today for their own clients (and a lead
// agent, their team's news); the office gets its to-do list. Only what changed or is due today
// is listed, so the same thing isn't repeated every morning. No news, no email.
import "server-only";
import { and, eq, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { inquiries, reservationReports } from "@/db/schema";
import { addDays, daysBetween, formatDay } from "./dates";
import type { Email } from "./email";
import { formatPeso } from "./format";
import { forfeitureLabel } from "./notices";
import { adminRecipients, agentRecipients } from "./notify";
import { type ContractRow, getContracts } from "./queries/contracts";
import { REMIND_DAYS_BEFORE } from "./queries/dashboard";

const peso = (c: number) => formatPeso(Math.round(c / 100));
const when = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);
/** Days before a reservation ends that the agent hears about it. */
const RESERVATION_DAYS = [REMIND_DAYS_BEFORE, 3, 1, 0];
/** Days before a monthly payment is due that the agent is told to remind the buyer. */
const PAYMENT_DAYS = [3, 0];

export type Digest = { key: string; email: Email };
type Line = Email["lines"][number];

/** What an agent should hear today about one of their contracts. */
function contractNews(c: ContractRow, today: string, href: string): Line[] {
  const out: Line[] = [];
  const who = `${c.buyerName}, Lot ${c.lotCode}`;
  if (c.status === "RESERVED" && c.reservationExpiresOn) {
    const left = daysBetween(today, c.reservationExpiresOn);
    const due = c.next ? ` ${peso(c.next.amount)} (${c.next.label.toLowerCase()}) is due then.` : "";
    if (RESERVATION_DAYS.includes(left)) out.push({ text: `${who}: the reservation ends ${when(left)}.${due}`, href });
    if (left === -1) out.push({ text: `${who}: the reservation ended yesterday without the payment. The office will follow up.`, href });
  }
  if (c.status === "ACTIVE") {
    const lateYesterday = c.lines.some((l) => l.state === "LATE" && l.dueOn === addDays(today, -1));
    if (lateYesterday) {
      const s = c.standing;
      out.push({
        href,
        text:
          s.level === "DEFAULT" && s.defaultSince === today
            ? `${who}: ${s.missed} payments missed in a row. The account is now in default, and the office may start the 3 notices.`
            : s.level === "DEFAULT"
              ? `${who}: another payment missed, ${s.missed} in a row. The account is still in default.`
              : s.level === "AT_RISK"
                ? `${who}: ${s.missed} payments missed in a row. One more puts the account in default. Call the buyer this week.`
                : `${who}: yesterday's payment wasn't made. ${peso(c.late)} is past due.`,
      });
    } else if (c.next && c.standing.level === "GOOD") {
      const left = daysBetween(today, c.next.dueOn);
      if (PAYMENT_DAYS.includes(left)) out.push({ text: `${who}: ${peso(c.next.amount)} due ${when(left)} (${formatDay(c.next.dueOn)}). Remind the buyer.`, href });
    }
  }
  return out;
}

export async function buildDigests(today: string): Promise<Digest[]> {
  const yesterday = addDays(today, -1);
  const [contracts, agentList, admins, followUps, waiting] = await Promise.all([
    getContracts({ today }),
    agentRecipients(),
    adminRecipients(),
    db
      .select({ agentId: inquiries.agentId, client: inquiries.clientName, on: inquiries.followUpOn })
      .from(inquiries)
      .where(and(inArray(inquiries.status, ["NEW", "FOLLOWING_UP"]), lte(inquiries.followUpOn, today))),
    db.select({ id: reservationReports.id }).from(reservationReports).where(eq(reservationReports.status, "PENDING")),
  ]);
  const out: Digest[] = [];

  // ── Agents ──
  for (const a of agentList) {
    const mine = contracts.filter((c) => c.agentId === a.agentId);
    const lines = mine.flatMap((c) => contractNews(c, today, "/agent"));
    const dueToday = followUps.filter((f) => f.agentId === a.agentId && f.on === today);
    const older = followUps.filter((f) => f.agentId === a.agentId && f.on! < today).length;
    for (const f of dueToday) lines.push({ text: `Follow up with ${f.client} today.`, href: "/agent" });
    if (older) lines.push({ text: `${older} older follow-up${older === 1 ? " is" : "s are"} still waiting.`, href: "/agent" });
    if (a.role === "LEAD") {
      const team = new Set(agentList.filter((x) => x.leadAgentId === a.agentId).map((x) => x.agentId));
      for (const c of contracts) {
        if (c.agentId && team.has(c.agentId) && c.reservedOn === yesterday && c.status !== "CANCELLED") {
          lines.push({ text: `Your team: ${c.agentName} reserved Lot ${c.lotCode} for ${c.buyerName} yesterday.` });
        }
      }
    }
    if (!lines.length) continue;
    out.push({
      key: `digest-${today}-agent-${a.agentId}`,
      email: {
        to: a.email,
        subject: `Parcela: ${lines.length} thing${lines.length === 1 ? "" : "s"} for today`,
        intro: `Good morning, ${a.name.split(" ")[0]}. For today, ${formatDay(today)}:`,
        lines,
        button: { label: "Open Parcela", href: "/agent" },
      },
    });
  }

  // ── The office ──
  const office: Line[] = [];
  if (waiting.length) office.push({ text: `${waiting.length} reservation${waiting.length === 1 ? "" : "s"} reported by agents to confirm.`, href: "/contracts" });
  const toVerify = contracts.filter((c) => c.pending > 0);
  if (toVerify.length) {
    const sum = toVerify.reduce((s, c) => s + c.pending, 0);
    office.push({ text: `${toVerify.length} payment${toVerify.length === 1 ? "" : "s"} to verify, ${peso(sum)} in all.`, href: "/payments" });
  }
  const newDefault = (c: ContractRow) => c.status === "ACTIVE" && c.standing.defaultSince === today;
  for (const c of contracts.filter((c) => c.forfeiture?.ready)) {
    const why = newDefault(c) ? ` It went into default today, ${c.standing.missed} payments missed.` : "";
    office.push({ text: `${c.contractNo} (${c.buyerName}, Lot ${c.lotCode}): ${forfeitureLabel(c.forfeiture!)}.${why}`, href: `/contracts/${c.id}#notices` });
  }
  for (const c of contracts.filter((c) => newDefault(c) && !c.forfeiture?.ready)) {
    office.push({ text: `${c.contractNo} (${c.buyerName}, Lot ${c.lotCode}) went into default: ${c.standing.missed} payments missed.`, href: `/contracts/${c.id}` });
  }
  const missed = contracts.filter((c) => c.status === "ACTIVE" && c.lines.some((l) => l.state === "LATE" && l.dueOn === yesterday));
  if (missed.length) office.push({ text: `${missed.length} payment${missed.length === 1 ? " was" : "s were"} missed yesterday.`, href: "/contracts?show=behind" });
  if (office.length) {
    for (const a of admins) {
      out.push({
        key: `digest-${today}-admin-${a.userId}`,
        email: {
          to: a.email,
          subject: `Parcela: ${office.length} to look at today`,
          intro: `Good morning. What needs the office today, ${formatDay(today)}:`,
          lines: office,
          button: { label: "Open the dashboard", href: "/dashboard" },
        },
      });
    }
  }
  return out;
}

