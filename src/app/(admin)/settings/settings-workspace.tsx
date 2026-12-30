"use client";

// The Settings page body. Each card saves on its own.
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { type SettingsResult, setAgentsReport, setOpenToAgents, updateContractDefaults, updateProjectDetails } from "@/actions/settings";
import { EmailSwitch, SaveSwitch } from "@/components/account/email-switch";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { SubdivisionPicker, type SubdivisionOption } from "@/components/account/subdivision-picker";
import { Field, Money, Picks, Suffix, Toggle } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { describeRule } from "@/lib/commissions";
import type { ContractDefaults } from "@/lib/contract-defaults";
import { TAX_PARTIES, TAX_PARTY_LABEL, TAXES, type TaxParty } from "@/lib/contracts";
import { addDays } from "@/lib/dates";
import { formatNumber, formatPesoExact } from "@/lib/format";
import { toCentavos } from "@/lib/money";
import type { CommissionRule } from "@/lib/queries/commissions";
import type { ProjectSettings } from "@/lib/queries/settings";
import { addMonths, buildSchedule, checkTerms } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import {
  BALANCE_THROUGH,
  BALANCE_THROUGH_LABEL,
  type BalanceThrough,
  DOWN_PAYMENT_MONTH_CHOICES,
  IN_HOUSE_MONTH_CHOICES,
  MAX_RESERVATION_DAYS,
  monthsLabel,
  RESERVATION_DAY_CHOICES,
} from "@/data/terms";

const peso = (c: number) => formatPesoExact(c / 100);
const EXAMPLE_PRICE = 100_000_000; // ₱1,000,000 in centavos, for the worked example

