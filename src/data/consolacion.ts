// Consolacion lot layout, from the master plan (CONSOLACION FOR PRE-SELLING, Layout1):
// its "Sealable lots" tables, grouped into the plan's eight blocks. Used by the database seed.
// Areas in sq.m., as printed on the plan. This layout replaces the earlier survey of Lot 3668-A
// (the same land, re-planned and renumbered).
import type { OtherArea, PlanBlock, Placement } from "./plan-types";

// Gross area: every lot and the road inside the site, measured from the plan.
export const PROJECT = { name: "Consolacion", location: "Brgy. Consolacion, San Miguel, Iloilo", grossArea: "16891.602" } as const;

// Matched to the site in the client's vicinity map (Dec 2026) by the roads both pictures show: San
// Miguel - Cabatuan Rd, and the barangay road the site's access lane opens onto. Good to about
// 2 m on this imagery. Replace with the surveyor's coordinates when they arrive.
// The database keeps its own copy, so a change here also needs a migration (like 0018).
export const MAP_PLACEMENT: Placement = { lat: 10.804424, lng: 122.473905, rotation: 0 };

// AAAC's prices per sq.m., from its price list (Consolacion Subdivision 95 Lot Price List v2,
// Dec 2026): ₱6,478 for a regular lot, ₱7,385 for a corner lot. The corner lots are the ones that
// list marks, `corner` below. A lot's price is its area × its rate, to the centavo.
export const PRICE_PER_SQM = { regular: 6478, corner: 7385 } as const;

export const BLOCKS: PlanBlock[] = [
  {
    name: "01",
    area: "1079.300",
    lots: [
      { code: "CN-01", area: 180 },
      { code: "CN-02", area: 180 },
      { code: "CN-03", area: 180 },
      { code: "CN-04", area: 180 },
      { code: "CN-05", area: 200 },
      { code: "CN-06", area: 159.3, corner: true },
    ],
  },
  {
    name: "02",
    area: "2461.030",
    lots: [
      { code: "CN-07", area: 100, corner: true },
      { code: "CN-08", area: 100 },
      { code: "CN-09", area: 120 },
      { code: "CN-10", area: 120 },
      { code: "CN-11", area: 120 },
      { code: "CN-12", area: 120 },
      { code: "CN-13", area: 120 },
      { code: "CN-14", area: 150 },
      { code: "CN-15", area: 194.36, corner: true },
      { code: "CN-16", area: 116.67, corner: true },
      { code: "CN-17", area: 100 },
      { code: "CN-18", area: 100, corner: true },
      { code: "CN-19", area: 100 },
      { code: "CN-20", area: 100 },
      { code: "CN-21", area: 100 },
      { code: "CN-22", area: 100 },
      { code: "CN-23", area: 100 },
      { code: "CN-24", area: 100 },
      { code: "CN-25", area: 100 },
      { code: "CN-26", area: 100 },
      { code: "CN-27", area: 100, corner: true },
      { code: "CN-28", area: 100, corner: true },
    ],
  },
  {
    name: "03",
    area: "1194.560",
    lots: [
      { code: "CN-29", area: 158.93, corner: true },
      { code: "CN-30", area: 100 },
      { code: "CN-31", area: 100 },
      { code: "CN-32", area: 100 },
      { code: "CN-33", area: 100 },
      { code: "CN-34", area: 100, corner: true },
      { code: "CN-35", area: 135.63, corner: true },
      { code: "CN-36", area: 100 },
      { code: "CN-37", area: 100 },
      { code: "CN-38", area: 100 },
      { code: "CN-39", area: 100, corner: true },
    ],
  },
  {
    name: "04",
    area: "2334.310",
    lots: [
      { code: "CN-40", area: 100, corner: true },
      { code: "CN-41", area: 100 },
      { code: "CN-42", area: 100, corner: true },
      { code: "CN-43", area: 100 },
      { code: "CN-44", area: 100 },
      { code: "CN-45", area: 120 },
      { code: "CN-46", area: 167.63 },
      { code: "CN-47", area: 365.88, corner: true },
      { code: "CN-48", area: 120, corner: true },
      { code: "CN-49", area: 120 },
      { code: "CN-50", area: 120, corner: true },
      { code: "CN-51", area: 100 },
      { code: "CN-52", area: 100 },
      { code: "CN-53", area: 120 },
      { code: "CN-54", area: 500.8 },
    ],
  },
  {
    name: "05",
    area: "834.710",
    lots: [
      { code: "CN-55", area: 120, corner: true },
      { code: "CN-56", area: 120, corner: true },
      { code: "CN-57", area: 102.15 },
      { code: "CN-58", area: 102.15 },
      { code: "CN-59", area: 130.15, corner: true },
      { code: "CN-60", area: 130.13 },
      { code: "CN-61", area: 130.13, corner: true },
    ],
  },
  {
    name: "06",
    area: "887.570",
    lots: [
      { code: "CN-62", area: 119.79, corner: true },
      { code: "CN-63", area: 121.02, corner: true },
      { code: "CN-64", area: 120.9 },
      { code: "CN-65", area: 120 },
      { code: "CN-66", area: 135.28, corner: true },
      { code: "CN-67", area: 135.35 },
      { code: "CN-68", area: 135.23, corner: true },
    ],
  },
  {
    name: "07",
    area: "845.840",
    lots: [
      { code: "CN-69", area: 114.25, corner: true },
      { code: "CN-70", area: 100.4, corner: true },
      { code: "CN-71", area: 120.01 },
      { code: "CN-72", area: 179.89, corner: true },
      { code: "CN-73", area: 120.11, corner: true },
      { code: "CN-74", area: 110.72 },
      { code: "CN-75", area: 100.46, corner: true },
    ],
  },
  {
    name: "08",
    area: "2948.690",
    lots: [
      { code: "CN-76", area: 100, corner: true },
      { code: "CN-77", area: 100, corner: true },
      { code: "CN-78", area: 150 },
      { code: "CN-79", area: 150 },
      { code: "CN-80", area: 180 },
      { code: "CN-81", area: 120 },
      { code: "CN-82", area: 200 },
      { code: "CN-83", area: 200 },
      { code: "CN-84", area: 200 },
      { code: "CN-85", area: 200 },
      { code: "CN-86", area: 168.77, corner: true },
      { code: "CN-87", area: 249.39, corner: true },
      { code: "CN-88", area: 180.53, corner: true },
      { code: "CN-89", area: 150 },
      { code: "CN-90", area: 100 },
      { code: "CN-91", area: 100 },
      { code: "CN-92", area: 100 },
      { code: "CN-93", area: 100 },
      { code: "CN-94", area: 100 },
      { code: "CN-95", area: 100, corner: true },
    ],
  },
];

export const OTHER_AREAS: OtherArea[] = [
  { code: "CN-ROAD", type: "ROAD_RIGHT_OF_WAY", area: "4286.300", notes: "Road way; area measured from the plan" },
];
