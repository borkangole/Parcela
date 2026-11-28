import { Skeleton } from "@/components/ui/skeleton";

export function PeopleSkeleton() {
  return (
    <div className="space-y-6">
      <div className="mb-8 space-y-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-40" />
      </div>
      <Skeleton className="h-[28rem] rounded-lg" />
    </div>
  );
}
