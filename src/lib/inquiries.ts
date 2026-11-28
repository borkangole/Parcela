// Inquiry words and rules shared by the server and the browser.

export const INQUIRY_STATUSES = ["NEW", "FOLLOWING_UP", "RESERVED", "LOST"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export const INQUIRY_STATUS_LABEL: Record<InquiryStatus, string> = {
  NEW: "New",
  FOLLOWING_UP: "Following up",
  RESERVED: "Reserved",
  LOST: "Lost",
};

/** Set by hand. "Reserved" comes from making a contract (Step 7). */
export const MANUAL_STATUSES: InquiryStatus[] = ["NEW", "FOLLOWING_UP", "LOST"];

/** Still being worked on. */
export const isOpen = (s: InquiryStatus) => s === "NEW" || s === "FOLLOWING_UP";

export const INQUIRY_SOURCES = ["WALK_IN", "REFERRAL", "FACEBOOK", "PHONE_CALL", "OTHER"] as const;
export type InquirySource = (typeof INQUIRY_SOURCES)[number];

export const INQUIRY_SOURCE_LABEL: Record<InquirySource, string> = {
  WALK_IN: "Walk-in",
  REFERRAL: "Referral",
  FACEBOOK: "Facebook",
  PHONE_CALL: "Phone call",
  OTHER: "Other",
};

/**
 * One phone number, however it was typed: "0917 555 1234", "+63 917-555-1234" and
 * "639175551234" all become "09175551234". Used to spot the same client twice.
 */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("63") && d.length === 12) d = `0${d.slice(2)}`;
  if (d.length === 10 && d.startsWith("9")) d = `0${d}`;
  return d.length >= 7 ? d : null;
}
