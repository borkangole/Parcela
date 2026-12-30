// Puts many lots on hold at once, the same as "Put on hold" on a lot's page: agents can't pick
// them, and the map shows them as not available. Only lots that are available now are touched.
//
//   npm run lots:hold -- --lots 1-39,62-68 --reason "Not for sale" [--site consolacion] [--save]
//   npm run lots:hold -- --release --lots 62-68 [--reason "Not for sale"] [--save]   back on sale
//                                                   (only lots on hold; notes equal to --reason are cleared)
//
// Without --save it only lists what it would do. Lot numbers are the plan's (1 = CN-01).
import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { db } from ".";
import { user as users } from "./auth-schema";
import { auditLogs, lots, projects } from "./schema";
import { shortLotCode } from "../data/projects";

const DEFAULT_REASON = "Not for sale: not on AAA Realty's list of available lots";

/** "1-39,62-68" → 1…39 and 62…68. */
function numbers(list: string) {
  const out = new Set<number>();
  for (const part of list
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`"${part}" isn't a lot number or a range like 1-39.`);
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) out.add(n);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const save = args.includes("--save");
  const release = args.includes("--release");
  const slug = opt("--site") ?? "consolacion";
  const list = opt("--lots");
  // The default reason saves typing quotes through ssh, which would split the words.
  const reason = (opt("--reason") ?? DEFAULT_REASON).trim();
  if (!list) throw new Error("Say which lots: --lots 1-39,62-68");
  if (reason.length < 3) throw new Error('Say why they are on hold: --reason "Not for sale"');

  const [project] = await db.select().from(projects).where(eq(projects.slug, slug));
  if (!project) throw new Error(`No subdivision "${slug}".`);
  const byEmail = opt("--by");
  const [actor] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(byEmail ? eq(users.email, byEmail.toLowerCase()) : eq(users.role, "admin"))
    .orderBy(users.createdAt)
    .limit(1);
  if (!actor) throw new Error("No admin yet.");

  const wanted = numbers(list);
  const site = await db.select().from(lots).where(eq(lots.projectId, project.id));
  const picked = site.filter((l) => wanted.has(Number(shortLotCode(l.code))));
  const missing = [...wanted].filter((n) => !picked.some((l) => Number(shortLotCode(l.code)) === n));
  const from = release ? "UNAVAILABLE" : "AVAILABLE";
  const change = picked.filter((l) => l.type === "SALEABLE" && l.status === from);
  const skip = picked.filter((l) => !change.includes(l));

  console.log(`${project.name}: ${release ? "back on sale" : "on hold"}, ${change.length} lots`);
  console.log(`  ${change.map((l) => l.code).join(", ") || "none"}`);
  if (skip.length)
    console.log(
      `Left as they are (${skip.length}): ${skip.map((l) => `${l.code} ${l.status.toLowerCase()}`).join(", ")}`,
    );
  if (missing.length) console.log(`No such lots: ${missing.join(", ")}`);
  if (!save) {
    console.log("\nNothing saved yet: run again with --save.");
    process.exit(0);
  }

  await db.transaction(async (tx) => {
    for (const l of change) {
      // A release clears the notes only when they are still the hold's reason, so other notes stay.
      const notes = release ? (l.notes === reason ? null : l.notes) : reason;
      const rows = await tx
        .update(lots)
        .set({ status: release ? "AVAILABLE" : "UNAVAILABLE", notes })
        .where(and(eq(lots.id, l.id), eq(lots.status, from)))
        .returning({ id: lots.id });
      if (!rows.length) continue;
      await tx.insert(auditLogs).values({
        actorId: actor.id,
        action: release ? "lot.released" : "lot.put_on_hold",
        entity: "lot",
        entityId: l.id,
        before: { status: from, notes: l.notes },
        after: { status: release ? "AVAILABLE" : "UNAVAILABLE", notes, ...(release ? {} : { reason }) },
      });
    }
  });
  console.log(`\nSaved, logged as ${actor.email}.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
