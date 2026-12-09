import { docToMarkdown, docToText, normalizeTags, type MemoDetail, type MemoSummary, type TiptapDoc } from "@edgeever/shared";

// This also makes entries created by the Quick Moments plugin visible here.
export const QUICK_MOMENT_TAG = "速记";
export const QUICK_MOMENT_MAX_LENGTH = 5000;

export const getQuickMomentBody = (memo: Pick<MemoDetail, "contentJson" | "contentText" | "title">) =>
  memo.contentJson.content.map((node) => docToText(node)).join("\n").trim() || memo.contentText || memo.title;

export const createQuickMomentInput = (notebookId: string, draft: string) => {
  const body = draft.trim();
  const lines = body.split(/\r?\n/);
  const titleCharacters = Array.from(lines[0].trim());
  const title = titleCharacters.length > 36 ? `${titleCharacters.slice(0, 36).join("")}…` : titleCharacters.join("");
  const hashtags = Array.from(body.matchAll(/(?:^|[\s（(])#([\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*)/gu), ([, tag]) => tag);
  const contentJson: TiptapDoc = {
    type: "doc",
    content: lines.map((line) => line
      ? { type: "paragraph", content: [{ type: "text", text: line }] }
      : { type: "paragraph" }),
  };

  return {
    notebookId,
    title,
    contentJson,
    contentMarkdown: docToMarkdown(contentJson),
    tags: normalizeTags([QUICK_MOMENT_TAG, ...hashtags]),
  };
};

export const groupQuickMoments = <T extends Pick<MemoSummary, "createdAt">>(entries: T[], formatDay: (date: Date) => string) => {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const day = formatDay(new Date(entry.createdAt));
    const sameDay = groups.get(day);
    if (sameDay) sameDay.push(entry);
    else groups.set(day, [entry]);
  }
  return Array.from(groups);
};

const ACTIVITY_WEEKS = 9;
const DAYS_PER_WEEK = 7;

const calendarDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const getQuickMomentActivity = (notes: Pick<MemoSummary, "createdAt" | "tags">[], now = new Date()) => {
  const counts = new Map<string, number>();
  const tags = new Set<string>();
  for (const note of notes) {
    const date = new Date(note.createdAt);
    if (Number.isFinite(date.getTime())) {
      const day = calendarDay(date);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    for (const tag of note.tags) {
      if (tag !== QUICK_MOMENT_TAG) tags.add(tag);
    }
  }

  const today = calendarDay(now);
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const daysSinceMonday = (cursor.getDay() + 6) % DAYS_PER_WEEK;
  cursor.setDate(cursor.getDate() - daysSinceMonday - (ACTIVITY_WEEKS - 1) * DAYS_PER_WEEK);
  const cells = Array.from({ length: ACTIVITY_WEEKS * DAYS_PER_WEEK }, () => {
    const day = calendarDay(cursor);
    const cell = { day, date: new Date(cursor), count: counts.get(day) ?? 0, today: day === today, future: day > today };
    cursor.setDate(cursor.getDate() + 1);
    return cell;
  });
  const weekStarts = cells.filter((_, index) => index % DAYS_PER_WEEK === 0);
  const months = weekStarts.filter(({ date }, index) =>
    index === 0 || date.getMonth() !== weekStarts[index - 1].date.getMonth());

  return { cells, months, activeDays: counts.size, tagCount: tags.size };
};
