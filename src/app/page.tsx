import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/lib/session";
import { Landing } from "./landing/landing";

export const metadata: Metadata = {
  title: "Parcela | Lot sales and collections for AAAC",
  description:
    "AAAC Corporation's agents and office: one live lot map, and one record of every buyer, contract and payment.",
};

/** Anyone signed in goes straight into the app: admins to the dashboard, which sends agents on to /agent. */
async function SendSignedIn() {
  const session = await getSession();
  if (session) redirect("/dashboard");
  return null;
}

// "/" is the public landing page: what Parcela is, and the way in.
export default function Home() {
  return (
    <>
      <Suspense>
        <SendSignedIn />
      </Suspense>
      <Landing />
    </>
  );
}