export function SettingsWorkspace({
  projects,
  subdivisions,
  rule,
  today,
  me,
}: {
  /** Which subdivisions this person sees across the app. */
  subdivisions: { options: SubdivisionOption[]; picked: string[] };
  /** Every subdivision: each has its own standard terms and details. */
  projects: ProjectSettings[];
  rule: CommissionRule;
  today: string;
  me: { name: string; email: string; role: string; emails: boolean };
}) {
  return (
    <div className="space-y-6">
      {subdivisions.options.length > 1 ? (
        <Card title="Subdivisions you see" id="subdivisions">
          <p className="-mt-1 mb-4 text-[0.8125rem] text-grey">
            The dashboard, lots and maps, contracts, payments, commissions, the calendar and reports show what you pick here.
          </p>
          <SubdivisionPicker options={subdivisions.options} picked={subdivisions.picked} />
        </Card>
      ) : null}

      {projects.length ? (
        projects.map((project) => (
          <TermsCard
            key={project.id}
            projectId={project.id}
            projectName={project.name}
            defaults={project.defaults}
            saved={project.defaultsSaved}
            today={today}
          />
        ))
      ) : (
        <Card title="Standard contract terms">
          <p className="text-[0.875rem] text-grey">The project isn&apos;t set up yet. Run the seed first.</p>
        </Card>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <Card title="Your account" id="account">
          <dl className="mb-6 grid gap-x-6 gap-y-3 text-[0.8125rem] sm:grid-cols-3">
            <Info k="Name" v={me.name} />
            <Info k="Email" v={me.email} />
            <Info k="Role" v={me.role} />
          </dl>
          <div className="mb-6 border-b border-border/80 pb-6">
            <p className="mb-1 text-[0.875rem] font-medium text-ink">Emails</p>
            <EmailSwitch
              on={me.emails}
              what="At 7 AM, the office's list for the day: reservations to confirm, payments to verify, notices due, new defaults. Only on days with something on it."
            />
          </div>
          <ChangePasswordForm />
        </Card>
        <div className="min-w-0 space-y-6">
          <Card title="Commission" link={{ href: "/commissions", label: "Commissions" }}>
            <p className="text-[0.875rem] text-ink">{describeRule(rule)}.</p>
            <p className="mt-2 text-[0.8125rem] text-grey">
              Change it on the Commissions page, where you can see what it affects. An agent&apos;s own rate is set on the Agents
              page.
            </p>
          </Card>
          {projects.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────── Standard contract terms ───────────────────────────

type Form = Record<
  | "reservationFee"
  | "reservationDays"
  | "downPaymentPercent"
  | "downPaymentMonths"
  | "dpInterestRate"
  | "dpInterestFreeMonths"
  | "termMonths"
  | "cashDiscountPercent"
  | "interestRate"
  | "penaltyRate"
  | "secondNoticeDays"
  | "thirdNoticeDays"
  | "finalNoticeDays",
  string
>;

const toForm = (d: ContractDefaults): Form => ({
  reservationFee: String(d.reservationFee),
  reservationDays: String(d.reservationDays),
  downPaymentPercent: String(d.downPaymentPercent),
  downPaymentMonths: String(d.downPaymentMonths),
  dpInterestRate: String(d.dpInterestRate),
  dpInterestFreeMonths: String(d.dpInterestFreeMonths),
  termMonths: String(d.termMonths),
  cashDiscountPercent: String(d.cashDiscountPercent),
  interestRate: String(d.interestRate),
  penaltyRate: String(d.penaltyRate),
  secondNoticeDays: String(d.secondNoticeDays),
  thirdNoticeDays: String(d.thirdNoticeDays),
  finalNoticeDays: String(d.finalNoticeDays),
});

function TermsCard({
  projectId,
  projectName,
  defaults,
  saved,
  today,
}: {
  projectId: string;
  projectName: string;
  defaults: ContractDefaults;
  saved: boolean;
  today: string;
}) {
  const [form, setForm] = useState<Form>(() => toForm(defaults));
  const [rfInDp, setRfInDp] = useState(defaults.reservationInDownPayment);
  const [through, setThrough] = useState<BalanceThrough>(defaults.balanceThrough);
  const inHouse = through === "IN_HOUSE";
  const [taxes, setTaxes] = useState<Record<(typeof TAXES)[number][0], TaxParty>>({
    cgtPaidBy: defaults.cgtPaidBy,
    dstPaidBy: defaults.dstPaidBy,
    transferTaxPaidBy: defaults.transferTaxPaidBy,
    registrationFeesPaidBy: defaults.registrationFeesPaidBy,
  });
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const dirty =
    JSON.stringify(form) !== JSON.stringify(toForm(defaults)) ||
    rfInDp !== defaults.reservationInDownPayment ||
    through !== defaults.balanceThrough ||
    TAXES.some(([k]) => taxes[k] !== defaults[k]);

  // The worked example: what a ₱1,000,000 lot would cost under these terms.
  const rf = toCentavos(form.reservationFee || "0");
  const days = Math.floor(Number(form.reservationDays));
  const dpMonths = Math.floor(Number(form.downPaymentMonths));
  // A Pag-IBIG or bank loan pays the balance in one go; only in-house can be monthly.
  const term = inHouse ? Math.floor(Number(form.termMonths)) : 0;
  const numbersOk =
    rf !== null &&
    [form.downPaymentPercent, form.interestRate, form.penaltyRate, form.dpInterestRate, form.dpInterestFreeMonths].every(
      (s) => s.trim() !== "" && Number.isFinite(Number(s)),
    ) &&
    days >= 1 &&
    dpMonths >= 1 &&
    term >= 0;
  const example = (() => {
    if (!numbersOk) return null;
    const dpFirst = addDays(today, days);
    const terms = {
      price: EXAMPLE_PRICE,
      reservationFee: Number(rf),
      reservationInDownPayment: rfInDp,
      downPayment: Math.round((EXAMPLE_PRICE * Number(form.downPaymentPercent)) / 100),
      downPaymentMonths: dpMonths,
      downPaymentInterestRate: dpMonths > Number(form.dpInterestFreeMonths) ? Number(form.dpInterestRate) : 0,
      termMonths: term,
      interestRate: Number(form.interestRate),
      reservedOn: today,
      downPaymentFirstDue: dpFirst,
      balanceFirstDue: addMonths(dpFirst, dpMonths),
      balanceThrough: through,
    };
    const problem = checkTerms(terms);
    if (problem) return { problem };
    return { terms, schedule: buildSchedule(terms) };
  })();

  return (
    <Card
      title={`Standard contract terms · ${projectName}`}
      aside={
        saved ? null : (
          <span className="rounded-full border border-silver px-2.5 py-0.5 text-[0.6875rem] font-medium text-grey">
            From your contracts, not confirmed
          </span>
        )
      }
    >
      <p className="-mt-1 mb-6 text-[0.8125rem] text-grey">
        Every new contract in {projectName} starts from these, and can still be changed on the contract itself. Contracts
        already made keep their own terms.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          start(async () => {
            const r = await updateContractDefaults({
              projectId,
              reservationFee: Number(rf === null ? NaN : Number(rf) / 100),
              reservationDays: form.reservationDays,
              downPaymentPercent: form.downPaymentPercent,
              reservationInDownPayment: rfInDp,
              downPaymentMonths: form.downPaymentMonths,
              dpInterestRate: form.dpInterestRate,
              dpInterestFreeMonths: form.dpInterestFreeMonths,
              balanceThrough: through,
              termMonths: form.termMonths,
              cashDiscountPercent: form.cashDiscountPercent,
              interestRate: form.interestRate,
              penaltyRate: form.penaltyRate,
              secondNoticeDays: form.secondNoticeDays,
              thirdNoticeDays: form.thirdNoticeDays,
              finalNoticeDays: form.finalNoticeDays,
              ...taxes,
            });
            setResult(r);
          });
        }}
      >
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="grid content-start gap-x-10 gap-y-7 xl:grid-cols-2">
            <Group title="Reservation">
              <Field label="Reservation fee" htmlFor="t-rf">
                <Money id="t-rf" value={form.reservationFee} onChange={set("reservationFee")} />
              </Field>
              <Field
                label="Holds the lot for"
                htmlFor="t-days"
                note={`Then the first down payment is due. ${MAX_RESERVATION_DAYS} days at most.`}
              >
                <Suffix id="t-days" value={form.reservationDays} onChange={set("reservationDays")} suffix="days" />
                <Picks
                  label="Holds the lot for"
                  options={RESERVATION_DAY_CHOICES.map((n) => [n, `${n} days`] as const)}
                  value={RESERVATION_DAY_CHOICES.find((n) => form.reservationDays === String(n)) ?? null}
                  onPick={(n) => set("reservationDays")(String(n))}
                />
              </Field>
            </Group>

            <Group title="Down payment">
              <Field label="Down payment" htmlFor="t-dp">
                <Suffix id="t-dp" value={form.downPaymentPercent} onChange={set("downPaymentPercent")} suffix="% of price" />
              </Field>
              <Field label="Paid over" htmlFor="t-dpm" note="Monthly. The buyer picks 12, 16, 18 or 24 months.">
                <Suffix id="t-dpm" value={form.downPaymentMonths} onChange={set("downPaymentMonths")} suffix="months" />
                <Picks
                  label="Down payment over"
                  options={DOWN_PAYMENT_MONTH_CHOICES.map((n) => [n, monthsLabel(n)] as const)}
                  value={DOWN_PAYMENT_MONTH_CHOICES.find((n) => form.downPaymentMonths === String(n)) ?? null}
                  onPick={(n) => set("downPaymentMonths")(String(n))}
                />
              </Field>
              <Field label="Interest" htmlFor="t-dpi" note="On what's still owed, in equal monthly payments. 0 for none.">
                <Suffix id="t-dpi" value={form.dpInterestRate} onChange={set("dpInterestRate")} suffix="% a month" />
              </Field>
              <Field label="No interest up to" htmlFor="t-dpf" note="Months. Longer down payments pay the interest.">
                <Suffix id="t-dpf" value={form.dpInterestFreeMonths} onChange={set("dpInterestFreeMonths")} suffix="months" />
              </Field>
              <label className="flex items-center gap-2 text-[0.8125rem] text-ink sm:col-span-2">
                <input type="checkbox" className="size-4 accent-ink" checked={rfInDp} onChange={(e) => setRfInDp(e.target.checked)} />
                The reservation fee counts toward the down payment
              </label>
            </Group>

            <Group title="Balance">
              <div className="space-y-1.5 sm:col-span-2">
                <p className="text-[0.8125rem] font-medium text-ink">Paid through</p>
                <Toggle
                  value={through}
                  onChange={(v) => setThrough(v as BalanceThrough)}
                  options={BALANCE_THROUGH.map((b) => [b, BALANCE_THROUGH_LABEL[b]])}
                />
                <p className="text-[0.75rem] text-grey">
                  {inHouse
                    ? "The buyer pays AAA Realty, after the down payment."
                    : "The loan pays the balance in one go, after the down payment months."}
                </p>
              </div>
              {inHouse ? (
                <Field label="Monthly payments" htmlFor="t-term" note="0 = the balance in one payment.">
                  <Suffix id="t-term" value={form.termMonths} onChange={set("termMonths")} suffix="months" />
                  <Picks
                    label="In-house over"
                    options={IN_HOUSE_MONTH_CHOICES.map((n) => [n, monthsLabel(n)] as const)}
                    value={IN_HOUSE_MONTH_CHOICES.find((n) => form.termMonths === String(n)) ?? null}
                    onPick={(n) => set("termMonths")(String(n))}
                  />
                </Field>
              ) : null}
              <Field label="Interest" htmlFor="t-int">
                <Suffix id="t-int" value={form.interestRate} onChange={set("interestRate")} suffix="% a year" />
              </Field>
              <Field label="Late penalty" htmlFor="t-pen" note="On amounts past due.">
                <Suffix id="t-pen" value={form.penaltyRate} onChange={set("penaltyRate")} suffix="% a month" />
              </Field>
              <Field label="Cash discount" htmlFor="t-cash" note="For a buyer who pays it all at once.">
                <Suffix id="t-cash" value={form.cashDiscountPercent} onChange={set("cashDiscountPercent")} suffix="% off" />
              </Field>
            </Group>

            <Group title="Notices before forfeiting">
              <Field label="2nd notice" htmlFor="t-n2" note="After the 1st notice.">
                <Suffix id="t-n2" value={form.secondNoticeDays} onChange={set("secondNoticeDays")} suffix="days" />
              </Field>
              <Field label="3rd notice" htmlFor="t-n3" note="After the 1st notice.">
                <Suffix id="t-n3" value={form.thirdNoticeDays} onChange={set("thirdNoticeDays")} suffix="days" />
              </Field>
              <Field label="Then time to pay" htmlFor="t-n4" note="After the 3rd notice, before you can forfeit.">
                <Suffix id="t-n4" value={form.finalNoticeDays} onChange={set("finalNoticeDays")} suffix="days" />
              </Field>
              <p className="text-[0.75rem] text-grey sm:col-span-2">
                These apply to every contract, from the next notice you send.
              </p>
            </Group>

            <div>
              <h3 className="mb-1 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">Who pays at transfer</h3>
              <ul className="divide-y divide-border/60">
                {TAXES.map(([key, label]) => (
                  <li key={key} className="flex flex-col items-start gap-2 py-2.5">
                    <span className="text-[0.875rem] text-ink">{label}</span>
                    <Toggle
                      value={taxes[key]}
                      onChange={(v) => setTaxes({ ...taxes, [key]: v as TaxParty })}
                      options={TAX_PARTIES.map((p) => [p, TAX_PARTY_LABEL[p]])}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* The worked example */}
          <aside className="h-fit rounded-md bg-muted/60 p-5 lg:sticky lg:top-6">
            <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">On a ₱1,000,000 lot</p>
            {!example ? (
              <p className="mt-3 text-[0.8125rem] text-grey">Fill in every number to see the example.</p>
            ) : "problem" in example ? (
              <p className="mt-3 text-[0.8125rem] text-cherry">{example.problem}</p>
            ) : (
              <Example terms={example.terms} schedule={example.schedule} />
            )}
          </aside>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 border-t border-border/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p role="status" className={cn("text-[0.8125rem]", result && !result.ok ? "text-cherry" : "text-ink")}>
            {result ? (result.ok ? result.message : result.error) : null}
          </p>
          <div className="flex justify-end gap-2">
            {dirty ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  setForm(toForm(defaults));
                  setRfInDp(defaults.reservationInDownPayment);
                  setThrough(defaults.balanceThrough);
                  setTaxes({
                    cgtPaidBy: defaults.cgtPaidBy,
                    dstPaidBy: defaults.dstPaidBy,
                    transferTaxPaidBy: defaults.transferTaxPaidBy,
                    registrationFeesPaidBy: defaults.registrationFeesPaidBy,
                  });
                  setResult(null);
                }}
              >
                Undo changes
              </Button>
            ) : null}
            <Button type="submit" disabled={pending || (!dirty && saved) || !example || "problem" in example}>
              {pending ? "Saving…" : saved || dirty ? "Save terms" : "Confirm these terms"}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

function Example({
  terms,
  schedule,
}: {
  terms: {
    reservationFee: number;
    reservationInDownPayment: boolean;
    downPaymentMonths: number;
    termMonths: number;
  };
  schedule: ReturnType<typeof buildSchedule>;
}) {
  const dpLines = schedule.lines.filter((l) => l.kind === "DOWN_PAYMENT");
  const dpTotal = dpLines.reduce((s, l) => s + l.amount, 0);
  const balance = schedule.lines.filter((l) => l.kind === "MONTHLY" || l.kind === "BALANCE");
  return (
    <dl className="mt-3 space-y-2 text-[0.8125rem]">
      {terms.reservationFee > 0 ? <Line k="Reservation fee" v={peso(terms.reservationFee)} /> : null}
      {dpTotal > 0 ? (
        <Line
          k={`${terms.reservationInDownPayment && terms.reservationFee > 0 ? "Rest of down payment" : "Down payment"}${
            dpLines.length > 1 ? `, ${dpLines.length} months` : ""
          }`}
          v={dpLines.length > 1 ? `${dpLines.length} × ${peso(dpLines[0].amount)}` : peso(dpTotal)}
        />
      ) : null}
      {terms.termMonths > 0 ? (
        <Line k={`Then ${formatNumber(terms.termMonths)} months`} v={`${peso(schedule.monthly)} a month`} />
      ) : balance.length ? (
        <Line k={`Then ${balance[0].label.replace("Balance", "the balance")}`} v={peso(balance[0].amount)} />
      ) : null}
      {schedule.interest > 0 ? <Line k="Interest in total" v={peso(schedule.interest)} /> : null}
      <div className="border-t border-border/80 pt-2">
        <Line k="Buyer pays in all" v={peso(schedule.total)} strong />
      </div>
    </dl>
  );
}

// ─────────────────────────── Project ───────────────────────────

function ProjectCard({ project }: { project: ProjectSettings }) {
  const [name, setName] = useState(project.name);
  const [location, setLocation] = useState(project.location ?? "");
  const [notes, setNotes] = useState(project.notes ?? "");
  const [ownerName, setOwnerName] = useState(project.ownerName ?? "");
  const [result, setResult] = useState<SettingsResult | null>(null);
  const [pending, start] = useTransition();
  const dirty =
    name !== project.name ||
    location !== (project.location ?? "") ||
    notes !== (project.notes ?? "") ||
    ownerName !== (project.ownerName ?? "");

  return (
    <Card title={`Subdivision · ${project.name}`}>
      <dl className="mb-5 space-y-1 text-[0.8125rem]">
        <Line k="Area" v={`${formatNumber(project.grossArea)} sq.m.`} />
        <Line k="Lots for sale" v={String(project.saleableLots)} />
      </dl>
      <div className="mb-5 border-y border-border/60 py-4">
        <p className="mb-1 text-[0.875rem] font-medium text-ink">Open to agents</p>
        <SaveSwitch
          key={`${project.id}-${project.openToAgents}`}
          on={project.openToAgents}
          label={`Open ${project.name} to agents`}
          what={
            project.openToAgents
              ? "Agents assigned here see its lots and add inquiries."
              : "Off: only the office sees it. Turn on when it's ready to sell."
          }
          save={(open) => setOpenToAgents(project.id, open)}
        />
        <p className="mt-4 mb-1 text-[0.875rem] font-medium text-ink">Agents report reservations</p>
        <SaveSwitch
          key={`${project.id}-${project.agentsReport}`}
          on={project.agentsReport}
          label={`Agents can report reservations in ${project.name}`}
          what={
            project.agentsReport
              ? "Agents can hold a lot and report the reservation fee they collected. The office confirms it."
              : "Off: agents bring leads (inquiries). The office reserves the lot when the buyer pays."
          }
          save={(on) => setAgentsReport(project.id, on)}
        />
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          start(async () => setResult(await updateProjectDetails({ projectId: project.id, name, location, notes, ownerName })));
        }}
      >
        <Field label="Name" htmlFor="p-name">
          <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9" />
        </Field>
        <Field label="Location" htmlFor="p-location">
          <Input id="p-location" value={location} onChange={(e) => setLocation(e.target.value)} className="h-9" />
        </Field>
        <Field label="Notes" htmlFor="p-notes">
          <Textarea
            id="p-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="e.g. DHSUD license number, title number"
          />
        </Field>
        <Field label="Owner, signs receipts" htmlFor="p-owner">
          <Input
            id="p-owner"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            className="h-9"
            placeholder="Full name, as signed"
          />
        </Field>
        <div className="flex items-center justify-between gap-3">
          <p role="status" className={cn("text-[0.8125rem]", result && !result.ok ? "text-cherry" : "text-ink")}>
            {result ? (result.ok ? result.message : result.error) : null}
          </p>
          <Button type="submit" variant="outline" disabled={pending || !dirty}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
      <p className="mt-4 text-[0.75rem] text-grey">Lots, blocks and areas come from the subdivision plan and can&apos;t be changed here.</p>
    </Card>
  );
}

// ─────────────────────────── Pieces ───────────────────────────

function Card({
  title,
  id,
  aside,
  link,
  children,
}: {
  title: string;
  id?: string;
  aside?: React.ReactNode;
  link?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 rounded-lg border border-border/80 bg-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold text-ink">{title}</h2>
        {aside}
        {link ? (
          <Link href={link.href} className="inline-flex items-center gap-1 text-[0.8125rem] text-grey hover:text-ink">
            {link.label}
            <ArrowUpRight className="size-3.5" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-grey">{k}</dt>
      <dd className={cn("text-right whitespace-nowrap text-ink tabular-nums", strong && "font-semibold")}>{v}</dd>
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-grey">{k}</dt>
      <dd className="truncate text-ink">{v}</dd>
    </div>
  );
}
