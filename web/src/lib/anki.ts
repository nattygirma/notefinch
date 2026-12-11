// Anki deck files (.apkg, .colpkg): a zip around an SQLite database. It's read here in the browser, with sql.js, and
// only the cards' words go to the server. Review history and pictures don't come along.
import { cloze, fromHtml, type Pair } from "./cards.ts";

type Type = { cloze: boolean; fields: string[]; sides: { front: string; back: string }[] };
export type Note = { type: string; fields: string[] };

/** Fills in an Anki card template. */
function render(template: string, values: Record<string, string>): string {
  let t = template.replace(/<!--[\s\S]*?-->/g, "");
  // {{#Field}}shown if it has something{{/Field}}, {{^Field}}shown if it doesn't{{/Field}}. Inner ones first.
  for (let before = ""; before !== t; ) {
    before = t;
    t = t.replace(/\{\{([#^])([^{}]+)\}\}((?:(?!\{\{[#^/])[\s\S])*?)\{\{\/\2\}\}/g, (_, sign, name, inside) => ((!!values[name.trim()]?.trim()) === (sign === "#") ? inside : ""));
  }
  return t.replace(/\{\{([^{}]+)\}\}/g, (_, name) => {
    // "type:Field", "hint:Field" and the like are ways of showing a field.
    const field = String(name).split(":").pop()!.trim();
    return /^(FrontSide|Tags|Type|Deck|Subdeck|Card|CardFlag)$/.test(field) ? "" : values[field] ?? "";
  });
}

export function ankiCards(notes: Note[], types: Record<string, Type>): { cards: Pair[]; pictures: number } {
  const cards: Pair[] = [];
  let pictures = 0;
  for (const n of notes) {
    const t = types[n.type];
    const gap = n.fields.findIndex((f) => /\{\{c\d+::/.test(f));
    let made: Pair[];
    if (gap >= 0 && t?.cloze !== false) made = cloze(fromHtml(n.fields[gap]), n.fields.filter((_, i) => i > gap).map(fromHtml).filter(Boolean).slice(0, 2).join("\n"));
    else if (t?.sides.length) {
      const values = Object.fromEntries(t.fields.map((f, i) => [f, n.fields[i] ?? ""]));
      made = t.sides.map((s) => ({ front: fromHtml(render(s.front, values)).slice(0, 1000), back: fromHtml(render(s.back, values)).slice(0, 2000) }));
    } else made = [{ front: fromHtml(n.fields[0] ?? "").slice(0, 1000), back: n.fields.slice(1).map(fromHtml).filter(Boolean).join("\n").slice(0, 2000) }];
    if (n.fields.some((f) => /<img\b/i.test(f))) pictures++;
    cards.push(...made.filter((k) => k.front && k.back));
  }
  return { cards, pictures };
}

/** The first two texts in one of Anki's packed template records: the front, then the back. */
function packed(b: Uint8Array): { front: string; back: string } {
  const out = ["", ""];
  const num = (at: number): [number, number] => { let v = 0, s = 0; for (;;) { const x = b[at++]; v += (x & 127) * 2 ** s; s += 7; if (x < 128 || at >= b.length) return [v, at]; } };
  for (let i = 0; i < b.length; ) {
    let key: number, len: number;
    [key, i] = num(i);
    if ((key & 7) === 0) [, i] = num(i);
    else if ((key & 7) === 5) i += 4;
    else if ((key & 7) === 1) i += 8;
    else if ((key & 7) === 2) { [len, i] = num(i); if (key >> 3 <= 2) out[(key >> 3) - 1] = new TextDecoder().decode(b.subarray(i, i + len)); i += len; }
    else break;
  }
  return { front: out[0], back: out[1] };
}

type Rows = (sql: string) => any[][];
/** The kinds of note in a collection. Anki keeps them as JSON in its older files and as tables in newer ones. */
function noteTypes(rows: Rows): Record<string, Type> {
  const types: Record<string, Type> = {};
  try {
    const models = JSON.parse(String(rows("SELECT models FROM col")[0]?.[0] || "{}"));
    for (const [id, m] of Object.entries<any>(models)) types[id] = { cloze: m.type === 1, fields: m.flds.map((f: any) => f.name), sides: m.tmpls.map((t: any) => ({ front: t.qfmt, back: t.afmt })) };
  } catch {}
  if (Object.keys(types).length) return types;
  try {
    for (const [id, name] of rows("SELECT CAST(ntid AS TEXT), name FROM fields ORDER BY ntid, ord")) (types[id] ??= { cloze: false, fields: [], sides: [] }).fields.push(String(name));
    for (const [id, config] of rows("SELECT CAST(ntid AS TEXT), config FROM templates ORDER BY ntid, ord")) types[id]?.sides.push(packed(config as Uint8Array));
    for (const t of Object.values(types)) t.cloze = t.sides.some((s) => /\{\{cloze:/.test(s.front));
  } catch { return {}; }
  return types;
}

export function readCollection(rows: Rows) {
  const notes = rows("SELECT CAST(mid AS TEXT), flds FROM notes ORDER BY id").map(([type, flds]) => ({ type: String(type), fields: String(flds).split("\x1f") }));
  return ankiCards(notes, noteTypes(rows));
}

export async function readAnki(file: File): Promise<{ cards: Pair[]; pictures: number }> {
  if (file.size > 400_000_000) throw new Error("That deck is over 400 MB. In Anki, export it again without its media.");
  const { unzipSync } = await import("fflate");
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^collection\.anki(2|21|21b)$/.test(f.name) && f.originalSize < 400_000_000 }); }
  catch { throw new Error("That deck can't be opened. Export it from Anki again."); }
  let db = files["collection.anki21"] ?? files["collection.anki2"];
  // The newest format comes with an older one that only says to update Anki.
  if (files["collection.anki21b"]) db = (await import("fzstd")).decompress(files["collection.anki21b"]);
  if (!db) throw new Error("There isn't an Anki deck in that file.");
  const [{ default: start }, { default: wasm }] = await Promise.all([import("sql.js"), import("sql.js/dist/sql-wasm-browser.wasm?url")]);
  const SQL = await start({ locateFile: () => wasm });
  let open;
  try {
    open = new SQL.Database(db);
    return readCollection((sql) => open!.exec(sql)[0]?.values ?? []);
  } catch (e) { console.error(e); throw new Error("That deck can't be read. In Anki, export it again and turn on support for older versions."); }
  finally { open?.close(); }
}
