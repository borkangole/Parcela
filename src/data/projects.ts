// Every subdivision Parcela knows about, with its plan. The database holds the live records
// (lots, prices, sales); these files hold what comes from the surveyors' plans. A project in
// the database is linked to its plan here by `slug`.
//
// To add a subdivision: trace its plan into src/data/<name>-map.ts, list its lots in
// src/data/<name>.ts, add it below, then run `npm run db:seed`.
import * as costaMap from "./costa-preciosa-map";
import * as costa from "./costa-preciosa";
import type { ProjectPlan } from "./plan-types";
import * as sanMiguelMap from "./san-miguel-map";
import * as sanMiguel from "./san-miguel";

const COSTA_ON_HOLD = "Crossed out on the area breakdown. Confirm with the owner before selling.";

export const COSTA_PRECIOSA: ProjectPlan = {
  slug: "costa-preciosa",
  ...costa.PROJECT,
  contractPrefix: "CP",
  lotPrefix: "466-",
  placement: costa.MAP_PLACEMENT,
  blocks: costa.BLOCKS.map((b) => ({
    name: b.name,
    area: b.area,
    lots: b.lots.map(([letter, area]) => ({
      code: `466-${letter}`,
      area,
      ...(letter === "P" || letter === "Q" ? { onHold: COSTA_ON_HOLD } : {}),
    })),
  })),
  others: [
    { code: "466-NN", type: "EXCLUDED", area: "2969.319", notes: "Excluded area" },
    { code: "466-OO", type: "ROAD_RIGHT_OF_WAY", area: "3292.710", notes: "Road right of way" },
    { code: "EASEMENT", type: "EASEMENT", area: "667.971", notes: "Easement. Possibly Lot 466-PP on the sketch plan; confirm." },
  ],
  map: { size: costaMap.MAP_SIZE, lots: costaMap.LOT_SHAPES, others: costaMap.OTHER_SHAPES },
};

export const SAN_MIGUEL: ProjectPlan = {
  slug: "san-miguel-3668",
  ...sanMiguel.PROJECT,
  contractPrefix: "SM",
  lotPrefix: "3668-A-",
  placement: sanMiguel.MAP_PLACEMENT,
  blocks: sanMiguel.BLOCKS,
  others: sanMiguel.OTHER_AREAS,
  map: { size: sanMiguelMap.MAP_SIZE, lots: sanMiguelMap.LOT_SHAPES, others: sanMiguelMap.OTHER_SHAPES },
};

export const PLANS: ProjectPlan[] = [COSTA_PRECIOSA, SAN_MIGUEL];

export function planFor(slug: string | null | undefined): ProjectPlan | undefined {
  return PLANS.find((p) => p.slug === slug);
}

/** A lot's code without its project's prefix, for labels and links: "466-E" → "E", "3668-A-4-A-1" → "4-A-1". */
export function shortLotCode(code: string): string {
  for (const p of PLANS) if (code.startsWith(p.lotPrefix)) return code.slice(p.lotPrefix.length);
  return code;
}

/** Find a lot by what someone typed or linked: the full code or the short one, any case. */
export function matchesLotCode(code: string, query: string): boolean {
  const q = query.trim().toUpperCase();
  return code.toUpperCase() === q || shortLotCode(code).toUpperCase() === q;
}

/** Plan order: blocks in order, lots in order within each block. */
export function planOrder(plan: ProjectPlan): Map<string, number> {
  const order = new Map<string, number>();
  plan.blocks.forEach((b, bi) => b.lots.forEach((l, li) => order.set(l.code, bi * 1000 + li)));
  return order;
}
