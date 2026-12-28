// Every subdivision Parcela knows about, with its plan. The database holds the live records
// (lots, prices, sales); these files hold what comes from the surveyors' plans. A project in
// the database is linked to its plan here by `slug`.
//
// To add a subdivision: trace its plan into src/data/<name>-map.ts, list its lots in
// src/data/<name>.ts, add it below, then run `npm run db:seed`.
import * as costaMap from "./costa-preciosa-map";
import * as costa from "./costa-preciosa";
import type { LotCategory, MapShape, ProjectPlan } from "./plan-types";
import * as consolacionMap from "./consolacion-map";
import * as consolacion from "./consolacion";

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

// Was "San Miguel 3668" (slug san-miguel-3668) until the master plan replaced the survey;
// migration 0010 renames the database row.
export const CONSOLACION: ProjectPlan = {
  slug: "consolacion",
  ...consolacion.PROJECT,
  contractPrefix: "CN",
  lotPrefix: "CN-",
  placement: consolacion.MAP_PLACEMENT,
  blocks: consolacion.BLOCKS,
  others: consolacion.OTHER_AREAS,
  map: { size: consolacionMap.MAP_SIZE, lots: consolacionMap.LOT_SHAPES, others: consolacionMap.OTHER_SHAPES },
  pricePerSqm: consolacion.PRICE_PER_SQM,
};

export const PLANS: ProjectPlan[] = [COSTA_PRECIOSA, CONSOLACION];

export function planFor(slug: string | null | undefined): ProjectPlan | undefined {
  return PLANS.find((p) => p.slug === slug);
}

/** A lot's code without its project's prefix, for labels and links: "466-E" → "E", "CN-07" → "07". */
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

// ── Every subdivision in one drawing (the login screen, and the dashboard's map) ──
//
// The sites are 2.4 km apart on the ground, so this isn't a map of where they are: it puts the
// plans side by side, at the same scale and both facing north, so both read at a good size.
// Placed side by side as tightly as they fit, at least 14 m apart.
// A new subdivision needs a place here to appear in the drawing.

export type OverviewPlace = {
  /** Where the plan's top-left corner goes, in metres. */
  at: [number, number];
  /** Where the site's name goes, and which way it runs from there. */
  caption: [number, number];
  align: "start" | "end";
};

export const OVERVIEW_LAYOUT: Record<string, OverviewPlace> = {
  "costa-preciosa": { at: [0, 0], caption: [2, 104], align: "start" },
  consolacion: { at: [188, 12], caption: [330, 8], align: "end" },
};
export const OVERVIEW_SIZE = { width: 396.4, height: 245.8 } as const;

/** The plans with a place in the overview (only these slugs, if given), with their places. */
export function overviewSites(only?: string[]): { plan: ProjectPlan; place: OverviewPlace }[] {
  return PLANS.flatMap((plan) => {
    const place = OVERVIEW_LAYOUT[plan.slug];
    return place && (!only || only.includes(plan.slug)) ? [{ plan, place }] : [];
  });
}

/**
 * The plans in the overview merged into one, their shapes moved to their places. With only
 * one plan wanted, that plan as it is.
 */
export function overviewPlan(only?: string[]): ProjectPlan {
  const sites = overviewSites(only);
  if (sites.length === 1) return sites[0].plan;
  const move = (shape: MapShape, [dx, dy]: [number, number]): MapShape => ({
    ...shape,
    label: [shape.label[0] + dx, shape.label[1] + dy],
    // Plans are drawn with M, L and Z only: every number pair is a point.
    path: shape.path.replace(/(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)/g, (_, x, y) =>
      `${(Number(x) + dx).toFixed(2)} ${(Number(y) + dy).toFixed(2)}`,
    ),
  });
  const first = sites[0].plan;
  return {
    ...first,
    slug: "overview",
    name: sites.map((s) => s.plan.name).join(" and "),
    blocks: sites.flatMap((s) => s.plan.blocks),
    others: sites.flatMap((s) => s.plan.others),
    map: {
      size: OVERVIEW_SIZE,
      lots: sites.flatMap((s) => s.plan.map.lots.map((l) => move(l, s.place.at))),
      others: sites.flatMap((s) => s.plan.map.others.map((o) => move(o, s.place.at))),
    },
  };
}

export const CATEGORY_LABEL: Record<LotCategory, string> = { corner: "Corner", prime: "Prime" };

/** Each corner or prime lot's kind, by code. Regular lots aren't listed. */
export function planCategories(plan: ProjectPlan): Map<string, LotCategory> {
  return new Map(plan.blocks.flatMap((b) => b.lots.flatMap((l) => (l.category ? [[l.code, l.category] as const] : []))));
}

const CATEGORY_BY_CODE = new Map(PLANS.flatMap((p) => [...planCategories(p)]));

/** A lot's kind by its code (codes are unique across the subdivisions); undefined for a regular lot. */
export function lotCategory(code: string): LotCategory | undefined {
  return CATEGORY_BY_CODE.get(code);
}

/** A lot's list price from its plan, if the plan has prices: [₱ per sq.m., ₱ total]. */
export function planPrice(plan: ProjectPlan, lot: { area: number; category?: LotCategory }): [number, number] | null {
  if (!plan.pricePerSqm) return null;
  const rate = (lot.category && plan.pricePerSqm[lot.category]) ?? plan.pricePerSqm.regular;
  return [rate, Math.round(lot.area * rate * 100) / 100];
}
