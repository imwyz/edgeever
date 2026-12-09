import { describe, expect, test } from "bun:test";
import { createQuickMomentInput, getQuickMomentBody, getQuickMomentActivity, groupQuickMoments, QUICK_MOMENT_TAG } from "./quick-moments";

describe("quick moments", () => {
  test("preserves multiline text and recognizes reusable tags without duplicating them", () => {
    const text = "# First thought\n\nFollow up with **literal text**. #工作/想法 #工作/想法 #速记\nhttps://example.test/#fragment";
    const note = createQuickMomentInput("inbox", `\n${text}  `);

    expect(note.notebookId).toBe("inbox");
    expect(note.title).toBe("# First thought");
    expect(note.tags).toEqual([QUICK_MOMENT_TAG, "工作/想法"]);
    expect(getQuickMomentBody({ ...note, contentText: "" })).toBe(text);
    expect(note.contentJson.content[0]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "# First thought" }],
    });
  });

  test("groups cards into calendar days using the display time zone", () => {
    const nextDay = { createdAt: "2026-12-10T00:02:00+08:00" };
    const late = { createdAt: "2026-12-09T23:58:00+08:00" };
    const earlier = { createdAt: "2026-12-09T08:00:00+08:00" };
    const format = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", dateStyle: "short" });

    expect(groupQuickMoments([nextDay, late, earlier], (date) => format.format(date))).toEqual([
      ["10/12/2026", [nextDay]],
      ["09/12/2026", [late, earlier]],
    ]);
  });

  test("counts unique days and topics and fills a Monday-first nine-week activity grid", () => {
    const entry = (date, tags = []) => ({ createdAt: date.toISOString(), tags: [QUICK_MOMENT_TAG, ...tags] });
    const morning = new Date(2026, 11, 9, 8);
    const evening = new Date(2026, 11, 9, 22);
    const yesterday = new Date(2026, 11, 8, 12);
    const older = new Date(2026, 5, 4, 12);
    const notes = [entry(morning, ["work"]), entry(evening, ["work", "ideas"]), entry(yesterday), entry(older)];
    const { cells, months, activeDays, tagCount } = getQuickMomentActivity(notes, evening);

    expect(activeDays).toBe(3);
    expect(tagCount).toBe(2);
    expect(cells).toHaveLength(63);
    expect(cells[0].date.getDay()).toBe(1);
    expect(cells.filter((cell) => cell.count > 0).map((cell) => cell.count)).toEqual([1, 2]);
    expect(cells.find((cell) => cell.today)).toMatchObject({ day: "2026-12-09", count: 2, future: false });
    expect(cells.at(-1)).toMatchObject({ day: "2026-12-13", count: 0, future: true });
    expect(months.map((month) => month.date.getMonth())).toEqual([9, 10, 11]);
  });

  test("truncates generated titles without splitting Unicode code points", () => {
    const text = "🐱".repeat(37);
    const note = createQuickMomentInput("inbox", text);

    expect(note.title).toBe(`${"🐱".repeat(36)}…`);
    expect(getQuickMomentBody({ ...note, contentText: "" })).toBe(text);
  });
});
