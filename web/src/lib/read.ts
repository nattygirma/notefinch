// Reading files in the browser. Only their text goes to the server.
import { askAi } from "./api";

export type Progress = (message: string, part?: number) => void;
export const ACCEPT = ".pdf,.docx,.pptx,.txt,.md,.csv,.html,.htm,.srt,.vtt,image/*,audio/*,video/*";
export const isSound = (f: File) => /^(audio|video)\//.test(f.type) || /\.(mp3|m4a|wav|ogg|opus|flac|aac|mp4|mov|webm)$/i.test(f.name);
export const isPicture = (f: File) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name);
const MAX_SCANNED = 40;

/** A picture small enough to send: at most 1600 pixels on its long side. */
async function shrink(source: CanvasImageSource, w: number, h: number): Promise<string> {
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const q of [0.8, 0.6, 0.4]) {
    const data = canvas.toDataURL("image/jpeg", q).split(",")[1];
    if (data.length < 600_000 || q === 0.4) return data;
  }
  return "";
}

/** Sends pictures to be read, in groups that fit one request. `pages` makes each one only when it's needed. */
async function readPictures(pages: (() => Promise<string>)[], progress: Progress): Promise<string> {
  let text = "", group: string[] = [], size = 0, done = 0;
  const sendGroup = async () => {
    if (!group.length) return;
    const r = await askAi("/api/read-images", { images: group.map((data) => ({ type: "image/jpeg", data })) });
    text += `\n\n${r.text}`;
    done += group.length;
    group = [];
    size = 0;
    progress(`Read ${done} of ${pages.length} pages`, done / pages.length);
  };
  progress(`Reading ${pages.length === 1 ? "the page" : `${pages.length} pages`}`, 0);
  for (const page of pages) {
    const data = await page();
    if (group.length === 6 || size + data.length > 1_700_000) await sendGroup();
    group.push(data);
    size += data.length;
  }
  await sendGroup();
  return text.trim();
}

export async function readImages(files: File[], progress: Progress): Promise<string> {
  return readPictures(files.map((f) => async () => {
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(f); } catch { throw new Error(`“${f.name}” can't be opened here. Save it as a JPEG and try again.`); }
    return shrink(bitmap, bitmap.width, bitmap.height);
  }), progress);
}

async function readPdf(file: File, progress: Progress): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  let doc;
  try { doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false } as any).promise; }
  catch (e: any) { throw new Error(e?.name === "PasswordException" ? "That PDF has a password. Save a copy without it and try again." : "That PDF can't be opened."); }
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    progress(`Reading page ${n} of ${doc.numPages}`, n / doc.numPages);
    const content = await (await doc.getPage(n)).getTextContent();
    let text = "";
    for (const item of content.items as any[]) if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
    pages.push(text.trim());
  }
  if (pages.join("").length / doc.numPages >= 60) return pages.join("\n\n");
  // Pictures of pages rather than words: a scan. AI reads them.
  if (doc.numPages > MAX_SCANNED) throw new Error(`This PDF is scanned, so it has to be read page by page. Up to ${MAX_SCANNED} pages work; this one has ${doc.numPages}.`);
  return readPictures(pages.map((_, i) => async () => {
    const page = await doc.getPage(i + 1), base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1600 / Math.max(base.width, base.height) });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport } as any).promise;
    return shrink(canvas, canvas.width, canvas.height);
  }), progress);
}

const xml = (bytes: Uint8Array) => new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
/** The text of each paragraph. Word calls them w:p and w:t; PowerPoint, a:p and a:t. */
const paragraphs = (doc: Document) => [...doc.getElementsByTagName("*")].filter((e) => e.localName === "p")
  .map((p) => [...p.getElementsByTagName("*")].filter((e) => ["t", "tab", "br"].includes(e.localName)).map((e) => (e.localName === "t" ? e.textContent : " ")).join("").trim()).filter(Boolean).join("\n");

async function readOffice(file: File): Promise<string> {
  const { unzipSync } = await import("fflate");
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^(word\/document|ppt\/(slides|notesSlides)\/[a-zA-Z]+\d+)\.xml$/.test(f.name) && f.originalSize < 50_000_000 }); }
  catch { throw new Error("That file can't be opened."); }
  if (files["word/document.xml"]) return paragraphs(xml(files["word/document.xml"]));
  const number = (n: string) => Number(/(\d+)\.xml$/.exec(n)![1]);
  return Object.keys(files).filter((n) => n.startsWith("ppt/slides/")).sort((a, b) => number(a) - number(b)).map((n) => {
    const notes = files[`ppt/notesSlides/notesSlide${number(n)}.xml`];
    return `Slide ${number(n)}\n${paragraphs(xml(files[n]))}${notes ? `\nSpeaker notes: ${paragraphs(xml(notes))}` : ""}`;
  }).join("\n\n");
}

/** A document's text. Sound and pictures are read elsewhere. */
export async function readDocument(file: File, progress: Progress): Promise<{ kind: "pdf" | "file"; text: string }> {
  if (file.size > 100_000_000) throw new Error("That file is over 100 MB.");
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") return { kind: "pdf", text: await readPdf(file, progress) };
  if (/\.(docx|pptx)$/i.test(file.name)) return { kind: "file", text: await readOffice(file) };
  if (/\.(doc|ppt|pages|key)$/i.test(file.name)) throw new Error("Save that as a PDF first, then add the PDF.");
  if (/\.(txt|md|csv|html?|srt|vtt)$/i.test(file.name) || file.type.startsWith("text/")) {
    const text = await file.text();
    if (/\.html?$/i.test(file.name)) return { kind: "file", text: new DOMParser().parseFromString(text, "text/html").body?.textContent?.replace(/[ \t]+/g, " ") ?? "" };
    return { kind: "file", text: /\.(srt|vtt)$/i.test(file.name) ? text.replace(/^(WEBVTT.*|\d+|.*-->.*)$/gm, "").replace(/\n+/g, " ") : text };
  }
  throw new Error("Notefinch can't read that kind of file. Try a PDF, Word, PowerPoint, picture, recording or text.");
}
