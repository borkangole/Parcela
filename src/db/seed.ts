// Seeds every subdivision in src/data/projects.ts: the project, its blocks and its lots.
// Safe to run more than once: it updates existing rows instead of duplicating them,
// and never changes a lot's status after it's created (so re-seeding can't undo a sale).
// When a plan is redrawn, lots and blocks that are no longer on it are removed, unless a
// contract holds the lot (those are kept, and listed).
import "dotenv/config";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db } from "./index";
import { PLANS, planPrice } from "../data/projects";
import { blocks, contracts, events, inquiries, lots, projects } from "./schema";

// Subdivisions the office keeps to itself at first, until AAAC opens them to agents in Settings.
const OFFICE_ONLY_AT_START = ["costa-preciosa"];

async function main() {
  for (const plan of PLANS) {
    // Map placement: numeric columns take strings.
    const placement = {
      mapLat: String(plan.placement.lat),
      mapLng: String(plan.placement.lng),
      mapRotation: String(plan.placement.rotation),
    };
    // Matched by slug, so a name changed in Settings stays as it is.
    const [project] = await db
      .insert(projects)
      .values({
        slug: plan.slug,
        name: plan.name,
        location: plan.location,
        grossArea: plan.grossArea,
        ...placement,
        // A new database starts with only Consolacion open to agents (AAAC opens it first).
        openToAgents: !OFFICE_ONLY_AT_START.includes(plan.slug),
      })
      .onConflictDoUpdate({ target: projects.slug, set: { grossArea: plan.grossArea, ...placement } })
      .returning();

    const lotRows: (typeof lots.$inferInsert)[] = [];
    for (const { name: blockName, area, lots: blockLots } of plan.blocks) {
      const [block] = await db
        .insert(blocks)
        .values({ projectId: project.id, name: blockName, area })
        .onConflictDoUpdate({ target: [blocks.projectId, blocks.name], set: { area } })
        .returning();
      for (const lot of blockLots) {
        const price = planPrice(plan, lot);
        lotRows.push({
          projectId: project.id,
          blockId: block.id,
          code: lot.code,
          type: "SALEABLE",
          status: lot.onHold ? "UNAVAILABLE" : "AVAILABLE",
          area: lot.area.toFixed(3),
          notes: lot.onHold ?? null,
          ...(price ? { pricePerSqm: price[0].toFixed(2), totalPrice: price[1].toFixed(2) } : {}),
        });
      }
    }
    for (const area of plan.others) {
      lotRows.push({ ...area, projectId: project.id, status: "UNAVAILABLE" });
    }

    await db
      .insert(lots)
      .values(lotRows)
      .onConflictDoUpdate({
        target: [lots.projectId, lots.code],
        // status is deliberately not updated here, and notes typed in the app are kept
        // unless the plan has its own (an on-hold reason).
        set: {
          blockId: sql`excluded.block_id`,
          type: sql`excluded.type`,
          area: sql`excluded.area`,
          notes: sql`coalesce(excluded.notes, ${lots.notes})`,
          // A price set in the app stays; the plan's list price only fills a lot without one.
          pricePerSqm: sql`coalesce(${lots.pricePerSqm}, excluded.price_per_sqm)`,
          totalPrice: sql`coalesce(${lots.totalPrice}, excluded.total_price)`,
        },
      });

    const saleable = lotRows.filter((l) => l.type === "SALEABLE").length;
    console.log(`Seeded ${project.name}: ${saleable} saleable lots, ${lotRows.length - saleable} other areas.`);

    // Lots no longer on the plan: removed, unless a contract holds one.
    const codes = lotRows.map((l) => l.code);
    const stale = await db
      .select({ id: lots.id, code: lots.code })
      .from(lots)
      .where(and(eq(lots.projectId, project.id), notInArray(lots.code, codes)));
    if (stale.length) {
      const held = await db
        .select({ lotId: contracts.lotId, contractNo: contracts.contractNo })
        .from(contracts)
        .where(inArray(contracts.lotId, stale.map((l) => l.id)));
      const heldIds = new Set(held.map((h) => h.lotId));
      const free = stale.filter((l) => !heldIds.has(l.id)).map((l) => l.id);
      if (free.length) {
        // Inquiries and calendar events that pointed at an old lot keep everything but the link.
        await db.update(inquiries).set({ lotId: null }).where(inArray(inquiries.lotId, free));
        await db.update(events).set({ lotId: null }).where(inArray(events.lotId, free));
        await db.delete(lots).where(inArray(lots.id, free));
        console.log(`  Removed ${free.length} lots that are no longer on the plan.`);
      }
      if (held.length) {
        const byLot = new Map(stale.map((l) => [l.id, l.code]));
        console.warn(
          `  Kept ${heldIds.size} old lots because contracts use them: ` +
            held.map((h) => `${h.contractNo} (${byLot.get(h.lotId)})`).join(", ") +
            ". If these were test sales, remove them in Drizzle Studio (npm run db:studio) or start a fresh database.",
        );
      }
    }
    // Blocks with no lots left.
    await db.execute(
      sql`delete from ${blocks} where ${blocks.projectId} = ${project.id} and not exists (select 1 from ${lots} where ${lots.blockId} = ${blocks.id})`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
