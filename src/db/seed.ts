// Seeds every subdivision in src/data/projects.ts: the project, its blocks and its lots.
// Safe to run more than once: it updates existing rows instead of duplicating them,
// and never changes a lot's status after it's created (so re-seeding can't undo a sale).
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "./index";
import { PLANS } from "../data/projects";
import { blocks, lots, projects } from "./schema";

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
      .values({ slug: plan.slug, name: plan.name, location: plan.location, grossArea: plan.grossArea, ...placement })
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
        lotRows.push({
          projectId: project.id,
          blockId: block.id,
          code: lot.code,
          type: "SALEABLE",
          status: lot.onHold ? "UNAVAILABLE" : "AVAILABLE",
          area: lot.area.toFixed(3),
          notes: lot.onHold ?? null,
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
        },
      });

    const saleable = lotRows.filter((l) => l.type === "SALEABLE").length;
    console.log(`Seeded ${project.name}: ${saleable} saleable lots, ${lotRows.length - saleable} other areas.`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
