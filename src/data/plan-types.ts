// The shape of a project's plan: what every subdivision's data files provide.

/** A lot or other area as drawn: metres, origin at the plan's top-left, y grows south. */
export type MapShape = {
  code: string;
  areaDrawn: number;
  label: [number, number];
  kind?: "ROAD" | "EASEMENT" | "EXCLUDED";
  /** Text shown in the area (other areas only), e.g. "Lot A-2". */
  name?: string;
  path: string;
};

/** Where the plan sits on the satellite map: its centre, and its turn from north (degrees, clockwise). */
export type Placement = { lat: number; lng: number; rotation: number };

export type PlanLot = {
  code: string;
  area: number;
  /** Kept off sale, with the reason. */
  onHold?: string;
  /** A corner or prime lot, priced at that rate; none is a regular lot. Outlined on the maps. */
  category?: LotCategory;
};
/** Corner: on a corner. Prime: on two roads or the main road. Each has its own price per sq.m. */
export type LotCategory = "corner" | "prime";

export type PlanBlock = { name: string; area: string; lots: PlanLot[] };
export type OtherArea = {
  code: string;
  type: "EXCLUDED" | "ROAD_RIGHT_OF_WAY" | "EASEMENT";
  area: string;
  notes: string;
};

export type ProjectPlan = {
  /** Stable key that links the database row to this file. Never change it once seeded. */
  slug: string;
  name: string;
  location: string;
  grossArea: string;
  /** Contract numbers: "CP" → CP-0001. */
  contractPrefix: string;
  /** Left off lot codes in labels and links: "466-E" shows as "E". */
  lotPrefix: string;
  placement: Placement;
  blocks: PlanBlock[];
  others: OtherArea[];
  map: { size: { width: number; height: number }; lots: MapShape[]; others: MapShape[] };
  /** List prices per sq.m., when AAAC has set them: a lot's price is its area × its rate. */
  pricePerSqm?: { regular: number } & Partial<Record<LotCategory, number>>;
};
