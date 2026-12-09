import { useId, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useIsMutating, useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Hash, NotebookPen, Pencil, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Notebook } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { QuickMomentsActivity } from "./QuickMomentsActivity";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getLocalMemo } from "@/lib/local-mirror";
import { updateMemoSummaryInLists } from "@/lib/memo-list-cache";
import { createQuickMomentInput, getQuickMomentBody, groupQuickMoments, QUICK_MOMENT_MAX_LENGTH, QUICK_MOMENT_TAG } from "@/lib/quick-moments";
import type { EdgeEverRepository } from "@/lib/repository";
import { isNativeDesktopRuntime } from "@/lib/runtime";
import { memoToSummary } from "@/lib/workspace-memo-cache";

const FEED_LIMIT = 100;
const VISIBLE_STEP = 12;
const isTopic = (tag: string) => tag !== QUICK_MOMENT_TAG;

// A single unfiltered page supplies both the feed and the activity overview.
const quickMomentsQuery = (repository: EdgeEverRepository, scope: string, search: string) => ({
  queryKey: ["memos", "notebook", null, search, "all", "created-desc", [], QUICK_MOMENT_TAG, "quick-moments", scope],
  networkMode: "offlineFirst" as const,
  queryFn: () => repository.listMemos({ tag: QUICK_MOMENT_TAG, q: search, sort: "created-desc", limit: FEED_LIMIT }),
  initialPageParam: null,
  getNextPageParam: () => undefined,
});

