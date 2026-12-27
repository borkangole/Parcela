// Consolacion's real lot shapes, drawn small for the landing page's phone. Public facts only:
// no lot's sale status shows before sign-in, so every lot is drawn the same, and one lot
// (CN-87) is outlined as the one the agent has tapped.
import { planFor } from "@/data/projects";
import { cn } from "@/lib/utils";

const TAPPED = "CN-87";

export function PlanPicture({ className }: { className?: string }) {
  const plan = planFor("consolacion");
  if (!plan) return null;
  const { width, height } = plan.map.size;
  const tapped = plan.map.lots.find((l) => l.code === TAPPED);
  return (
    <svg viewBox={`-6 -6 ${width + 12} ${height + 12}`} className={cn("w-full", className)} aria-hidden>
      {plan.map.others.map((s) => (
        <path
          key={s.code}
          d={s.path}
          vectorEffect="non-scaling-stroke"
          strokeWidth={1}
          className={s.kind === "ROAD" ? "fill-[#e6e6e6] stroke-[#d4d4d4]" : "fill-transparent stroke-[#d4d4d4]"}
        />
      ))}
      {plan.map.lots.map((s) => (
        <path
          key={s.code}
          d={s.path}
          vectorEffect="non-scaling-stroke"
          strokeWidth={1}
          strokeLinejoin="round"
          className="fill-white stroke-[#b8b8b8]"
        />
      ))}
      {tapped && (
        <path
          d={tapped.path}
          vectorEffect="non-scaling-stroke"
          strokeWidth={2.5}
          strokeLinejoin="round"
          className="landing-pulse fill-cherry/15 stroke-ink"
        />
      )}
    </svg>
  );
}
