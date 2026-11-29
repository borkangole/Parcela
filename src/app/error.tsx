"use client";

// Shown when a page fails to load, instead of Next's default (which in development can keep
// reloading the page). It stays put until someone chooses to try again. When the database
// is missing a recent update, it says which command fixes it.
import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const message = error.message ?? "";
  // Postgres "column/relation does not exist", or any failed query: usually a migration not run yet.
  const database = /Failed query|does not exist|relation .* does not exist|column .* does not exist/i.test(message);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-6 py-16">
      <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-cherry uppercase">
        {database ? "Database needs updating" : "Something went wrong"}
      </p>
      <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
        {database ? "The database is behind the app" : "This page couldn't load"}
      </h1>

      {database ? (
        <div className="mt-3 space-y-3 text-[0.9375rem] text-grey">
          <p>The app was updated and expects a change to the database that hasn&apos;t been applied yet. Stop the app, then run:</p>
          <pre className="overflow-x-auto rounded-md bg-ink px-4 py-3 font-mono text-[0.8125rem] leading-relaxed text-white">
            npm run db:migrate{"\n"}npm run db:seed{"\n"}npm run dev
          </pre>
        </div>
      ) : (
        <p className="mt-3 text-[0.9375rem] text-grey">
          Try again in a moment. If it keeps happening, note the time and what you were doing.
        </p>
      )}

      {message || error.digest ? (
        <details className="mt-5 text-[0.75rem] text-grey">
          <summary className="cursor-pointer select-none">Technical details</summary>
          <p className="mt-2 font-mono break-words">{message || `Reference ${error.digest}`}</p>
        </details>
      ) : null}

      <div className="mt-6 flex gap-2">
        <Button
          className="h-10"
          disabled={pending}
          onClick={() =>
            start(() => {
              router.refresh();
              reset();
            })
          }
        >
          <RotateCw />
          {pending ? "Trying…" : "Try again"}
        </Button>
        <Button variant="ghost" className="h-10" onClick={() => history.back()}>
          Go back
        </Button>
      </div>
    </div>
  );
}
