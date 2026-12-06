"use client";

// One buyer on a form: pick someone already in Parcela, or type a new person's details.
// Used for the other buyers on a new contract, and for adding one to a contract later.
import { Field, Select, Toggle } from "@/components/forms/fields";
import { Input } from "@/components/ui/input";

export type BuyerChoice = { id: string; fullName: string; phone: string | null };

export type BuyerEntry = {
  mode: "new" | "existing";
  id: string;
  fullName: string;
  phone: string;
  email: string;
  address: string;
};

export const emptyBuyer = (): BuyerEntry => ({ mode: "new", id: "", fullName: "", phone: "", email: "", address: "" });

/** Enough to save: someone picked, or a name typed. */
export const buyerReady = (b: BuyerEntry) => (b.mode === "existing" ? Boolean(b.id) : b.fullName.trim().length >= 2);

/** What the server expects for one buyer. */
export function buyerPayload(b: BuyerEntry) {
  return b.mode === "existing"
    ? { id: b.id, fullName: "", phone: "", email: "", address: "" }
    : { fullName: b.fullName, phone: b.phone, email: b.email, address: b.address };
}

/**
 * The fields for one buyer. `taken` are buyers already on the form or the contract, left out
 * of the list so nobody is named twice. `idPrefix` keeps each set's field ids apart.
 */
export function BuyerEntryFields({
  entry,
  onChange,
  buyers,
  taken = [],
  idPrefix,
  label = "Buyer",
}: {
  entry: BuyerEntry;
  onChange: (b: BuyerEntry) => void;
  buyers: BuyerChoice[];
  taken?: string[];
  idPrefix: string;
  label?: string;
}) {
  const choices = buyers.filter((b) => b.id === entry.id || !taken.includes(b.id));
  const set = (k: keyof BuyerEntry) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    onChange({ ...entry, [k]: e.target.value });
  return (
    <div className="space-y-4">
      {choices.length ? (
        <Toggle
          value={entry.mode}
          onChange={(v) => onChange({ ...entry, mode: v as BuyerEntry["mode"] })}
          options={[
            ["new", "New buyer"],
            ["existing", "Existing buyer"],
          ]}
        />
      ) : null}
      {entry.mode === "existing" && choices.length ? (
        <Field label={label} htmlFor={`${idPrefix}-pick`}>
          <Select id={`${idPrefix}-pick`} value={entry.id} onChange={set("id")} required>
            <option value="" disabled>
              Pick a buyer
            </option>
            {choices.map((b) => (
              <option key={b.id} value={b.id}>
                {b.fullName}
                {b.phone ? ` · ${b.phone}` : ""}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor={`${idPrefix}-name`}>
            <Input id={`${idPrefix}-name`} value={entry.fullName} onChange={set("fullName")} required className="h-9" />
          </Field>
          <Field label="Phone" htmlFor={`${idPrefix}-phone`}>
            <Input id={`${idPrefix}-phone`} type="tel" value={entry.phone} onChange={set("phone")} className="h-9" />
          </Field>
          <Field label="Email" htmlFor={`${idPrefix}-email`}>
            <Input id={`${idPrefix}-email`} type="email" value={entry.email} onChange={set("email")} className="h-9" />
          </Field>
          <Field label="Address" htmlFor={`${idPrefix}-address`}>
            <Input id={`${idPrefix}-address`} value={entry.address} onChange={set("address")} className="h-9" />
          </Field>
        </div>
      )}
    </div>
  );
}
