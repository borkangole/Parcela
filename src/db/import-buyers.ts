// Loads AAAC's existing buyers (sold before Parcela): one row per contract (sheet "Buyers") and
// one row per payment (sheet "Payments"). Built for the "AAAC existing buyers" template: give
// the .xlsx it downloads as, or the two sheets saved as CSV files.
//
//   npm run import:buyers -- existing-buyers.xlsx              check only, saves nothing
//   npm run import:buyers -- existing-buyers.xlsx --save       save it
//   npm run import:buyers -- buyers.csv payments.csv [--save]  the same, from CSV files
//   … --buyers-only [--save]   only the people, as buyer records with their terms in the notes:
//                              no contract, lot or payment (for buyers whose lot isn't known yet)
//
// Options: --site costa-preciosa (default consolacion), --by admin@email (who it's logged as;
// default the first admin). The check runs the whole import and then undoes it, so what it
// prints is exactly what --save would do. Any problem in any row → nothing is saved.
// Payments are saved as verified (the office already checked them on paper). Run it once,
// on an empty subdivision, before the office starts.
import "dotenv/config";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from ".";
import { user as users } from "./auth-schema";
import {
  agentProjects,
  agents,
  auditLogs,
  buyers,
  commissions,
  contractBuyers,
  contracts,
  installments,
  lots,
  payments,
  projects,
} from "./schema";
import { planFor, shortLotCode } from "../data/projects";
import { BALANCE_THROUGH, MAX_RESERVATION_DAYS } from "../data/terms";
import { syncCommission } from "../lib/commission-sync";
import { withDefaults } from "../lib/contract-defaults";
import { amountToStart, statusFromPaid } from "../lib/contracts";
import { addDays, dayToDate, todayInManila } from "../lib/dates";
import { toCentavos } from "../lib/money";
import { addMonths, buildSchedule, checkTerms, type Terms } from "../lib/schedule";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = Record<string, string> & { _line: string };

// ─────────────────────────── Reading the files ───────────────────────────

