// The public page at "/": what Parcela is, for AAAC's agents and office staff, and the way in.
// Signed-in visitors never see it (the page sends them on to the app).
// Public facts only: lot shapes, counts and areas. No prices, buyers or sale status before sign-in.
import {
  ArrowRight,
  BellRing,
  CalendarDays,
  FileCheck2,
  HandCoins,
  MapPinned,
  ReceiptText,
  TriangleAlert,
  UserPlus,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { ParcelaLogo, ParcelaMark } from "@/components/brand/logo";
import { SiteShowcase } from "../login/site-plan";
import orchard from "./photos/orchard.webp";
import road from "./photos/road.webp";
import { PlanPicture } from "./plan-picture";
import { SatelliteFrame } from "./satellite-frame";

const WRAP = "mx-auto w-full max-w-[76rem] px-6 sm:px-10";
// One idea a screen: each section fills the window on a computer, and grows with what it holds on a phone.
const SCREEN = "flex min-h-svh flex-col justify-center py-20 lg:py-16";

function SignIn({ dark, className }: { dark?: boolean; className?: string }) {
  return (
    <Link
      href="/login"
      className={`group inline-flex h-12 items-center justify-center gap-2 rounded-lg px-6 text-[0.9375rem] font-medium transition-[background-color,transform] duration-150 hover:-translate-y-px active:translate-y-px ${
        dark ? "bg-white text-ink hover:bg-[#ececec]" : "bg-ink text-white hover:bg-ink-2"
      } ${className ?? ""}`}
    >
      Sign in to Parcela
      <ArrowRight className="size-4 text-cherry transition-transform duration-150 group-hover:translate-x-0.5" />
    </Link>
  );
}

function Eyebrow({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <p className={`font-mono text-[0.6875rem] tracking-[0.24em] uppercase ${dark ? "text-grey" : "text-ink-3"}`}>
      {children}
    </p>
  );
}

function Point({ icon: Icon, title, children }: { icon: typeof MapPinned; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-white">
        <Icon className="size-[1.125rem] text-ink" />
      </span>
      <div>
        <p className="text-[1rem] font-semibold text-ink">{title}</p>
        <p className="mt-1 text-[1rem] leading-relaxed text-ink-3">{children}</p>
      </div>
    </li>
  );
}

export function Landing() {
  return (
    <div className="bg-white text-ink">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-white px-4 py-2 text-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to the page
      </a>

      {/* ───── Hero: what it is, for whom, and the way in ───── */}
      <header className="bg-ink text-white">
        <div className={`${WRAP} flex min-h-svh flex-col`}>
          <nav className="flex items-center justify-between py-7" aria-label="Parcela">
            <ParcelaLogo className="text-[0.9375rem] text-white" markClassName="size-9" />
            <Link
              href="/login"
              className="rounded-lg border border-ink-3 px-4 py-2.5 text-[0.875rem] font-medium text-white transition-colors duration-150 hover:border-silver hover:bg-white/5 active:translate-y-px"
            >
              Sign in
            </Link>
          </nav>

          <div className="grid flex-1 items-center gap-12 pb-16 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
            <div>
              <div className="login-enter" style={{ animationDelay: "60ms" }}>
                <Eyebrow dark>AAA Realty · San Miguel, Iloilo</Eyebrow>
              </div>
              <h1
                className="login-enter mt-5 text-[2.5rem] leading-[1.04] font-semibold tracking-[-0.025em] sm:text-[3.25rem] xl:text-[3.75rem]"
                style={{ animationDelay: "120ms" }}
              >
                Lot sales and collections for AAA Realty&rsquo;s agents and office
              </h1>
              <p
                className="login-enter mt-6 max-w-[34rem] text-[1.0625rem] leading-relaxed text-silver"
                style={{ animationDelay: "200ms" }}
              >
                One live map of every lot, and one record of every buyer, contract and payment. Consolacion&rsquo;s 95
                lots open for sale on December 28.
              </p>
              <div
                className="login-enter mt-9 flex flex-col gap-3 sm:flex-row sm:items-center"
                style={{ animationDelay: "280ms" }}
              >
                <SignIn dark />
                <a
                  href="#how"
                  className="inline-flex h-12 items-center justify-center px-2 text-[0.9375rem] text-silver underline decoration-ink-3 underline-offset-[6px] transition-colors duration-150 hover:text-white hover:decoration-white"
                >
                  See how a sale works
                </a>
              </div>
            </div>

            <div className="login-enter" style={{ animationDelay: "160ms" }}>
              <SiteShowcase bare />
            </div>
          </div>
        </div>
      </header>

      <main id="main">
        {/* ───── The property: the ground from above, and two photographs from the site ───── */}
        <section aria-labelledby="property" className="bg-white">
          <div className={`${WRAP} ${SCREEN}`}>
            <div className="grid items-center gap-12 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
              <div className="h-[22rem] overflow-hidden rounded-xl border border-border sm:h-[30rem] lg:h-[min(72svh,42rem)]">
                <SatelliteFrame />
              </div>
              <div>
                <Eyebrow>The property</Eyebrow>
                <h2
                  id="property"
                  className="mt-4 text-[2rem] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[2.5rem]"
                >
                  Consolacion, 1.7 km from San Miguel&rsquo;s town proper
                </h2>
                <div className="mt-8 grid grid-cols-2 gap-3">
                  {[orchard, road].map((photo, i) => (
                    <div key={i} className="aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                      <Image
                        src={photo}
                        alt={i === 0 ? "Fruit trees on the Consolacion land" : "The road into Consolacion"}
                        sizes="(min-width: 1024px) 18rem, 50vw"
                        className="size-full object-cover transition-transform duration-500 hover:scale-[1.03]"
                      />
                    </div>
                  ))}
                </div>
                <ul className="mt-8 grid gap-3 text-[1rem] text-ink-2">
                  {PLACE.map((line) => (
                    <li key={line} className="flex gap-3">
                      <span className="mt-[0.55rem] size-1.5 shrink-0 bg-cherry" />
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ───── Agents ───── */}
        <section aria-labelledby="agents" className="bg-white">
          <div className={`${WRAP} ${SCREEN}`}>
            <div className="grid items-center gap-14 lg:grid-cols-[1fr_auto] lg:gap-20">
              <div>
                <Eyebrow>For agents</Eyebrow>
                <h2
                  id="agents"
                  className="mt-4 max-w-[34rem] text-[2rem] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[2.5rem]"
                >
                  Your lot map and your clients, on your phone
                </h2>
                <ul className="mt-10 grid max-w-[34rem] gap-7">
                  <Point icon={MapPinned} title="Tap a lot to log a client">
                    Their name, phone and the lot they like, with a date to follow up.
                  </Point>
                  <Point icon={CalendarDays} title="Follow-ups and site visits">
                    Today&rsquo;s calls and visits come first, and sit on your calendar.
                  </Point>
                  <Point icon={FileCheck2} title="Report a reservation">
                    Enter the fee you collected and a photo of the receipt. The lot is held at once, and the office
                    confirms.
                  </Point>
                  <Point icon={BellRing} title="Reminders before a payment is due">
                    A ready message for each client, sent from your own phone.
                  </Point>
                </ul>
              </div>
              <AgentPhone />
            </div>
          </div>
        </section>

        {/* ───── Office ───── */}
        <section aria-labelledby="office" className="bg-[#f4f4f3]">
          <div className={`${WRAP} ${SCREEN}`}>
            <div className="grid items-center gap-14 lg:grid-cols-[1.05fr_1fr] lg:gap-20">
              <OfficeWindow />
              <div className="lg:order-first">
                <Eyebrow>For the office</Eyebrow>
                <h2
                  id="office"
                  className="mt-4 max-w-[32rem] text-[2rem] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[2.5rem]"
                >
                  Reserve, collect and follow up in one place
                </h2>
                <ul className="mt-10 grid max-w-[32rem] gap-7">
                  <Point icon={HandCoins} title="Terms for each buyer">
                    Down payment, months and interest, with the balance through Pag-IBIG, a bank or in-house.
                  </Point>
                  <Point icon={ReceiptText} title="Receipts with proof">
                    Every payment carries its OR number and a photo of the receipt.
                  </Point>
                  <Point icon={TriangleAlert} title="Late payments, step by step">
                    Missed, at risk, then three printed notices before a lot is forfeited.
                  </Point>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ───── How a sale moves: the dealt type moment, five big numbers ───── */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-0 bg-white">
          <div className={`${WRAP} ${SCREEN}`}>
            <Eyebrow>Start to finish</Eyebrow>
            <h2
              id="how-title"
              className="mt-4 max-w-[40rem] text-[2rem] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[2.5rem]"
            >
              How a sale moves through Parcela
            </h2>
            <ol className="mt-14 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-5">
              {STEPS.map((s, i) => (
                <li
                  key={s.title}
                  className="group flex gap-5 bg-white p-6 transition-colors duration-200 hover:bg-[#fafafa] lg:flex-col lg:gap-0"
                >
                  <span className="w-14 shrink-0 font-mono text-[2.5rem] leading-none font-semibold tracking-[-0.04em] text-[#e4e4e4] transition-colors duration-300 group-hover:text-cherry lg:w-auto lg:text-[4.5rem]">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="lg:mt-16">
                    <span className="font-mono text-[0.6875rem] tracking-[0.2em] text-ink-3 uppercase">{s.who}</span>
                    <p className="mt-2 text-[1.0625rem] font-semibold">{s.title}</p>
                    <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-ink-3">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ───── Close ───── */}
        <section aria-labelledby="close" className="bg-ink text-white">
          <div className={`${WRAP} flex min-h-svh flex-col`}>
            <div className="grid flex-1 items-center gap-16 py-20 lg:grid-cols-[1fr_auto]">
              <div className="flex flex-col">
                <Eyebrow dark>Admins and agents</Eyebrow>
                <h2
                  id="close"
                  className="mt-5 max-w-[46rem] text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.03em] sm:text-[4.5rem]"
                >
                  Sign in to Parcela
                </h2>
                <p className="mt-6 max-w-[32rem] text-[1.0625rem] leading-relaxed text-silver">
                  Use the email and password the AAA Realty office gave you. No login yet? The office makes one for every
                  agent.
                </p>
                <SignIn dark className="mt-10 self-start" />
              </div>
              {/* The logo's plan, large: five plots and the sold one in cherry */}
              <ParcelaMark className="hidden size-[20rem] text-[#1c1c1c] lg:block xl:size-[24rem]" />
            </div>
            <footer className="flex flex-col gap-4 border-t border-ink-2 py-8 text-[0.8125rem] text-grey sm:flex-row sm:items-center sm:justify-between">
              <ParcelaLogo className="text-[0.8125rem] text-white" markClassName="size-7" />
              <p>© 2026 AAA Realty · Lot sales and accounts</p>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
}

// From AAAC's own listing for Consolacion.
const PLACE = [
  "95 lots on 12,586 sq.m., with fruit-bearing trees",
  "1 km from the San Miguel New Public Market",
  "Near the new C3 highway to the Diversion Road",
  "15 minutes to Iloilo International Airport",
  "Plenty of potable water",
];

const STEPS = [
  { who: "Agent", title: "Inquiry", text: "The agent logs the client and the lot they like." },
  {
    who: "Agent and office",
    title: "Reservation",
    text: "The agent reports the fee; the office confirms and sets the terms.",
  },
  { who: "Office", title: "Down payment", text: "Paid monthly, a receipt each time. The lot shows Sold." },
  { who: "Office", title: "Balance", text: "Through Pag-IBIG, a bank, or in-house monthly payments." },
  { who: "Office", title: "Title transfer", text: "Deed, taxes and the Registry of Deeds, then the new title." },
];

/** The agent app as it looks on a phone: the lot map, and the lot just tapped. */
function AgentPhone() {
  return (
    <div className="mx-auto w-full max-w-[20rem] rounded-[2.75rem] border border-[#d9d9d9] bg-[#f1f1f1] p-2.5 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.35)] transition-transform duration-300 hover:-translate-y-0.5 lg:w-[20rem]">
      <div className="overflow-hidden rounded-[2.25rem] bg-[#ececec]">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <span className="font-mono text-[0.625rem] tracking-[0.22em] text-ink-3 uppercase">Consolacion</span>
          <span className="text-[0.6875rem] text-ink-3">Updated live</span>
        </div>
        <p className="px-5 text-[1.375rem] leading-tight font-semibold">Tap a lot to offer it</p>
        <div className="px-6 pt-2 pb-1">
          <PlanPicture className="max-h-[15rem]" />
        </div>
        <div className="rounded-t-[1.5rem] bg-white px-5 pt-5 pb-6 shadow-[0_-8px_24px_-16px_rgba(0,0,0,0.3)]">
          <p className="font-mono text-[0.625rem] tracking-[0.22em] text-ink-3 uppercase">Block 08</p>
          <p className="mt-1 text-[1.25rem] font-semibold">Lot 87</p>
          <p className="text-[0.8125rem] text-ink-3">249.39 sq.m.</p>
          <div className="mt-4 grid gap-2">
            <div className="flex h-11 items-center justify-center gap-2 rounded-lg bg-ink text-[0.875rem] font-medium text-white">
              <FileCheck2 className="size-4" />
              Report a reservation
            </div>
            <div className="flex h-11 items-center justify-center gap-2 rounded-lg border border-border text-[0.875rem] font-medium text-ink">
              <UserPlus className="size-4" />
              Add an inquiry
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The office making a contract: the terms picked for this buyer, and the schedule Parcela works out. */
function OfficeWindow() {
  const rows: [string, string][] = [
    ["Reservation fee", "On signing"],
    ["Down payment 1 of 24", "Jan 25, 2027"],
    ["Down payment 2 of 24", "Feb 25, 2027"],
    ["Down payment 24 of 24", "Dec 25, 2028"],
    ["Balance, through Pag-IBIG", "After the down payment"],
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white shadow-[0_30px_60px_-34px_rgba(0,0,0,0.35)] transition-transform duration-300 hover:-translate-y-0.5">
      <div className="flex items-center gap-1.5 border-b border-border bg-[#fafafa] px-4 py-3">
        <span className="size-2.5 rounded-full bg-[#dcdcdc]" />
        <span className="size-2.5 rounded-full bg-[#dcdcdc]" />
        <span className="size-2.5 rounded-full bg-[#dcdcdc]" />
        <span className="ml-3 text-[0.75rem] text-ink-3">Contracts / Reserve a lot</span>
      </div>
      <div className="p-6 sm:p-8">
        <p className="font-mono text-[0.625rem] tracking-[0.22em] text-ink-3 uppercase">Consolacion</p>
        <p className="mt-1 text-[1.375rem] font-semibold">Payment schedule</p>
        <div className="mt-5 flex flex-wrap gap-2">
          {["Installment", "30% down payment", "24 months", "Pag-IBIG"].map((t, i) => (
            <span
              key={t}
              className={`rounded-md border px-2.5 py-1 text-[0.75rem] ${i === 3 ? "border-ink bg-ink text-white" : "border-border text-ink-2"}`}
            >
              {t}
            </span>
          ))}
        </div>
        <ul className="mt-6 divide-y divide-border border-y border-border">
          {rows.map(([what, when], i) => (
            <li key={what} className="flex items-center justify-between gap-4 py-3 text-[0.8125rem] sm:text-[0.875rem]">
              <span className="flex items-center gap-2.5">
                <span className={`size-2 rounded-full ${i === 0 ? "bg-cherry" : "bg-[#d4d4d4]"}`} />
                {what}
              </span>
              <span className="text-right whitespace-nowrap text-ink-3">{when}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <span className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-[0.8125rem] font-medium text-white">
            <FileCheck2 className="size-4" />
            Reserve the lot
          </span>
          <span className="text-[0.8125rem] text-ink-3">Then record the fee, with its OR and proof.</span>
        </div>
      </div>
    </div>
  );
}
