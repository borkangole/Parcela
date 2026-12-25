// Sending email through Resend (resend.com). Set on the server, in .env:
//
//   RESEND_API_KEY   a key with "Sending access" only
//   EMAIL_FROM       the sender, on AAAC's verified domain: "Parcela <notify@aaacparcela.com>"
//   EMAIL_TEST_TO    optional: every email goes to this one address instead, for testing
//
// Without RESEND_API_KEY nothing is sent: each email is written to the log instead, so the
// emails can be tried before AAAC has a domain. Resend only delivers to other people once a
// domain is verified; before that, put the Resend account's own address in EMAIL_TEST_TO.

export type Email = {
  to: string;
  subject: string;
  /** Short lines, each one thing to know or do. */
  lines: { text: string; href?: string }[];
  intro?: string;
  /** The button at the bottom. */
  button?: { label: string; href: string };
};

export type SendResult = "sent" | "logged" | "failed";

/** A full address for a page in Parcela, for links in emails. */
export function appUrl(path: string) {
  const base = (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Plain text, for any mail app, and simple HTML that reads well on a phone. */
export function render(e: Email) {
  const text = [
    e.intro,
    ...e.lines.map((l) => `- ${l.text}${l.href ? `\n  ${appUrl(l.href)}` : ""}`),
    e.button ? `\n${e.button.label}: ${appUrl(e.button.href)}` : "",
    "\nParcela, AAAC Corporation. To stop these emails, turn them off in your account in Parcela.",
  ]
    .filter(Boolean)
    .join("\n");
  const li = (l: Email["lines"][number]) =>
    `<li style="margin:0 0 10px">${l.href ? `<a href="${esc(appUrl(l.href))}" style="color:#111">${esc(l.text)}</a>` : esc(l.text)}</li>`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px 16px;background:#f6f6f4;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e5e2;border-radius:10px;padding:24px">
<p style="margin:0 0 16px;font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#777">Parcela</p>
${e.intro ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(e.intro)}</p>` : ""}
<ul style="margin:0 0 20px;padding-left:20px;font-size:15px;line-height:1.5">${e.lines.map(li).join("")}</ul>
${e.button ? `<a href="${esc(appUrl(e.button.href))}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px">${esc(e.button.label)}</a>` : ""}
</div>
<p style="max-width:560px;margin:12px auto 0;font-size:12px;color:#888;line-height:1.5">AAAC Corporation. To stop these emails, turn them off in your account in Parcela.</p>
</body></html>`;
  return { text, html };
}

/**
 * Sends one email. Never throws: a failed email must not undo the work that caused it.
 * `key` stops the same email going out twice (for 24 hours), e.g. when a job is run again.
 */
export async function sendEmail(e: Email, key?: string): Promise<SendResult> {
  const { text, html } = render(e);
  const apiKey = process.env.RESEND_API_KEY;
  const testTo = process.env.EMAIL_TEST_TO;
  const to = testTo || e.to;
  const subject = testTo ? `[for ${e.to}] ${e.subject}` : e.subject;
  if (!apiKey) {
    console.log(`[email, not sent: no RESEND_API_KEY] To: ${e.to}\nSubject: ${e.subject}\n${text}\n`);
    return "logged";
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: JSON.stringify({ from: process.env.EMAIL_FROM || "Parcela <onboarding@resend.dev>", to: [to], subject, text, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return "sent";
      const body = await res.text();
      // Busy or down: wait and try again. Anything else (a bad address, an unverified domain) won't fix itself.
      if (res.status !== 429 && res.status < 500) {
        console.error(`[email] Not sent to ${e.to} (${res.status}): ${body.slice(0, 300)}`);
        return "failed";
      }
      console.error(`[email] Try ${attempt} to ${e.to} failed (${res.status}).`);
    } catch (err) {
      console.error(`[email] Try ${attempt} to ${e.to} failed: ${(err as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, attempt * 3000));
  }
  return "failed";
}
