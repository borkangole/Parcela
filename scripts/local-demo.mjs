// A demo that runs on this computer with no internet, on its own database ("parcela_demo"),
// so your usual local database is left alone.
//
//   npm run demo:setup        make (or remake) parcela_demo with fresh demo data
//   npm run build             once, while you still have internet
//   npm run demo:empty        same database, but empty: the lots, one office login and one sample agent
//   npm run demo:start        open http://localhost:3000 on the demo data
//
// Logins (password admin123, or the one given to demo:setup): admin@gmail.com,
// agent@gmail.com, lead@gmail.com (demo:empty: the first two only). Remake it right before a demo: dates count from today.
import "dotenv/config";
import { execSync } from "node:child_process";
import pg from "pg";

const NAME = "parcela_demo";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL isn't set in .env.");
const demoUrl = new URL(process.env.DATABASE_URL);
demoUrl.pathname = `/${NAME}`;
const env = { ...process.env, DATABASE_URL: demoUrl.toString() };
const run = (cmd) => execSync(cmd, { stdio: "inherit", env, shell: true });

if (process.argv[2] === "start") {
  console.log(`Parcela on the demo data: http://localhost:3000`);
  run("npx next start -p 3000");
} else {
  // "empty": no buyers, agents, sales or payments, to test every flow from zero.
  const empty = process.argv[2] === "empty";
  const password = (empty ? process.argv[3] : process.argv[2]) || "admin123";
  const server = new URL(process.env.DATABASE_URL);
  server.pathname = "/postgres";
  const client = new pg.Client({ connectionString: server.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${NAME}`);
  await client.end();
  console.log(`Made a fresh ${NAME} database. Loading the ${empty ? "lots" : "demo"}…`);
  run("npm run db:migrate");
  run("npm run db:seed");
  if (empty) {
    run(`npm run create-admin -- "Office Admin" admin@gmail.com "${password}"`);
    run(`npx tsx src/db/sample-agent.ts "${password}"`);
  } else run(`npm run db:demo -- "${password}"`);
  console.log(`\nDone. Next: npm run build (once, online), then npm run demo:start`);
}
