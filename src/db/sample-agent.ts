// One sample agent with a login, for the empty local demo (npm run demo:empty): Joanna Dela Cruz,
// agent@gmail.com, a selling agent in Consolacion. Never run it on the real system.
//
//   npx tsx src/db/sample-agent.ts "password"
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { user } from "./auth-schema";
import { agentProjects, agents, projects } from "./schema";

const EMAIL = "agent@gmail.com";

async function main() {
  const password = process.argv[2] || "admin123";
  const [site] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, "consolacion"));
  if (!site) throw new Error("No Consolacion yet. Run the seed first.");
  if ((await db.select({ id: user.id }).from(user).where(eq(user.email, EMAIL))).length) {
    console.log(`${EMAIL} is already there.`);
    return;
  }
  const { auth } = await import("@/lib/auth");
  const login = await auth.api.createUser({ body: { name: "Joanna Dela Cruz", email: EMAIL, password, role: "agent" } });
  const [agent] = await db
    .insert(agents)
    .values({ fullName: "Joanna Dela Cruz", phone: "0917 552 1834", email: EMAIL, userId: login.user.id, role: "SELLING" })
    .returning({ id: agents.id });
  await db.insert(agentProjects).values({ agentId: agent.id, projectId: site.id });
  console.log(`Sample agent: Joanna Dela Cruz <${EMAIL}>, sells in Consolacion.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
