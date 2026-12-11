// Thin helpers over env.DB (D1-compatible SQLite, private to each buyer).

export type Row = Record<string, any>;

export async function all<T = Row>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  const r = await db.prepare(sql).bind(...params.map(norm)).all<T>();
  return r.results ?? [];
}

export async function first<T = Row>(db: D1Database, sql: string, ...params: unknown[]): Promise<T | null> {
  return (await db.prepare(sql).bind(...params.map(norm)).first<T>()) ?? null;
}

export async function run(db: D1Database, sql: string, ...params: unknown[]) {
  const r = await db.prepare(sql).bind(...params.map(norm)).run();
  return { id: Number(r.meta.last_row_id), changes: Number(r.meta.changes) };
}

export const stmt = (db: D1Database, sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params.map(norm));

/** D1 rejects undefined and booleans; store booleans as 0/1 and objects as JSON. */
function norm(v: unknown) {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v !== null && typeof v === "object" && !(v instanceof ArrayBuffer) && !ArrayBuffer.isView(v)) return JSON.stringify(v);
  return v;
}

/** UTC timestamp in the format the schema uses. */
export const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");

export function json<T = any>(v: unknown, fallback: T): T {
  if (v === null || v === undefined || v === "") return fallback;
  if (typeof v !== "string") return v as T;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

/** INSERT a row from an object; returns the new id. */
export async function insert(db: D1Database, table: string, data: Row): Promise<number> {
  const cols = Object.keys(data);
  const r = await run(db, `INSERT INTO ${table} (${cols.map(q).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => data[c]));
  return r.id;
}

/** UPDATE columns of one row by id. */
export async function update(db: D1Database, table: string, id: number, data: Row) {
  const cols = Object.keys(data);
  if (!cols.length) return;
  await run(db, `UPDATE ${table} SET ${cols.map((c) => `${q(c)} = ?`).join(", ")} WHERE id = ?`, ...cols.map((c) => data[c]), id);
}

const q = (c: string) => (/^[a-z_][a-z0-9_]*$/.test(c) && c !== "from" ? c : `"${c.replace(/"/g, '""')}"`);

/**
 * D1 allows at most 100 bound values per statement, so IN lists over many ids
 * must be split. Keep chunks well under that to leave room for other params.
 */
export const MAX_IN = 80;
export function chunks<T>(list: T[], size = MAX_IN): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** `?, ?, ?` for an IN list. */
export const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");
