// Recognising database errors. Drizzle wraps the Postgres error ("Failed query: …"), so
// look at the original underneath as well.

/** Did this fail because a unique rule (constraint or unique index) with this name was broken? */
export function brokeUniqueRule(err: unknown, name: string): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const pg = e as { code?: string; constraint?: string; message?: string };
    if (pg.code === "23505" && (pg.constraint === name || pg.message?.includes(name))) return true;
  }
  return false;
}