/** CSV as Excel and Google Sheets save it: commas, quotes around cells that hold them. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

const key = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();

// ── .xlsx: a zip of XML files. Enough of it to read cell values, and dates as dates.

function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That file isn't an .xlsx (or a zip).");
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0, n = buf.readUInt16LE(end + 10); i < n; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const note = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    files.set(name, method === 8 ? inflateRawSync(raw) : raw);
    at += 46 + nameLen + extra + note;
  }
  return files;
}

const unescape = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e === "lt"
      ? "<"
      : e === "gt"
        ? ">"
        : e === "quot"
          ? '"'
          : e === "apos"
            ? "'"
            : e === "amp"
              ? "&"
              : String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))),
  );
const textOf = (xml: string) => unescape([...xml.matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(""));

/** Each sheet of the workbook, by name, as rows of cell text. Dates come as YYYY-MM-DD. */
function readXlsx(path: string): Map<string, string[][]> {
  const zip = unzip(readFileSync(path));
  const xml = (name: string) => zip.get(name)?.toString("utf8") ?? "";
  const strings = [...xml("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  // Which cell styles show a date: built-in formats 14 to 22, or a format with y, m or d in it.
  const styles = xml("xl/styles.xml");
  const formats = new Map(
    [...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [m[1], unescape(m[2])]),
  );
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
  const isDate = [...xfs.matchAll(/<xf [^>]*?numFmtId="(\d+)"/g)].map(([, id]) => {
    const n = Number(id);
    const code = (formats.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
    return (n >= 14 && n <= 22) || (n >= 164 && /[ymd]/i.test(code) && !/[#0]/.test(code));
  });
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
  const rels = new Map(
    [...xml("xl/_rels/workbook.xml.rels").matchAll(/<Relationship [^>]*>/g)].map(([t]) => [
      attr(t, "Id"),
      attr(t, "Target"),
    ]),
  );
  const sheets = new Map<string, string[][]>();
  for (const [tag] of xml("xl/workbook.xml").matchAll(/<sheet [^>]*>/g)) {
    const name = attr(tag, "name");
    const rid = attr(tag, "r:id");
    const target = (rels.get(rid) ?? "").replace(/^\/?(xl\/)?/, "");
    const grid: string[][] = [];
    for (const [, attrs, body] of xml(`xl/${target}`).matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+)(\d+)"/.exec(attrs);
      if (!ref) continue;
      const col = [...ref[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const row = Number(ref[2]) - 1;
      const type = /t="(\w+)"/.exec(attrs)?.[1];
      const style = Number(/s="(\d+)"/.exec(attrs)?.[1] ?? 0);
      const v = unescape(/<v>([^<]*)<\/v>/.exec(body ?? "")?.[1] ?? "");
      let text = type === "s" ? (strings[Number(v)] ?? "") : type === "inlineStr" ? textOf(body ?? "") : v;
      if ((!type || type === "n") && v !== "" && isDate[style]) {
        // Days since 1899-12-30, Excel's day 0.
        text = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(v)) * 864e5).toISOString().slice(0, 10);
      }
      (grid[row] ??= [])[col] = text;
    }
    sheets.set(
      unescape(name),
      Array.from(grid, (r) => Array.from(r ?? [], (c) => c ?? "")),
    );
  }
  return sheets;
}

/**
 * The rows under the header (the first row that has `mustHave`), keyed by header. Blank rows
 * and the template's example rows (lot code starting with "e.g.") are skipped.
 */
function readSheet(grid: string[][], where: string, mustHave: string): Row[] {
  const at = grid.findIndex((r) => r.some((c) => key(c) === mustHave));
  if (at < 0) throw new Error(`${where}: no header row with a "${mustHave}" column.`);
  const heads = grid[at].map(key);
  return grid
    .slice(at + 1)
    .map((cells, i) => {
      const r = { _line: String(at + i + 2) } as Row;
      heads.forEach((h, j) => h && (r[h] = (cells[j] ?? "").trim()));
      return r;
    })
    .filter((r) => heads.some((h) => h && r[h]) && !/^e\.?g\.?/i.test(r[mustHave] ?? ""));
}

/** The cell under the first of these headers that the sheet has. */
const cell = (r: Row, ...names: string[]) => names.map((n) => r[key(n)]).find((v) => v !== undefined && v !== "") ?? "";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** 2026-03-15, 3/15/2026 (month first, as the template's sheet saves it) or Mar 15, 2026. */
function parseDay(s: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number;
  let x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (x) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [m, d, y] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = t.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/))) {
    [m, d, y] = [MONTHS.indexOf(x[1].toLowerCase()) + 1, Number(x[2]), Number(x[3])];
  } else return null;
  const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const back = new Date(`${day}T00:00:00Z`);
  return m >= 1 && m <= 12 && back.getUTCDate() === d ? day : null;
}

/** "₱15,000.00", "15000" → centavos, or null. */
const parseMoney = (s: string) => {
  const c = toCentavos(s.replace(/[₱P\s]/gi, ""));
  return c === null ? null : Number(c);
};
const parseNumber = (s: string) => {
  const n = Number(s.replace(/[%\s,]/g, "").replace(/months?|years?/i, ""));
  return s.trim() === "" || !Number.isFinite(n) ? null : n;
};

const THROUGH: Record<string, (typeof BALANCE_THROUGH)[number]> = {
  pagibig: "PAG_IBIG",
  bank: "BANK",
  bankloan: "BANK",
  inhouse: "IN_HOUSE",
};
const METHOD: Record<string, "CASH" | "BANK_TRANSFER" | "GCASH" | "CHECK" | "OTHER"> = {
  cash: "CASH",
  bank: "BANK_TRANSFER",
  banktransfer: "BANK_TRANSFER",
  deposit: "BANK_TRANSFER",
  gcash: "GCASH",
  check: "CHECK",
  cheque: "CHECK",
  other: "OTHER",
};
const word = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const yes = (s: string) => /^(y|yes|oo|paid|true|1)$/i.test(s.trim());
const peso = (c: number) =>
  `₱${(c / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pesoString = (c: number) => (c / 100).toFixed(2);

// ─────────────────────────── The import ───────────────────────────

class CheckOnly extends Error {}

/**
 * Buyers whose lot in the plan isn't known yet: a buyer record each, with what their contract
 * says in its notes, so the office has them on the Buyers page. No lot, contract or payment is
 * touched. The full import later finds these records by name and phone, and doesn't add them twice.
 */
async function buyersOnly(rows: Row[], save: boolean, actor: { id: string; email: string }, site: string) {
  const problems: string[] = [];
  const people = rows.map((r) => {
    const fullName = cell(r, "buyer", "buyer full name", "name");
    if (fullName.length < 2) problems.push(`Buyers row ${r._line}: add the buyer's full name.`);
    const money = (v: string) => {
      const c = v ? parseMoney(v) : null;
      return c === null ? v : peso(c);
    };
    const months = cell(r, "in house months", "in-house months");
    const rate = cell(r, "in house interest %", "in-house interest %");
    const terms = [
      ["Lot", cell(r, "lot") || "not set yet"],
      ["Price", money(cell(r, "price", "total price", "tcp"))],
      [
        "Down payment",
        money(cell(r, "down payment amount", "dp amount")) ||
          (cell(r, "down payment %") && `${cell(r, "down payment %")}%`),
      ],
      [
        "Balance",
        [
          cell(r, "balance through", "balance"),
          months && `over ${months} months`,
          rate && (Number(rate) ? `${rate}% a year` : "no interest"),
        ]
          .filter(Boolean)
          .join(", "),
      ],
      ["Reserved on", cell(r, "reserved on", "reservation date")],
      ["Co-buyer", cell(r, "co buyer", "co-buyer")],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`)
      .join(" · ");
    const extra = cell(r, "notes");
    return {
      fullName,
      phone: cell(r, "phone"),
      email: cell(r, "email").toLowerCase(),
      address: cell(r, "address"),
      notes: `${site}, from the records before Parcela. ${terms}${extra ? `\n${extra}` : ""}`,
    };
  });
  if (problems.length) {
    console.log(`Nothing saved. Fix these first (${problems.length}):\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  const report: string[] = [];
  try {
    await db.transaction(async (tx) => {
      for (const b of people) {
        const [same] = await tx
          .select({ id: buyers.id })
          .from(buyers)
          .where(
            and(
              sql`lower(${buyers.fullName}) = ${b.fullName.toLowerCase()}`,
              b.phone ? eq(buyers.phone, b.phone) : isNull(buyers.phone),
            ),
          );
        if (same) {
          report.push(`${b.fullName} · already in Parcela, left as it is`);
          continue;
        }
        const [row] = await tx
          .insert(buyers)
          .values({
            fullName: b.fullName,
            phone: b.phone || null,
            email: b.email || null,
            address: b.address || null,
            notes: b.notes,
          })
          .returning({ id: buyers.id });
        await tx.insert(auditLogs).values({
          actorId: actor.id,
          action: "buyer.created",
          entity: "buyer",
          entityId: row.id,
          after: { imported: true },
        });
        report.push(`${b.fullName} · new buyer · ${b.notes.split(". ").slice(1).join(". ")}`);
      }
      if (!save) throw new CheckOnly();
    });
  } catch (err) {
    if (!(err instanceof CheckOnly)) throw err;
  }
  console.log(report.join("\n"));
  console.log(
    save
      ? `\nSaved, logged as ${actor.email}. No lot or map was changed.`
      : "\nNothing saved yet: run again with --save.",
  );
  process.exit(0);
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const files = args.filter((a, i) => !a.startsWith("--") && !["--site", "--by"].includes(args[i - 1] ?? ""));
  const save = args.includes("--save");
  const slug = opt("--site") ?? "consolacion";
  if (files.length < 1) {
    console.log(
      "Usage: npm run import:buyers -- existing-buyers.xlsx (or buyers.csv payments.csv) [--save] [--site consolacion] [--by admin@email]",
    );
    process.exit(1);
  }
  let contractRows: Row[];
  let paymentRows: Row[] = [];
  if (/\.xlsx$/i.test(files[0])) {
    const book = readXlsx(files[0]);
    const sheet = (name: string) => [...book].find(([n]) => n.trim().toLowerCase() === name)?.[1];
    const buyersSheet = sheet("buyers");
    if (!buyersSheet) throw new Error(`${files[0]}: no sheet named "Buyers".`);
    contractRows = readSheet(buyersSheet, "Buyers sheet", "lot");
    const paymentsSheet = sheet("payments");
    if (paymentsSheet) paymentRows = readSheet(paymentsSheet, "Payments sheet", "lot");
  } else {
    contractRows = readSheet(parseCsv(readFileSync(files[0], "utf8")), files[0], "lot");
    if (files[1]) paymentRows = readSheet(parseCsv(readFileSync(files[1], "utf8")), files[1], "lot");
  }

  const [project] = await db.select().from(projects).where(eq(projects.slug, slug));
  if (!project) throw new Error(`No subdivision "${slug}". Run the seed first.`);
  const defaults = withDefaults(project.contractDefaults, slug);
  const prefix = planFor(slug)?.contractPrefix ?? "C";
  const byEmail = opt("--by");
  const [actor] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(byEmail ? eq(users.email, byEmail.toLowerCase()) : eq(users.role, "admin"))
    .orderBy(users.createdAt)
    .limit(1);
  if (!actor)
    throw new Error(byEmail ? `No user ${byEmail}.` : "No admin yet. Run first-run.sh (or create-admin) first.");

  if (args.includes("--buyers-only")) return buyersOnly(contractRows, save, actor, project.name);

  const siteLots = await db.select().from(lots).where(eq(lots.projectId, project.id));
  const siteAgents = await db
    .select({ id: agents.id, fullName: agents.fullName, active: agents.active })
    .from(agents)
    .innerJoin(agentProjects, and(eq(agentProjects.agentId, agents.id), eq(agentProjects.projectId, project.id)));
  const usedReceipts = new Set(
    (await db.select({ r: payments.receiptNo }).from(payments)).map((p) => p.r.toUpperCase()),
  );
  const today = todayInManila();

  const problems: string[] = [];
  const bad = (sheet: string, r: Row, msg: string) => problems.push(`${sheet} row ${r._line}: ${msg}`);
  const findLot = (q: string) => {
    const t = q.trim().toUpperCase();
    return siteLots.find(
      (l) =>
        l.code.toUpperCase() === t ||
        shortLotCode(l.code).toUpperCase() === t ||
        (/^\d+$/.test(t) && Number(shortLotCode(l.code)) === Number(t)),
    );
  };

  // ── Contracts: check each row and work out its terms and schedule.
  type Plan = {
    row: Row;
    lot: (typeof siteLots)[number];
    buyer: { fullName: string; phone: string; email: string; address: string };
    coBuyer: string;
    agentId: string | null;
    terms: Terms;
    holds: string;
    commissionPaid: boolean;
    payments: {
      receiptNo: string;
      amount: number;
      paidOn: string;
      method: (typeof METHOD)[string];
      referenceNo: string;
      notes: string;
    }[];
  };
  const plans: Plan[] = [];
  const lotSeen = new Set<string>();
  for (const r of contractRows) {
    const lot = findLot(cell(r, "lot"));
    if (!lot) {
      bad(
        "Buyers",
        r,
        cell(r, "lot")
          ? `no lot "${cell(r, "lot")}" in ${project.name}.`
          : "add the lot. Until it's known, load the buyer alone with --buyers-only.",
      );
      continue;
    }
    if (lot.type !== "SALEABLE") bad("Buyers", r, `lot ${lot.code} isn't for sale.`);
    else if (lot.status !== "AVAILABLE")
      bad("Buyers", r, `lot ${lot.code} is already ${lot.status.toLowerCase()} in Parcela.`);
    if (lotSeen.has(lot.id)) bad("Buyers", r, `lot ${lot.code} is on two rows.`);
    lotSeen.add(lot.id);

    const fullName = cell(r, "buyer", "buyer full name", "name");
    if (fullName.length < 2) bad("Buyers", r, "add the buyer's full name.");
    const agentName = cell(r, "agent");
    let agentId: string | null = null;
    if (agentName) {
      const a = siteAgents.find((x) => x.fullName.trim().toLowerCase() === agentName.toLowerCase());
      if (!a)
        bad(
          "Buyers",
          r,
          `no agent "${agentName}" working in ${project.name}. Add them on the Agents page first, or check the spelling.`,
        );
      else agentId = a.id;
    }

    const priceCell = cell(r, "price", "total price", "tcp");
    const price = priceCell ? parseMoney(priceCell) : lot.totalPrice ? Math.round(Number(lot.totalPrice) * 100) : null;
    if (price === null || price <= 0)
      bad(
        "Buyers",
        r,
        priceCell ? `price "${priceCell}" isn't a number.` : `lot ${lot.code} has no price. Add the price.`,
      );
    const reservedCell = cell(r, "reserved on", "reservation date");
    const reservedOn = parseDay(reservedCell);
    if (!reservedOn) {
      bad(
        "Buyers",
        r,
        reservedCell
          ? `reservation date "${reservedCell}" isn't a date.`
          : "add the reservation date, like 2026-03-15 or 3/15/2026.",
      );
    } else if (reservedOn > today) bad("Buyers", r, "the reservation date is in the future.");
    const feeCell = cell(r, "reservation fee");
    const fee = feeCell ? parseMoney(feeCell) : Math.round(defaults.reservationFee * 100);
    if (fee === null) bad("Buyers", r, `reservation fee "${feeCell}" isn't a number.`);

    const cash = /cash/i.test(cell(r, "payment", "payment type"));
    const pctCell = cell(r, "down payment %", "down payment");
    const pct = pctCell ? parseNumber(pctCell) : defaults.downPaymentPercent;
    const monthsCell = cell(r, "down payment months", "dp months");
    const months = monthsCell ? parseNumber(monthsCell) : defaults.downPaymentMonths;
    if (pct === null || pct < 0 || pct > 100) bad("Buyers", r, `down payment % "${pctCell}" should be 0 to 100.`);
    if (months === null || !Number.isInteger(months) || months < 1 || months > 36) {
      bad("Buyers", r, `down payment months "${monthsCell}" should be a whole number from 1 to 36.`);
    }
    // A down payment written as an amount (as old contracts have it) wins over the percent.
    const dpAmountCell = cell(r, "down payment amount", "dp amount");
    const dpAmount = dpAmountCell ? parseMoney(dpAmountCell) : null;
    if (dpAmountCell && (dpAmount === null || dpAmount < 0))
      bad("Buyers", r, `down payment amount "${dpAmountCell}" isn't a number.`);
    const dpRateCell = cell(r, "dp interest % a month", "down payment interest", "dp interest");
    const dpRate = dpRateCell
      ? parseNumber(dpRateCell)
      : (months ?? 0) > defaults.dpInterestFreeMonths
        ? defaults.dpInterestRate
        : 0;
    const holds = reservedOn ? addDays(reservedOn, Math.min(defaults.reservationDays, MAX_RESERVATION_DAYS)) : today;
    const dpFirstCell = cell(r, "first down payment due", "first dp due");
    const dpFirstDue = dpFirstCell ? parseDay(dpFirstCell) : holds;
    if (!dpFirstDue) bad("Buyers", r, `first down payment due "${dpFirstCell}" isn't a date.`);

    const throughCell = cell(r, "balance through", "balance");
    const through = throughCell ? THROUGH[word(throughCell)] : defaults.balanceThrough;
    if (!cash && !through) bad("Buyers", r, `balance through "${throughCell}" should be Pag-IBIG, Bank or In-house.`);
    const inHouse = through === "IN_HOUSE";
    const termCell = cell(r, "in house months", "in-house months");
    const term = !inHouse ? 0 : termCell ? parseNumber(termCell) : defaults.termMonths || 36;
    if (term === null || !Number.isInteger(term) || term < 0)
      bad("Buyers", r, `in-house months "${termCell}" should be a whole number.`);
    const rateCell = cell(r, "in house interest %", "in-house interest %", "in house interest");
    const rate = !inHouse ? 0 : rateCell ? parseNumber(rateCell) : defaults.interestRate;
    if (rate === null || rate < 0 || rate > 36) bad("Buyers", r, `in-house interest "${rateCell}" should be 0 to 36.`);

    if (!lot || price === null || fee === null || !reservedOn || !dpFirstDue || pct === null || months === null)
      continue;
    const terms: Terms = cash
      ? {
          price,
          reservationFee: fee,
          reservationInDownPayment: true,
          downPayment: fee,
          downPaymentMonths: 1,
          termMonths: 0,
          interestRate: 0,
          reservedOn,
          downPaymentFirstDue: holds,
          balanceFirstDue: holds,
        }
      : {
          price,
          reservationFee: fee,
          reservationInDownPayment: defaults.reservationInDownPayment,
          downPayment: dpAmount ?? Math.round((price * pct) / 100),
          downPaymentMonths: months,
          downPaymentInterestRate: dpRate ?? 0,
          termMonths: term ?? 0,
          interestRate: rate ?? 0,
          reservedOn,
          downPaymentFirstDue: dpFirstDue,
          balanceFirstDue: addMonths(dpFirstDue, months),
          balanceThrough: through,
        };
    const problem = checkTerms(terms);
    if (problem) bad("Buyers", r, problem);

    const plan: Plan = {
      row: r,
      lot,
      buyer: { fullName, phone: cell(r, "phone"), email: cell(r, "email").toLowerCase(), address: cell(r, "address") },
      coBuyer: cell(r, "co buyer", "co-buyer"),
      agentId,
      terms,
      holds,
      commissionPaid: yes(cell(r, "commission paid")),
      payments: [],
    };
    // The reservation fee's receipt, written on the buyer's row.
    const feeOr = cell(r, "reservation or no", "reservation or");
    if (feeOr)
      plan.payments.push({
        receiptNo: feeOr,
        amount: fee,
        paidOn: reservedOn,
        method: "CASH",
        referenceNo: "",
        notes: "Reservation fee",
      });
    plans.push(plan);
  }

  // ── Payments: each to its lot's contract.
  const receiptsSeen = new Set<string>();
  for (const r of paymentRows) {
    const lot = findLot(cell(r, "lot"));
    const plan = lot && plans.find((p) => p.lot.id === lot.id);
    // Its buyer's row has a problem of its own, already listed.
    if (!plan && lot && lotSeen.has(lot.id)) continue;
    if (!plan) {
      bad("Payments", r, `lot "${cell(r, "lot")}" has no row on the Buyers sheet.`);
      continue;
    }
    const receiptNo = cell(r, "or no", "or", "receipt no", "official receipt no");
    const amount = parseMoney(cell(r, "amount"));
    const paidCell = cell(r, "paid on", "date");
    const paidOn = parseDay(paidCell);
    const methodCell = cell(r, "method", "how it was paid");
    const method = methodCell ? METHOD[word(methodCell)] : "CASH";
    if (!receiptNo) bad("Payments", r, "add the OR no.");
    if (amount === null || amount <= 0) bad("Payments", r, `amount "${cell(r, "amount")}" isn't a number above 0.`);
    if (!paidOn)
      bad(
        "Payments",
        r,
        paidCell ? `date paid "${paidCell}" isn't a date.` : "add the date paid, like 2026-03-15 or 3/15/2026.",
      );
    else if (paidOn > today) bad("Payments", r, "the date paid is in the future.");
    if (!method) bad("Payments", r, `method "${methodCell}" should be Cash, Bank transfer, GCash, Check or Other.`);
    // The fee's OR may be on both sheets: keep the Payments one.
    const dup = plan.payments.findIndex(
      (p) => p.notes === "Reservation fee" && p.receiptNo.toUpperCase() === receiptNo.toUpperCase(),
    );
    if (dup >= 0) plan.payments.splice(dup, 1);
    if (receiptNo && amount && paidOn && method) {
      plan.payments.push({
        receiptNo,
        amount,
        paidOn,
        method,
        referenceNo: cell(r, "reference no", "reference"),
        notes: cell(r, "notes"),
      });
    }
  }
  for (const plan of plans) {
    for (const p of plan.payments) {
      const k = p.receiptNo.toUpperCase();
      if (receiptsSeen.has(k)) bad("Payments", plan.row, `OR ${p.receiptNo} is used twice.`);
      if (usedReceipts.has(k)) bad("Payments", plan.row, `OR ${p.receiptNo} is already recorded in Parcela.`);
      receiptsSeen.add(k);
    }
    const total = buildSchedule(plan.terms).total;
    const paid = plan.payments.reduce((s, p) => s + p.amount, 0);
    if (paid > total)
      bad(
        "Buyers",
        plan.row,
        `lot ${plan.lot.code}: payments ${peso(paid)} are more than the total to pay ${peso(total)}.`,
      );
  }

  if (problems.length) {
    console.log(`Nothing saved. Fix these first (${problems.length}):\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }

  // ── Save (or rehearse and undo), oldest reservation first so contract numbers follow the dates.
  plans.sort((a, b) => a.terms.reservedOn.localeCompare(b.terms.reservedOn));
  const report: string[] = [];
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('contract_no'))`);
      const [{ last }] = (
        await tx.execute<{ last: number | null }>(
          sql`select max(split_part(contract_no, '-', 2)::int) as last from contracts where contract_no ~ ${`^${prefix}-[0-9]+$`}`,
        )
      ).rows;
      let n = last ?? 0;
      for (const plan of plans) {
        const contractNo = `${prefix}-${String(++n).padStart(4, "0")}`;
        report.push(await saveOne(tx, plan, contractNo, actor.id, defaults));
      }
      if (!save) throw new CheckOnly();
    });
  } catch (err) {
    if (!(err instanceof CheckOnly)) throw err;
  }
  console.log(report.join("\n"));
  console.log(
    save
      ? `\nSaved ${plans.length} contract${plans.length === 1 ? "" : "s"} in ${project.name}, logged as ${actor.email}.`
      : `\n${plans.length === 1 ? "The row checks out" : `All ${plans.length} rows check out`}. Nothing saved yet: run again with --save.`,
  );
  process.exit(0);

  async function saveOne(tx: Tx, plan: Plan, contractNo: string, actorId: string, d: typeof defaults) {
    const { lot, terms } = plan;
    const schedule = buildSchedule(terms);
    const newBuyer = async (b: Plan["buyer"]) => {
      const [same] = await tx
        .select({ id: buyers.id })
        .from(buyers)
        .where(
          and(
            sql`lower(${buyers.fullName}) = ${b.fullName.toLowerCase()}`,
            b.phone ? eq(buyers.phone, b.phone) : isNull(buyers.phone),
          ),
        );
      if (same) return same.id;
      const [row] = await tx
        .insert(buyers)
        .values({ fullName: b.fullName, phone: b.phone || null, email: b.email || null, address: b.address || null })
        .returning({ id: buyers.id });
      return row.id;
    };
    const buyerId = await newBuyer(plan.buyer);
    await tx.update(lots).set({ status: "RESERVED" }).where(eq(lots.id, lot.id));
    const [c] = await tx
      .insert(contracts)
      .values({
        contractNo,
        lotId: lot.id,
        buyerId,
        agentId: plan.agentId,
        status: "RESERVED",
        totalPrice: pesoString(terms.price),
        cashDiscount: "0.00",
        reservationFee: pesoString(terms.reservationFee),
        reservationInDownPayment: terms.reservationInDownPayment,
        downPayment: pesoString(terms.downPayment),
        downPaymentMonths: terms.downPaymentMonths,
        downPaymentInterestRate: (terms.downPaymentInterestRate ?? 0).toFixed(2),
        termMonths: terms.termMonths,
        balanceThrough: terms.balanceThrough ?? null,
        interestRate: terms.interestRate.toFixed(2),
        penaltyRate: d.penaltyRate.toFixed(2),
        monthlyAmortization: pesoString(schedule.monthly),
        reservedAt: dayToDate(terms.reservedOn),
        reservationExpiresAt: dayToDate(plan.holds),
        startDate: dayToDate(terms.balanceFirstDue),
        cgtPaidBy: d.cgtPaidBy,
        dstPaidBy: d.dstPaidBy,
        transferTaxPaidBy: d.transferTaxPaidBy,
        registrationFeesPaidBy: d.registrationFeesPaidBy,
      })
      .returning({ id: contracts.id });
    if (plan.coBuyer) {
      const coId = await newBuyer({ fullName: plan.coBuyer, phone: "", email: "", address: "" });
      await tx.insert(contractBuyers).values({ contractId: c.id, buyerId: coId, position: 2 });
    }
    await tx.insert(installments).values(
      schedule.lines.map((l) => ({
        contractId: c.id,
        number: l.number,
        kind: l.kind,
        dueDate: dayToDate(l.dueOn),
        amountDue: pesoString(l.amount),
      })),
    );
    await tx.insert(auditLogs).values([
      {
        actorId,
        action: "contract.created",
        entity: "contract",
        entityId: c.id,
        after: {
          contractNo,
          lot: lot.code,
          price: pesoString(terms.price),
          total: pesoString(schedule.total),
          imported: true,
        },
      },
      {
        actorId,
        action: "lot.reserved",
        entity: "lot",
        entityId: lot.id,
        before: { status: "AVAILABLE" },
        after: { status: "RESERVED", contract: contractNo },
      },
    ]);

    const now = new Date();
    for (const p of plan.payments.sort((a, b) => a.paidOn.localeCompare(b.paidOn))) {
      const [row] = await tx
        .insert(payments)
        .values({
          contractId: c.id,
          receiptNo: p.receiptNo,
          amount: pesoString(p.amount),
          method: p.method,
          referenceNo: p.referenceNo || null,
          // Noon in Manila, so the day never shifts whatever the time zone.
          paidAt: new Date(dayToDate(p.paidOn).getTime() + 12 * 3600_000),
          notes: p.notes ? `${p.notes} (from the records before Parcela)` : "From the records before Parcela.",
          recordedById: actorId,
          verifiedAt: now,
          verifiedById: actorId,
        })
        .returning({ id: payments.id });
      await tx.insert(auditLogs).values({
        actorId,
        action: "payment.recorded_verified",
        entity: "contract",
        entityId: c.id,
        after: {
          paymentId: row.id,
          receiptNo: p.receiptNo,
          amount: pesoString(p.amount),
          method: p.method,
          imported: true,
        },
      });
    }

    // Status and lot from what's paid: the same rule as verifying a payment.
    const paid = plan.payments.reduce((s, p) => s + p.amount, 0);
    const status = statusFromPaid(
      paid,
      schedule.total,
      amountToStart(schedule.lines.map((l) => ({ kind: l.kind, dueOn: l.dueOn, amount: l.amount }))),
    );
    if (status !== "RESERVED") {
      await tx.update(contracts).set({ status }).where(eq(contracts.id, c.id));
      await tx.update(lots).set({ status: "SOLD" }).where(eq(lots.id, lot.id));
      await tx.insert(auditLogs).values([
        {
          actorId,
          action: "contract.status_changed",
          entity: "contract",
          entityId: c.id,
          before: { status: "RESERVED" },
          after: { status },
        },
        {
          actorId,
          action: "lot.sold",
          entity: "lot",
          entityId: lot.id,
          after: { status: "SOLD", contract: contractNo },
        },
      ]);
    }
    await syncCommission(tx, c.id, actorId);
    // Commissions the office already paid on paper.
    if (plan.commissionPaid) {
      await tx
        .update(commissions)
        .set({ status: "PAID", paidAt: now, paymentReference: "Paid before Parcela" })
        .where(and(eq(commissions.contractId, c.id), ne(commissions.status, "CANCELLED")));
    }
    const late = schedule.lines.filter((l) => l.dueOn < todayInManila()).reduce((s, l) => s + l.amount, 0) - paid;
    return [
      contractNo,
      lot.code,
      plan.buyer.fullName,
      peso(terms.price),
      `paid ${peso(paid)} of ${peso(schedule.total)}`,
      status === "ACTIVE" ? "Paying" : status === "COMPLETED" ? "Fully paid" : "Reserved",
      late > 0 ? `behind ${peso(late)}` : "up to date",
    ].join(" · ");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
