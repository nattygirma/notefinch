// Gemini's voices, and how Google describes each. The web app's list comes from here too.
export const VOICES: Record<string, string> = {
  Kore: "firm", Puck: "upbeat", Sulafat: "warm", Achird: "friendly", Leda: "youthful", Charon: "informative", Aoede: "breezy", Sadaltager: "knowledgeable", Zephyr: "bright", Algieba: "smooth",
  Vindemiatrix: "gentle", Gacrux: "mature", Achernar: "soft", Iapetus: "clear", Sadachbia: "lively", Zubenelgenubi: "casual", Fenrir: "excitable", Orus: "firm", Callirrhoe: "easy-going", Autonoe: "bright",
  Enceladus: "breathy", Umbriel: "easy-going", Despina: "smooth", Erinome: "clear", Algenib: "gravelly", Rasalgethi: "informative", Laomedeia: "upbeat", Alnilam: "firm", Schedar: "even", Pulcherrima: "forward",
};
export type Pair = { a: string; b: string };
/** A teaches and B asks; on their own, it's A. */
export const DEFAULT: Pair = { a: "Kore", b: "Puck" };
export const voiceOr = (v: unknown, other: string) => (typeof v === "string" && Object.hasOwn(VOICES, v) ? v : other);
