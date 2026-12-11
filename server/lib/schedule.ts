// When a flashcard comes back: FSRS (ts-fsrs), the scheduler Anki uses today.
import { createEmptyCard, fsrs, type Card, type Grade } from "ts-fsrs";

export const GRADES = [1, 2, 3, 4] as const; // again, hard, good, easy

export type Saved = { due: string; last_review?: string } & Omit<Card, "due" | "last_review">;

const load = (saved: Saved | null, now: Date): Card => saved
  ? { ...saved, due: new Date(saved.due), last_review: saved.last_review ? new Date(saved.last_review) : undefined }
  : createEmptyCard(now);

/** Whole days left until an exam (YYYY-MM-DD), or null when there's none ahead. */
export function daysLeft(exam: string | null | undefined, now: Date): number | null {
  if (!exam) return null;
  const days = Math.ceil((Date.parse(`${exam}T00:00:00Z`) - now.getTime()) / 86_400_000);
  return days >= 1 ? days : null;
}

const scheduler = (fuzz: boolean) => fsrs({ enable_fuzz: fuzz, maximum_interval: 365 });

/**
 * An exam ahead brings a card back the day before it at the latest. Twelve hours before the day starts in London is
 * before the exam in every time zone. In the last few hours there's nothing left to plan.
 */
function beforeExam(due: Date, now: Date, exam: string | null | undefined): Date {
  const latest = exam ? Date.parse(`${exam}T00:00:00Z`) - 12 * 3_600_000 : NaN;
  return latest - now.getTime() > 4 * 3_600_000 && due.getTime() > latest ? new Date(latest) : due;
}

export function review(saved: Saved | null, grade: Grade, now: Date, exam?: string | null): Card {
  const card = scheduler(true).next(load(saved, now), now, grade).card;
  return { ...card, due: beforeExam(card.due, now, exam) };
}

/** What each button would do, as "10 min" or "4 days". */
export function previews(saved: Saved | null, now: Date, exam?: string | null): string[] {
  const f = scheduler(false), card = load(saved, now);
  return GRADES.map((g) => wait(beforeExam(f.next(card, now, g as Grade).card.due, now, exam).getTime() - now.getTime()));
}

export function wait(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} hr`;
  const days = Math.round(hours / 24);
  if (days < 31) return days === 1 ? "1 day" : `${days} days`;
  const months = Math.round(days / 30);
  return months < 12 ? (months === 1 ? "1 month" : `${months} months`) : "1 year";
}
