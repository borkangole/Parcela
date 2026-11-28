// Putting the surveyor's plan on the real map.
//
// The plan is in metres (x east, y south, origin top-left, north up). A placement says
// where the plan's centre is on Earth and how far it is turned. Over a site this small
// (about 240 m), treating the ground as flat is accurate to well under a centimetre.
import { MAP_SIZE } from "@/data/costa-preciosa-map";

export type Placement = { lat: number; lng: number; rotation: number };
export type LatLng = [lat: number, lng: number];

const CENTRE = { x: MAP_SIZE.width / 2, y: MAP_SIZE.height / 2 };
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
export function planToLatLng(placement: Placement, [x, y]: [number, number]): LatLng {
  const east = x - CENTRE.x;
  const north = CENTRE.y - y;
  // Turn clockwise by `rotation` degrees, like a compass bearing.
  const t = placement.rotation * RAD;
  const e = east * Math.cos(t) + north * Math.sin(t);
  const n = -east * Math.sin(t) + north * Math.cos(t);
  const m = metresPerDegree(placement.lat);
  return [placement.lat + n / m.lat, placement.lng + e / m.lng];
}

/** "M x y L x y … Z" (as in costa-preciosa-map.ts) to plan points. */
export function parsePath(d: string): [number, number][] {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  const points: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i], nums[i + 1]]);
  return points;
}

export function shapeToLatLngs(placement: Placement, path: string): LatLng[] {
  return parsePath(path).map((p) => planToLatLng(placement, p));
}

/** The plan's four corners on the map, for zooming to fit. */
export function planCorners(placement: Placement): LatLng[] {
  const { width: w, height: h } = MAP_SIZE;
  return ([[0, 0], [w, 0], [w, h], [0, h]] as [number, number][]).map((p) => planToLatLng(placement, p));
}