export const QuickMomentsPane = ({
  repository,
  scope,
  notebooks,
  defaultNotebookId,
  draft,
  onDraftChange,
  onDraftSaved,
  onBack,
  onOpenAll,
  onOpenMemo,
}: {
  repository: EdgeEverRepository;
  scope: string;
  notebooks: Notebook[];
  defaultNotebookId: string | null;
  draft: string;
  onDraftChange: (draft: string) => void;
  onDraftSaved: (draft: string) => void;
  onBack: () => void;
  onOpenAll: () => void;
  onOpenMemo: (memoId: string, notebookId: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [chosenNotebookId, setChosenNotebookId] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(VISIBLE_STEP);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false);
  const notebookSelectId = useId();
  const notebookId = notebooks.find((notebook) => notebook.id === chosenNotebookId)?.id
    ?? defaultNotebookId ?? notebooks[0]?.id;
  const language = i18n.resolvedLanguage;
  const formatDay = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: "full" }), [language]);
  const formatTime = useMemo(() => new Intl.DateTimeFormat(language, { timeStyle: "short" }), [language]);

  // Keep the workspace list cache shape so note changes and ID remaps refresh this feed.
  // Fetch one bounded slice. Revealing more cards only reads their bodies by ID.
  // While searching, show the cached overview without refreshing a second list.
  const overview = useInfiniteQuery({ ...quickMomentsQuery(repository, scope, ""), enabled: !search });
  const searchResults = useInfiniteQuery({ ...quickMomentsQuery(repository, scope, search), enabled: Boolean(search) });
  const recent = search ? searchResults : overview;
  const overviewPage = overview.data?.pages[0];
  const activityNotes = useMemo(() => overviewPage?.memos.slice(0, FEED_LIMIT), [overviewPage]);
  const page = recent.data?.pages[0];
  const entries = page?.memos.slice(0, FEED_LIMIT) ?? [];
  const topics = [...new Set(entries.flatMap((memo) => memo.tags.filter(isTopic)))]
    .sort((left, right) => left.localeCompare(right, language));
  const matches = entries.filter((memo) => !topic || memo.tags.includes(topic));
  const visible = [...matches].sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, visibleCount);
  const fullyLoaded = visible.length >= matches.length;
  const bodies = useQueries({
    queries: visible.map((memo) => ({
      queryKey: ["quick-moment-body", scope, memo.id, memo.revision, memo.updatedAt],
      queryFn: async () => {
        const local = !isNativeDesktopRuntime() ? await getLocalMemo(scope, memo.id).catch(() => null) : null;
        const detail = local && local.revision >= memo.revision ? local : (await repository.getMemo(memo.id)).memo;
        return getQuickMomentBody(detail);
      },
      networkMode: "offlineFirst" as const,
      staleTime: Infinity,
    })),
  });
  const bodyById = new Map(visible.map((memo, index) => [memo.id, bodies[index]]));
  const days = groupQuickMoments(visible, (date) => formatDay.format(date));

  const mutationKey = ["quick-moment-create", scope];
  const isSaving = useIsMutating({ mutationKey }) > 0;
  const save = useMutation({
    mutationKey,
    mutationFn: (draft: { notebookId: string; text: string }) => repository.createMemo(createQuickMomentInput(draft.notebookId, draft.text)),
    networkMode: "always",
    retry: false,
    onSuccess: ({ memo }, source) => {
      onDraftSaved(source.text);
      setSearchInput("");
      setSearch("");
      setTopic(null);
      setVisibleCount(VISIBLE_STEP);
      queryClient.setQueryData(["quick-moment-body", scope, memo.id, memo.revision, memo.updatedAt], getQuickMomentBody(memo));
      updateMemoSummaryInLists(queryClient, memoToSummary(memo));
      void queryClient.invalidateQueries({ queryKey: ["memos"] });
      void queryClient.invalidateQueries({ queryKey: ["notebooks"] });
      void queryClient.invalidateQueries({ queryKey: ["tags"] });
      feedRef.current?.scrollTo({ top: 0 });
    },
    onSettled: () => {
      savingRef.current = false;
      inputRef.current?.focus();
    },
  });

  const submit = () => {
    if (!notebookId || !draft.trim() || isSaving || savingRef.current) return;
    savingRef.current = true;
    save.mutate({ notebookId, text: draft });
  };

  const chooseTopic = (nextTopic: string | null) => {
    setTopic(nextTopic);
    setVisibleCount(VISIBLE_STEP);
    feedRef.current?.scrollTo({ top: 0 });
  };

  return (
    <section aria-labelledby="quick-moments-heading" className="edgeever-quick-moments flex h-full min-h-0 flex-col bg-card text-foreground antialiased">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2.5 px-4 py-3 sm:px-6">
          <Button type="button" variant="ghost" size="icon" aria-label={t("common.back")} onClick={onBack} className="lg:hidden">
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Button>
          <h1 id="quick-moments-heading" className="flex flex-1 items-center gap-2 whitespace-nowrap text-[17px] font-semibold tracking-tight">
            <NotebookPen className="size-4 text-muted-foreground" aria-hidden="true" />
            {t("quickMoments.title")}
          </h1>
          <form role="search" className="flex w-full items-center gap-1.5 sm:w-auto" onSubmit={(event) => {
            event.preventDefault();
            setSearch(searchInput.trim());
            chooseTopic(null);
          }}>
            <div className="relative flex-1">
              <Input
                type="search"
                className="h-8 min-w-0 rounded-lg border-border/60 bg-workspace-hover pr-9 dark:bg-transparent sm:w-56"
                aria-label={t("quickMoments.search")}
                placeholder={t("quickMoments.search")}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              <Button
                type="submit"
                variant="ghost"
                size="icon-sm"
                className="absolute right-0.5 top-0.5 rounded-md"
                aria-label={t("quickMoments.search")}
                title={t("quickMoments.search")}
              >
                <Search className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {search && (
              <Button type="button" variant="ghost" size="sm" onClick={() => {
                setSearch("");
                setSearchInput("");
                chooseTopic(null);
              }}>{t("quickMoments.clearSearch")}</Button>
            )}
          </form>
        </div>
      </header>

      <div ref={feedRef} className="min-h-0 flex-1 overflow-y-auto bg-workspace-canvas">
        <div className="mx-auto grid max-w-5xl items-start gap-4 p-4 sm:px-6 sm:py-5 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-5">
          <div className="min-w-0 space-y-4">
            <form aria-label={t("quickMoments.description")} className="rounded-xl border border-border/75 bg-card shadow-sm" onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}>
              <Textarea
                ref={inputRef}
                rows={4}
                maxLength={QUICK_MOMENT_MAX_LENGTH}
                className="max-h-80 resize-y rounded-b-none border-0 bg-transparent px-4 py-3 text-[15px] leading-6 shadow-none sm:px-5 focus-visible:ring-inset"
                aria-label={t("quickMoments.placeholder")}
                placeholder={t("quickMoments.placeholder")}
                value={draft}
                readOnly={isSaving}
                onChange={(event) => onDraftChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  submit();
                }}
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-border/70 px-4 py-2.5 sm:px-5">
                <label htmlFor={notebookSelectId} className="text-xs text-muted-foreground">{t("quickMoments.notebook")}</label>
                <select
                  id={notebookSelectId}
                  className="h-8 max-w-full flex-1 rounded-md border border-input bg-card px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:flex-none"
                  value={notebookId ?? ""}
                  disabled={isSaving || notebooks.length === 0}
                  onChange={(event) => setChosenNotebookId(event.target.value)}
                >
                  {notebooks.length === 0 && <option value="">{t("quickMoments.noNotebook")}</option>}
                  {notebooks.map((notebook) => <option key={notebook.id} value={notebook.id}>{notebook.name}</option>)}
                </select>
                <Button type="submit" size="sm" variant="solid" className="ml-auto border-workspace-action bg-workspace-action text-workspace-on-accent hover:bg-workspace-action-hover" aria-keyshortcuts="Control+Enter Meta+Enter" disabled={!notebookId || !draft.trim() || isSaving}>
                  {t(isSaving ? "quickMoments.saving" : "quickMoments.save")}
                </Button>
              </div>
              {save.isError && <p role="alert" className="px-4 pb-3 text-sm text-destructive">{t("quickMoments.saveError")}</p>}
            </form>

            <div className="lg:hidden">
              <TopicFilters topics={topics} topic={topic} onChoose={chooseTopic} />
            </div>
            <div aria-label={t("quickMoments.recent")} className="space-y-4">
              {recent.isError ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-4 text-sm">
                  <p role="alert">{t("quickMoments.loadError")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void recent.refetch()}>{t("quickMoments.retry")}</Button>
                </div>
              ) : matches.length === 0 && (
                <p role="status" className="rounded-lg border border-dashed border-border bg-card/70 px-4 py-7 text-sm text-muted-foreground">
                  {t(recent.isPending ? "quickMoments.loading" : search || topic ? "quickMoments.noMatches" : "quickMoments.empty")}
                </p>
              )}
              {days.map(([day, dayEntries]) => (
                <section key={day} className="space-y-2.5">
                  <h2 className="flex items-center gap-3 text-xs font-medium text-muted-foreground after:h-px after:flex-1 after:bg-border">{day}</h2>
                  {dayEntries.map((memo) => {
                    const body = bodyById.get(memo.id);
                    const tags = memo.tags.filter(isTopic);
                    return (
                      <article key={memo.id} className="rounded-xl border border-border/70 bg-card px-4 py-3.5 shadow-sm sm:px-5">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <time className="text-xs tabular-nums text-muted-foreground" dateTime={memo.createdAt}>{formatTime.format(new Date(memo.createdAt))}</time>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("quickMoments.openNote")}
                            title={t("quickMoments.openNote")}
                            onClick={() => onOpenMemo(memo.id, memo.notebookId)}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.72]">
                          {body?.data || memo.excerpt || memo.title || t("quickMoments.emptyNote")}
                        </p>
                        {body?.isError && (
                          <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-0" onClick={() => void body.refetch()}>{t("quickMoments.retry")}</Button>
                        )}
                        {tags.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {tags.map((tag) => (
                              <button key={tag} type="button" aria-pressed={topic === tag} onClick={() => chooseTopic(topic === tag ? null : tag)}
                                className="max-w-full break-all rounded-md border border-border bg-muted/45 px-2 py-1 text-left text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring aria-pressed:bg-workspace-selection aria-pressed:font-medium aria-pressed:text-workspace-accent">
                                #{tag}
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              ))}
              {!fullyLoaded && <Button type="button" variant="outline" className="w-full" onClick={() => setVisibleCount((count) => count + VISIBLE_STEP)}>{t("quickMoments.showMore")}</Button>}
              {fullyLoaded && page?.nextCursor && (
                <Button type="button" variant="outline" className="w-full" onClick={onOpenAll}>{t("quickMoments.openAll")}</Button>
              )}
            </div>
          </div>

          <aside className="sticky top-5 hidden space-y-3 lg:block">
            <QuickMomentsActivity
              notes={activityNotes}
              totalCount={overviewPage?.totalCount}
              limited={Boolean(overviewPage?.nextCursor)}
              failed={overview.isError}
            />
            <section className="rounded-xl border border-border/75 bg-card p-4">
              <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold"><Hash className="size-4 text-muted-foreground" aria-hidden="true" />{t("quickMoments.tags")}</h2>
              <TopicFilters topics={topics} topic={topic} onChoose={chooseTopic} />
            </section>
          </aside>
        </div>
      </div>
    </section>
  );
};

const TopicFilters = ({ topics, topic, onChoose }: {
  topics: string[];
  topic: string | null;
  onChoose: (topic: string | null) => void;
}) => {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("quickMoments.tags")} className="flex flex-wrap gap-1.5 lg:flex-col lg:items-start">
      {[null, ...topics].map((tag) => (
        <button key={tag ?? ""} type="button" aria-pressed={tag === topic} onClick={() => onChoose(tag)}
          className="max-w-full break-all rounded-md px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring aria-pressed:bg-workspace-selection aria-pressed:font-medium aria-pressed:text-workspace-accent">
          {tag ? `#${tag}` : t("quickMoments.allMoments")}
        </button>
      ))}
    </div>
  );
};
