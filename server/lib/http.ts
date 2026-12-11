export class HttpError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(status: number, message: string, data?: Record<string, unknown>) { super(message); this.status = status; this.data = data; }
}
export const notFound = (what = "Page") => new HttpError(404, `${what} not found`);
export const forbidden = (msg = "You don't have permission to do that.") => new HttpError(403, msg);
export const bad = (msg: string) => new HttpError(422, msg);
export const int = (v: unknown, fallback = 0) => {
  const n = parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : fallback;
};
