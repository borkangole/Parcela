// Sends the 7 AM email to every agent and admin who has something for today. Run by the
// server's clock every morning (deploy/send-digest.sh). Safe to run twice: Resend drops the
// repeat. To see the emails without sending them:
//
//   npm run email:digest -- --dry             today
//   npm run email:digest -- --dry 2027-01-05  as if it were that day
import "dotenv/config";
import { todayInManila } from "../lib/dates";
import { buildDigests } from "../lib/digest";
import { render, sendEmail } from "../lib/email";

async function main() {
  const dry = process.argv.includes("--dry");
  const today = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? todayInManila();
  const digests = await buildDigests(today);
  const count = { sent: 0, logged: 0, failed: 0 };
  for (const d of digests) {
    if (dry) {
      console.log(`To: ${d.email.to}\nSubject: ${d.email.subject}\n${render(d.email).text}\n${"─".repeat(60)}`);
      continue;
    }
    count[await sendEmail(d.email, d.key)]++;
  }
  console.log(
    dry
      ? `${digests.length} email${digests.length === 1 ? "" : "s"} for ${today} (not sent).`
      : `${today}: ${count.sent} sent, ${count.logged} only logged (no RESEND_API_KEY), ${count.failed} failed.`,
  );
  process.exit(count.failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
