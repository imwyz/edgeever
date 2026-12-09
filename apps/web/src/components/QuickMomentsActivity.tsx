import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemoSummary } from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getQuickMomentActivity } from "@/lib/quick-moments";
import { cn } from "@/lib/utils";

const ACTIVITY_LEVELS = [0, 30, 52, 75, 100];
const DAY_OFFSETS: Record<string, number | undefined> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };

export const QuickMomentsActivity = ({ notes, totalCount, limited, failed }: {
  notes?: MemoSummary[];
  totalCount?: number;
  limited: boolean;
  failed: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const pointers = useRef(new Map<number, HTMLElement>());
  const [focusedDay, setFocusedDay] = useState<number | null>(null);
  const activity = useMemo(() => notes ? getQuickMomentActivity(notes) : null, [notes]);
  const language = i18n.resolvedLanguage;
  const formatDate = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: "medium" }), [language]);
  const formatMonth = useMemo(() => new Intl.DateTimeFormat(language, { month: "short" }), [language]);
  const formatNumber = useMemo(() => new Intl.NumberFormat(language), [language]);
  const todayIndex = activity?.cells.findIndex((cell) => cell.today) ?? -1;

  return (
    <section aria-labelledby="quick-moments-activity" className="rounded-xl border border-border/75 bg-card p-4">
      <h2 id="quick-moments-activity" className="mb-3 text-sm font-semibold">{t("quickMoments.activity")}</h2>
      {activity ? (
        <>
          <dl className="mb-4 grid grid-cols-3 gap-1 text-center">
            {[
              { label: t("quickMoments.noteCount"), value: totalCount ?? notes?.length ?? 0 },
              { label: t("quickMoments.tagCount"), value: activity.tagCount },
              { label: t("quickMoments.activeDays"), value: activity.activeDays },
            ].map(({ label, value }) => (
              <div key={label} className="flex min-w-0 flex-col-reverse items-center">
                <dt className="mt-0.5 text-[11px] font-medium leading-tight text-muted-foreground">{label}</dt>
                <dd className="text-[22px] font-semibold tabular-nums leading-tight tracking-tight">{formatNumber.format(value)}</dd>
              </div>
            ))}
          </dl>
          <TooltipProvider delayDuration={250}>
            <div role="group" aria-label={t("quickMoments.activityWeeks")} className="grid grid-flow-col grid-cols-9 grid-rows-7 gap-1">
              {activity.cells.map(({ day, date, count, today, future }, index) => {
                if (future) return <span key={day} className="aspect-square" aria-hidden="true" />;
                const label = t("quickMoments.activityDay", { date: formatDate.format(date), count });
                return (
                  <Tooltip key={day}>
                    <TooltipTrigger asChild>
                      <time
                        ref={(element) => {
                          if (element) pointers.current.set(index, element);
                          else pointers.current.delete(index);
                        }}
                        dateTime={day}
                        aria-label={label}
                        role="img"
                        tabIndex={index === (focusedDay ?? todayIndex) ? 0 : -1}
                        onFocus={() => setFocusedDay(index)}
                        onKeyDown={(event) => {
                          const offset = DAY_OFFSETS[event.key];
                          if (offset === undefined) return;
                          event.preventDefault();
                          event.stopPropagation();
                          pointers.current.get(index + offset)?.focus();
                        }}
                        style={{
                          backgroundColor: `color-mix(in srgb, var(--workspace-activity-filled) ${ACTIVITY_LEVELS[Math.min(count, ACTIVITY_LEVELS.length - 1)]}%, var(--workspace-activity-empty))`,
                        }}
                        className={cn(
                          "aspect-square rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          today && "ring-1 ring-inset ring-workspace-accent/60",
                        )}
                      />
                    </TooltipTrigger>
                    <TooltipContent>{label}</TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </TooltipProvider>
          <div className="mt-1.5 flex justify-between gap-0.5 text-[10px] text-muted-foreground" aria-hidden="true">
            {activity.months.map(({ day, date }) => <span key={day}>{formatMonth.format(date)}</span>)}
          </div>
          {limited && (
            <p className="mt-2 text-[10px] leading-tight text-muted-foreground">
              {t("quickMoments.activityLimit", { count: notes?.length ?? 0 })}
            </p>
          )}
        </>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          {t(failed ? "quickMoments.loadError" : "quickMoments.loading")}
        </p>
      )}
    </section>
  );
};
