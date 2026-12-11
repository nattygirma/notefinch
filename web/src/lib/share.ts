// Saving a copy of a set a friend shared. Each account's Notefinch is its own private copy at its own address, so the
// friend's page sends you to yours, which reads what the link shows and keeps it.

const HOME = "https://notefinch.appkeep.app";
const local = /^(localhost|127\.0\.0\.1)$|\.localhost$/.test(location.hostname);

/** Where "Save to my Notefinch" goes: whoever's signed in there gets their own copy. */
export const saveLink = () => `${local ? "" : HOME}/save?from=${encodeURIComponent(location.origin + location.pathname)}`;

/** Where a shared link's set can be read, or null if it isn't one of ours. */
export function publicAddress(link: string): string | null {
  let u: URL;
  try { u = new URL(link); } catch { return null; }
  const token = /^\/s\/([0-9a-f]{32})\/?$/.exec(u.pathname)?.[1];
  const ours = u.origin === location.origin || (u.protocol === "https:" && /(^|\.)appkeep\.app$/.test(u.hostname) && !u.port);
  return token && ours && !u.username ? `${u.origin}/public/${token}` : null;
}

export type Shared = { title: string; notes: string; cards: { front: string; back: string }[] };
/** It comes from someone else's copy, so only what a set is made of is kept. */
export async function readShared(link: string): Promise<Shared | null> {
  const from = publicAddress(link);
  if (!from) return null;
  const res = await fetch(from, { credentials: "omit", redirect: "error" }).catch(() => null);
  if (!res?.ok) return null;
  const d: any = await res.json().catch(() => null);
  if (!d || typeof d.title !== "string") return null;
  const cards = (Array.isArray(d.cards) ? d.cards : []).filter((k: any) => typeof k?.front === "string" && typeof k?.back === "string").slice(0, 1000).map((k: any) => ({ front: k.front, back: k.back }));
  return { title: d.title.slice(0, 160), notes: typeof d.notes === "string" ? d.notes.slice(0, 200_000) : "", cards };
}
