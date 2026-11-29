// San Miguel (Lot 3668-A) lot layout, from the surveyor's plan of land (CONSO-SAN_MIGUEL.pdf):
// the "Sealable lots" table, grouped by the mother lot each one was subdivided from.
// Used by the database seed. Areas in sq.m., as printed on the plan.
import type { OtherArea, PlanBlock, Placement } from "./plan-types";

// PLACEHOLDER name until the client confirms what they call it. Changeable in Settings.
// Gross area: every lot, internal road and parcel on the plan (15,322.16 sq.m.), without the main road A-10.
export const PROJECT = { name: "San Miguel 3668", location: "San Miguel, Iloilo", grossArea: "15322.160" } as const;

// The plan's centre at the location the client gave (10.80452, 122.47413), turned to match
// their marketing image of the site (fitted on lots A-4, A-6 and A-8/A-9, within a pixel).
// Replace with the surveyor's coordinates when they arrive, then run db:seed.
export const MAP_PLACEMENT: Placement = { lat: 10.804524, lng: 122.474134, rotation: -1.1 };

const NOT_IN_TABLE = "Drawn as a lot on the plan but not in its saleable lots table. Confirm with the owner before selling.";

export const BLOCKS: PlanBlock[] = [
  {
    name: "A-1",
    area: "1079.300",
    lots: [
      { code: "3668-A-1-A-1", area: 180 },
      { code: "3668-A-1-A-2", area: 180 },
      { code: "3668-A-1-A-3", area: 180 },
      { code: "3668-A-1-B-1", area: 180 },
      { code: "3668-A-1-B-2", area: 200 },
      { code: "3668-A-1-B-3", area: 159.3 },
    ],
  },
  {
    name: "A-4",
    area: "2420.440",
    lots: [
      { code: "3668-A-4-A-1", area: 100 },
      { code: "3668-A-4-A-2", area: 100 },
      { code: "3668-A-4-A-3", area: 100 },
      { code: "3668-A-4-A-4", area: 100 },
      { code: "3668-A-4-A-5", area: 100 },
      { code: "3668-A-4-A-6", area: 120 },
      { code: "3668-A-4-A-7", area: 167.63 },
      { code: "3668-A-4-C-1", area: 100 },
      { code: "3668-A-4-C-2", area: 153.12 },
      { code: "3668-A-4-C-3", area: 198.89, onHold: NOT_IN_TABLE },
      { code: "3668-A-4-D-1", area: 120 },
      { code: "3668-A-4-D-2", area: 120 },
      { code: "3668-A-4-D-3", area: 120 },
      { code: "3668-A-4-D-4", area: 100 },
      { code: "3668-A-4-D-5", area: 100 },
      { code: "3668-A-4-D-6", area: 120 },
      { code: "3668-A-4-D-7", area: 150 },
      { code: "3668-A-4-D-8", area: 150 },
      { code: "3668-A-4-D-9", area: 200.8 },
    ],
  },
  {
    name: "A-6",
    area: "834.710",
    lots: [
      { code: "3668-A-6-A-1", area: 120 },
      { code: "3668-A-6-A-2", area: 120 },
      { code: "3668-A-6-A-3", area: 102.15 },
      { code: "3668-A-6-A-4", area: 102.15 },
      { code: "3668-A-6-C-1", area: 130.15 },
      { code: "3668-A-6-C-2", area: 130.13 },
      { code: "3668-A-6-C-3", area: 130.13 },
    ],
  },
  {
    name: "A-9",
    area: "2948.690",
    lots: [
      { code: "3668-A-9-A-1", area: 100 },
      { code: "3668-A-9-A-2", area: 100 },
      { code: "3668-A-9-A-3", area: 150 },
      { code: "3668-A-9-A-4", area: 150 },
      { code: "3668-A-9-B-1", area: 180 },
      { code: "3668-A-9-B-2", area: 120 },
      { code: "3668-A-9-B-3", area: 200 },
      { code: "3668-A-9-B-4", area: 200 },
      { code: "3668-A-9-C-1", area: 200 },
      { code: "3668-A-9-C-2", area: 200 },
      { code: "3668-A-9-C-3", area: 249.39 },
      { code: "3668-A-9-C-4", area: 168.77 },
      { code: "3668-A-9-D-1", area: 180.53 },
      { code: "3668-A-9-D-2", area: 150 },
      { code: "3668-A-9-E-1", area: 100 },
      { code: "3668-A-9-E-2", area: 100 },
      { code: "3668-A-9-E-3", area: 100 },
      { code: "3668-A-9-E-4", area: 100 },
      { code: "3668-A-9-E-5", area: 100 },
      { code: "3668-A-9-E-6", area: 100 },
    ],
  },
];

// Roads and the parcels around the subdivision: drawn on the map, never reservable.
export const OTHER_AREAS: OtherArea[] = [
  { code: "3668-A-1-C", type: "ROAD_RIGHT_OF_WAY", area: "347.980", notes: "Road right of way (6.50 m wide)" },
  { code: "3668-A-4-B", type: "ROAD_RIGHT_OF_WAY", area: "528.150", notes: "Road right of way (6.50 m wide)" },
  { code: "3668-A-6-B", type: "ROAD_RIGHT_OF_WAY", area: "160.670", notes: "Road right of way (6.50 m wide)" },
  { code: "3668-A-9-F", type: "ROAD_RIGHT_OF_WAY", area: "455.120", notes: "Road right of way (6.50 m wide)" },
  { code: "3668-A-10", type: "ROAD_RIGHT_OF_WAY", area: "1216.300", notes: "Road right of way (6.50 m wide); area measured from the plan, it runs on past the survey" },
  { code: "3668-A-2", type: "EXCLUDED", area: "3003.000", notes: "Not part of the subdivision; area measured from the plan" },
  { code: "3668-A-3", type: "EXCLUDED", area: "1500.000", notes: "Not part of the subdivision; area measured from the plan" },
  { code: "3668-A-7", type: "EXCLUDED", area: "1053.500", notes: "Not part of the subdivision; area measured from the plan" },
  { code: "3668-A-8", type: "EXCLUDED", area: "990.600", notes: "Not part of the subdivision; area measured from the plan" },
];
