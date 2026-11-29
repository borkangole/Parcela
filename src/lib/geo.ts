// Putting a surveyor's plan on the real map.
//
// A plan is in metres (x east, y south, origin top-left, north up). A placement says
// where the plan's centre is on Earth and how far it is turned. Over a site this small
// (a few hundred metres), treating the ground as flat is accurate to well under a centimetre.
import type { Placement } from "@/data/plan-types";

export type { Placement };
export type LatLng = [lat: number, lng: number];
export type PlanSize = { width: number; height: number };

const RAD = Math.PI / 180;

/** Metres in one degree of latitude and of longitude, at this latitude (WGS 84). */
function metresPerDegree(lat: number) {
  const p = lat * RAD;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p),
    lng: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p),
  };
}

/** A point on the plan, in metres, to latitude and longitude. */
export function planToLatLng(placement: Placement, size: PlanSize, [x, y]: [number, number]): LatLng {
  const east = x - size.width / 2;
  const north = size.height / 2 - y;
  // Turn clockwise by `rotation` degrees, like a compass bearing.
  const t = placement.rotation * RAD;
  const e = east * Math.cos(t) + north * Math.sin(t);
  const n = -east * Math.sin(t) + north * Math.cos(t);
  const m = metresPerDegree(placement.lat);
  return [placement.lat + n / m.lat, placement.lng + e / m.lng];
}

/** "M x y L x y … Z" (as in the *-map.ts files) to plan points. */
export function parsePath(d: string): [number, number][] {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  const points: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i], nums[i + 1]]);
  return points;
}

export function shapeToLatLngs(placement: Placement, size: PlanSize, path: string): LatLng[] {
  return parsePath(path).map((p) => planToLatLng(placement, size, p));
}

/** The plan's four corners on the map, for zooming to fit. */
export function planCorners(placement: Placement, size: PlanSize): LatLng[] {
  const { width: w, height: h } = size;
  return ([[0, 0], [w, 0], [w, h], [0, h]] as [number, number][]).map((p) => planToLatLng(placement, size, p));
}
