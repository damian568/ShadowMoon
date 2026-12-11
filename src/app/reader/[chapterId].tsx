import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type ListViewToken,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  chapterLabel,
  getChapterPages,
  getChaptersCached,
  getMangaCached,
  hasLargeImages,
  isReadable,
  kindOfId,
  splitId,
  type Chapter,
} from '../../providers';
import { NovelReader } from '../../components/NovelReader';
import { Button, ErrorView, Loading } from '../../components/ui';
import { useAsync } from '../../hooks/useAsync';
import { chapterKeyToMark } from '../../utils/chapters';
import { note, reportProblem, reportSlow } from '../../store/diagnostics';
import { SLOW_PICTURE_MS } from '../../utils/diagnostics';
import { holdForeground } from '../../utils/foreground';
import { retryDelay, STALL_MS } from '../../utils/imageRetry';
import { nextChapterStep, prefetchPages, prefetchPlan } from '../../utils/prefetch';
import { toLite, useLibrary } from '../../store/library';
import { colors as appColors, darkColors as colors, radius, spacing } from '../../theme';

type Mode = 'vertical' | 'paged';

const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

/** What is being read ("Asura, asura:/x, chapter 4"), for naming a slow picture in Settings → Diagnostics. */
let pictureContext = '';

export default function ReaderScreen() {
  const { chapterId, mangaId, chapterKey } = useLocalSearchParams<{ chapterId: string; mangaId: string; chapterKey?: string }>();
  // Fresh reader state for every chapter (page index, read marker, loaded data).
  // Light novels are text, so they get their own reader.
  if (kindOfId(mangaId) === 'novel') return <NovelReader key={chapterId} chapterId={chapterId} mangaId={mangaId} chapterKey={chapterKey} />;
  return <Reader key={chapterId} chapterId={chapterId} mangaId={mangaId} chapterKey={chapterKey} />;
}

function Reader({ chapterId, mangaId, chapterKey }: { chapterId: string; mangaId: string; chapterKey?: string }) {
  const lib = useLibrary();
  const { language, dataSaver, readerMode } = lib.state.settings;
  const insets = useSafeAreaInsets();
  const [pageToken, setPageToken] = useState(0);

  // While a chapter is open the update check holds back, so it does not take the connection from the pictures.
  useEffect(() => holdForeground(), []);

  // The pictures come first: the page addresses and the title are fetched together, and the reader opens as soon as
  // they are ready. The chapter list (only needed for Prev/Next and the read marker) loads after that, in the
  // background; before, the first page waited for it, which on a big series or a slow connection took seconds.
  const q = useAsync(async (force) => {
    const [manga, pages] = await Promise.all([getMangaCached(mangaId, force), getChapterPages(mangaId, chapterId, dataSaver, force)]);
    return { manga, pages };
  }, [chapterId, mangaId, dataSaver], `Chapter pictures (${splitId(mangaId).provider.name}, ${mangaId}, chapter ${chapterKey ?? chapterId})`);
  const manga = q.data?.manga;
  const chaptersQ = useAsync(
    async (force) => (manga ? getChaptersCached(manga, language, force) : undefined),
    [manga?.id, language],
    `Chapter list for Next/Previous (${splitId(mangaId).provider.name}, ${manga?.title ?? mangaId})`,
  );

  // Loading for a long time (a stalled connection): say so and offer "Try again", instead of a spinner for ever.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!q.loading || q.data) return;
    const timer = setTimeout(() => setSlow(true), 10_000);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [q.loading, q.data]);

  // The chapter list is only needed for Prev/Next. If it did not load, try once more by itself shortly after, and show a
  // button for the rest (before, Next just stayed greyed out and only restarting the app brought it back).
  // (`refresh` is a new function on every render, so it is read through a ref: as an effect dependency it would clear the
  // timer on the next render, and the retry would never happen.)
  const retriedChapters = useRef(false);
  const reloadChapters = useRef(chaptersQ.refresh);
  useEffect(() => {
    reloadChapters.current = chaptersQ.refresh;
  });
  const chaptersFailed = !!chaptersQ.error;
  useEffect(() => {
    if (!chaptersFailed || retriedChapters.current) return;
    retriedChapters.current = true;
    const timer = setTimeout(() => reloadChapters.current(), 4000);
    return () => clearTimeout(timer);
  }, [chaptersFailed]);

  // The image server URL expires after a while; re-request it if images start failing.
  // Remember which chapter the refreshed pages belong to, so they are ignored automatically after navigating.
  const [fresh, setFresh] = useState<{ chapterId: string; pages: string[] } | null>(null);
  const freshPages = fresh?.chapterId === chapterId ? fresh.pages : null;
  // Many pages can fail at the same moment (a bad connection), and each one asks for a refresh. Without a guard that
  // starts a refresh per page and restarts the whole reader every time, reloading every image again and again. So:
  // only one refresh at a time, not more than once every 15 s, and the reader restarts only if the addresses changed.
  const pagesRef = useRef<string[]>([]);
  const refreshing = useRef(false);
  const lastRefresh = useRef(0);
  const refreshPages = useCallback(async () => {
    // A picture gave up after its own retries: saved for Settings → Diagnostics (many pages at once count as one).
    reportProblem('picture', `A picture would not load (${splitId(mangaId).provider.name})`, `${mangaId}, chapter ${chapterKey ?? chapterId}`);
    if (refreshing.current || Date.now() - lastRefresh.current < 15_000) return;
    refreshing.current = true;
    lastRefresh.current = Date.now();
    try {
      const pages = await getChapterPages(mangaId, chapterId, dataSaver, true); // true: ask the website again
      if (pages.join('\n') !== pagesRef.current.join('\n')) {
        setFresh({ chapterId, pages });
        setPageToken((t) => t + 1);
      }
    } catch {
    } finally {
      refreshing.current = false;
    }
  }, [mangaId, chapterId, chapterKey, dataSaver]);

  const chapters = chaptersQ.data;
  const loadedPages = q.data?.pages;
  const pages = useMemo(() => freshPages ?? loadedPages ?? [], [freshPages, loadedPages]);
  useEffect(() => {
    pagesRef.current = pages;
  });
  const index = chapters?.findIndex((c) => c.id === chapterId) ?? -1;
  const chapter: Chapter | undefined = index >= 0 ? chapters![index] : undefined;
  const prev = index > 0 ? chapters![index - 1] : undefined;
  const next = chapters && index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : undefined;

  const [modeOverride, setModeOverride] = useState<Mode | null>(null);
  const mode: Mode =
    modeOverride ?? (readerMode === 'auto' ? (manga?.type === 'manga' ? 'paged' : 'vertical') : readerMode);

  const [uiVisible, setUiVisible] = useState(true);
  const [page, setPage] = useState(0);
  const toggleUi = useCallback(() => setUiVisible((v) => !v), []);

  // Download the next few pages to disk while the current one is being read, so they are already there when the
  // reader scrolls to them. Near the end, also fetch the first pages of the next chapter.
  // Sources with very large pages download fewer at a time (nearest first) and look further ahead.
  const largeImages = hasLargeImages(mangaId);
  const plan = prefetchPlan(largeImages, dataSaver);
  useEffect(() => {
    prefetchPages(pages, page + 1, plan.ahead, plan.parallel);
  }, [pages, page, plan.ahead, plan.parallel]);
  // Get the next chapter ready while the end of this one is read, so Next opens at once: halfway its page list, near the
  // end its first pages, on the last page a good start (see nextChapterStep). The page list is kept by the registry, so
  // tapping Next does not ask for it again, and a failed request is simply tried again at the next step.
  const nextId = next && isReadable(next) ? next.id : undefined;
  const step = nextChapterStep(page, pages.length);
  useEffect(() => {
    if (!nextId || step === 'none') return;
    getChapterPages(mangaId, nextId, dataSaver)
      .then((list) => {
        if (step === 'start') prefetchPages(list, 0, 3, plan.parallel);
        else if (step === 'more') prefetchPages(list, 0, plan.ahead, plan.parallel);
      })
      .catch(() => {});
  }, [nextId, step, mangaId, dataSaver, plan.ahead, plan.parallel]);

  // For Settings → Diagnostics: what was being read if the app closes on its own (the source, chapter, page and mode;
  // running out of memory on very large pictures is the usual cause).
  const sourceName = splitId(mangaId).provider.name;
  const chapterNumber = chapter?.chapter ?? chapterKey ?? '?';
  useEffect(() => {
    pictureContext = `${sourceName}, ${mangaId}, chapter ${chapterNumber}`;
    return () => {
      pictureContext = '';
    };
  }, [sourceName, mangaId, chapterNumber]);
  useEffect(() => {
    if (pages.length === 0) return;
    note(`reading ${sourceName}, chapter ${chapterNumber}, page ${Math.min(page + 1, pages.length)} of ${pages.length}, ${mode} mode${largeImages ? ', very large pictures' : ''}`);
  }, [sourceName, chapterNumber, page, pages.length, mode, largeImages]);

  // Record "currently reading" as soon as we know which chapter this is.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (manga && chapter && opened.current !== chapter.id) {
      opened.current = chapter.id;
      lib.openChapter(toLite(manga), chapter);
    }
  }, [manga, chapter, lib]);

  // Mark as read when the last page is reached.
  const markedRead = useRef<string | null>(null);
  const onReachedEnd = useCallback(() => {
    // The key comes with the link that opened the reader, so this does not wait for the chapter list.
    const key = chapterKeyToMark(chapterKey, chapter);
    if (!manga || !key || markedRead.current === chapterId) return;
    markedRead.current = chapterId;
    const lite = toLite(manga);
    // The store marks the title "Done" automatically once every chapter has been read.
    lib.setRead(lite, [key], true);
  }, [manga, chapter, chapterKey, chapterId, lib]);

  useEffect(() => {
    if (pages.length > 0 && page >= pages.length - 1) onReachedEnd();
  }, [page, pages.length, onReachedEnd]);

  const goTo = useCallback(
    async (c: Chapter | undefined) => {
      if (!c) return;
      if (isReadable(c)) {
        router.replace({ pathname: '/reader/[chapterId]', params: { chapterId: c.id, mangaId, chapterKey: c.key } });
      } else if (c.externalUrl) {
        if (manga) lib.openChapter(toLite(manga), c);
        await WebBrowser.openBrowserAsync(c.externalUrl, { controlsColor: colors.accent });
      }
    },
    [mangaId, manga, lib],
  );

  if (q.loading && !q.data) {
    return (
      <View style={[styles.root, { backgroundColor: appColors.bg }]}>
        <StatusBar hidden />
        <Loading label={slow ? 'This is taking longer than usual…' : 'Loading pages…'} />
        {slow ? (
          <View style={styles.slowRetry}>
            <Button label="Try again" icon="refresh" onPress={q.refresh} />
          </View>
        ) : null}
        <CloseButton top={insets.top} />
      </View>
    );
  }
  if (q.error && !q.data) {
    return (
      <View style={[styles.root, { backgroundColor: appColors.bg }]}>
        <ErrorView message={q.error} onRetry={q.refresh} />
        <CloseButton top={insets.top} />
      </View>
    );
  }
  if (!manga) return null;

  const endCard = (
    <EndCard
      chapter={chapter}
      next={next}
      onNext={() => goTo(next)}
      onDetails={() => router.back()}
      mangaTitle={manga.title}
    />
  );

  return (
    <View style={styles.root}>
      <StatusBar hidden={!uiVisible} style="light" />
      {pages.length === 0 ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={styles.noPages}>This chapter has no pages on MangaDex.</Text>
          {endCard}
        </View>
      ) : mode === 'vertical' ? (
        <VerticalReader
          key={`v-${chapterId}-${pageToken}`}
          pages={pages}
          onTap={toggleUi}
          onPage={setPage}
          onImageError={refreshPages}
          footer={endCard}
          huge={largeImages}
        />
      ) : (
        <PagedReader
          key={`p-${chapterId}-${pageToken}`}
          pages={pages}
          onTap={toggleUi}
          onPage={setPage}
          onImageError={refreshPages}
          endCard={endCard}
        />
      )}

      {uiVisible && (
        <>
          <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
            <Pressable onPress={() => router.back()} hitSlop={12} style={styles.iconBtn}>
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.topTitle} numberOfLines={1}>{manga.title}</Text>
              <Text style={styles.topSub} numberOfLines={1}>
                {chapter ? chapterLabel(chapter, true) : 'Chapter'}
              </Text>
            </View>
            <Pressable
              onPress={() => setModeOverride(mode === 'vertical' ? 'paged' : 'vertical')}
              hitSlop={12}
              style={styles.iconBtn}
            >
              <Ionicons name={mode === 'vertical' ? 'swap-vertical' : 'swap-horizontal'} size={22} color={colors.text} />
            </Pressable>
          </View>

          <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 8 }]}>
            <Pressable onPress={() => goTo(prev)} disabled={!prev} style={[styles.navBtn, !prev && { opacity: 0.35 }]}>
              <Ionicons name="play-skip-back" size={18} color={colors.text} />
              <Text style={styles.navText}>Prev</Text>
            </Pressable>
            {chaptersQ.error && !chapters ? (
              <Pressable onPress={chaptersQ.refresh} hitSlop={10}>
                <Text style={styles.pageText}>Chapters did not load · tap to retry</Text>
              </Pressable>
            ) : (
              <Text style={styles.pageText}>
                {pages.length ? `${Math.min(page + 1, pages.length)} / ${pages.length}` : '—'}
              </Text>
            )}
            <Pressable onPress={() => goTo(next)} disabled={!next} style={[styles.navBtn, !next && { opacity: 0.35 }]}>
              <Text style={styles.navText}>Next</Text>
              <Ionicons name="play-skip-forward" size={18} color={colors.text} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Vertical (webtoon) reader
// ---------------------------------------------------------------------------

function VerticalReader({ pages, onTap, onPage, onImageError, footer, huge }: {
  /** The source sends enormous pictures (up to 30,000 px tall): fewer of them are kept on screen at once. */
  huge?: boolean;
  pages: string[];
  onTap: () => void;
  onPage: (i: number) => void;
  onImageError: () => void;
  footer: React.ReactElement;
}) {
  const { width } = useWindowDimensions();
  const [ratios, setRatios] = useState<Record<number, number>>({});

  const onLoad = useCallback((i: number, w: number, h: number) => {
    if (!w || !h) return;
    setRatios((r) => (r[i] === h / w ? r : { ...r, [i]: h / w }));
  }, []);

  // FlatList needs a permanent onViewableItemsChanged, so it reads the latest onPage through a ref.
  const onPageRef = useRef(onPage);
  useEffect(() => {
    onPageRef.current = onPage;
  });
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const last = viewableItems[viewableItems.length - 1];
    if (last?.index != null) onPageRef.current(last.index);
  });

  return (
    <FlatList
      data={pages}
      keyExtractor={(u, i) => `${i}-${u}`}
      extraData={ratios}
      renderItem={({ item, index }) => (
        <VerticalPage
          url={item}
          index={index}
          width={width}
          ratio={ratios[index]}
          onLoad={onLoad}
          onTap={onTap}
          onError={onImageError}
        />
      )}
      ListFooterComponent={footer}
      onViewableItemsChanged={onViewable}
      viewabilityConfig={VIEWABILITY}
      // Each page can be several screens tall, so keep only a small window of them mounted (it was 9 screens' worth,
      // which with 40-90 MB pages meant several hundred MB of pictures at once).
      // A source with enormous pictures (Manhwa18: 930 x 30,000 px, over 50 MB decoded each) keeps only the page on screen and
      // its neighbours mounted; that is what ran the phone out of memory.
      initialNumToRender={huge ? 1 : 2}
      maxToRenderPerBatch={huge ? 1 : 2}
      windowSize={huge ? 3 : 5}
      showsVerticalScrollIndicator={false}
    />
  );
}

/**
 * Loading of one page picture: a failure is tried again by itself (twice, after a short wait), and a picture that
 * neither loads nor fails for a long time counts as failed (a stalled download shows no error). Only after that does
 * "tap to retry" appear, and the page list is asked for again in case the picture addresses had expired.
 * `attempt` is used as the picture's key, so each retry loads it afresh.
 */
function usePageLoading(onGiveUp: () => void) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // When this picture started loading (including its retries), to save a slow one in Settings → Diagnostics.
  const startedAt = useRef(0);
  const reportedSlow = useRef(false);

  useEffect(() => {
    startedAt.current = Date.now();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const onLoaded = useCallback(() => {
    setLoaded(true);
    const took = Date.now() - startedAt.current;
    if (!reportedSlow.current && startedAt.current > 0 && took >= SLOW_PICTURE_MS) {
      reportedSlow.current = true;
      reportSlow(`A picture${pictureContext ? ` (${pictureContext})` : ''}`, took, failures.current > 0 ? `It had to be tried again ${failures.current} time(s).` : undefined);
    }
  }, []);

  const fail = useCallback(() => {
    if (timer.current) return; // a retry is already on its way: one failure counts once (an error and the stall timer can both fire)
    const wait = retryDelay(failures.current);
    failures.current += 1;
    if (wait == null) {
      setFailed(true);
      onGiveUp();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      setAttempt((a) => a + 1);
    }, wait);
  }, [onGiveUp]);

  // A download that neither loads nor fails.
  useEffect(() => {
    if (loaded || failed) return;
    const stall = setTimeout(fail, STALL_MS);
    return () => clearTimeout(stall);
  }, [attempt, loaded, failed, fail]);

  const retryNow = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    failures.current = 0;
    setFailed(false);
    setLoaded(false);
    setAttempt((a) => a + 1);
  }, []);

  return { attempt, failed, loaded, onLoaded, fail, retryNow };
}

const VerticalPage = memo(function VerticalPage({ url, index, width, ratio, onLoad, onTap, onError }: {
  url: string;
  index: number;
  width: number;
  ratio?: number;
  onLoad: (i: number, w: number, h: number) => void;
  onTap: () => void;
  onError: () => void;
}) {
  const { attempt, failed, onLoaded, fail, retryNow } = usePageLoading(onError);
  const height = width * (ratio ?? 1.45);
  return (
    <Pressable onPress={onTap} style={{ width, height, backgroundColor: '#000' }}>
      {!ratio && !failed && (
        <View style={styles.pageLoading}>
          <ActivityIndicator color={colors.textDim} />
          <Text style={styles.pageNumber}>{index + 1}</Text>
        </View>
      )}
      {failed ? (
        <Pressable style={styles.pageLoading} onPress={retryNow}>
          <Ionicons name="refresh" size={28} color={colors.textMuted} />
          <Text style={styles.pageNumber}>Couldn&apos;t load page {index + 1} · tap to retry</Text>
        </Pressable>
      ) : (
        // Pages are often one very tall strip (10,000-16,000 px, 30-70 MB once decoded), so memory is what runs out:
        //  - "cover" fits the box exactly (its height comes from the image's own ratio) and, unlike "fill", lets the
        //    image library shrink a big image to the screen size while decoding;
        //  - "disk" keeps the downloaded file but not the decoded picture, so scrolling past pages frees their memory;
        //  - "rgb" decodes with 2 bytes per pixel instead of 4 on Android (half the memory; a little less colour depth).
        <Image
          key={attempt}
          source={url}
          style={{ width, height }}
          contentFit="cover"
          cachePolicy="disk"
          decodeFormat="rgb"
          recyclingKey={url}
          onLoad={(e) => {
            onLoaded();
            onLoad(index, e.source.width, e.source.height);
          }}
          onError={fail}
        />
      )}
    </Pressable>
  );
});

// ---------------------------------------------------------------------------
// Paged (right-to-left) reader
// ---------------------------------------------------------------------------

function PagedReader({ pages, onTap, onPage, onImageError, endCard }: {
  pages: string[];
  onTap: () => void;
  onPage: (i: number) => void;
  onImageError: () => void;
  endCard: React.ReactElement;
}) {
  const { width, height } = useWindowDimensions();
  const listRef = useRef<FlatList<string>>(null);
  const current = useRef(0);
  const items = useMemo(() => [...pages, '__end__'], [pages]);

  const scrollTo = (i: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, i));
    listRef.current?.scrollToIndex({ index: clamped, animated: true });
    current.current = clamped;
    onPage(Math.min(clamped, pages.length - 1));
  };

  // Right-to-left: tapping the left edge goes forward, the right edge goes back.
  const onPress = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.pageX;
    if (x < width * 0.3) scrollTo(current.current + 1);
    else if (x > width * 0.7) scrollTo(current.current - 1);
    else onTap();
  };

  return (
    <FlatList
      ref={listRef}
      data={items}
      horizontal
      inverted
      pagingEnabled
      keyExtractor={(u, i) => `${i}-${u}`}
      getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
      showsHorizontalScrollIndicator={false}
      initialNumToRender={2}
      maxToRenderPerBatch={2}
      windowSize={5}
      onMomentumScrollEnd={(e) => {
        const i = Math.round(e.nativeEvent.contentOffset.x / width);
        current.current = i;
        onPage(Math.min(i, pages.length - 1));
      }}
      renderItem={({ item, index }) =>
        item === '__end__' ? (
          <View style={{ width, height, justifyContent: 'center' }}>{endCard}</View>
        ) : (
          <ZoomPage url={item} index={index} width={width} height={height} onPress={onPress} onError={onImageError} />
        )
      }
    />
  );
}

const ZoomPage = memo(function ZoomPage({ url, index, width, height, onPress, onError }: {
  url: string;
  index: number;
  width: number;
  height: number;
  onPress: (e: GestureResponderEvent) => void;
  onError: () => void;
}) {
  const { attempt, failed, loaded, onLoaded, fail, retryNow } = usePageLoading(onError);
  return (
    <ScrollView
      style={{ width, height }}
      contentContainerStyle={{ width, height }}
      maximumZoomScale={3}
      minimumZoomScale={1}
      bouncesZoom
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      <Pressable onPress={onPress} style={{ width, height }}>
        {!loaded && !failed && (
          <View style={styles.pageLoading}>
            <ActivityIndicator color={colors.textDim} />
            <Text style={styles.pageNumber}>{index + 1}</Text>
          </View>
        )}
        {failed ? (
          <Pressable style={styles.pageLoading} onPress={retryNow}>
            <Ionicons name="refresh" size={28} color={colors.textMuted} />
            <Text style={styles.pageNumber}>Couldn&apos;t load page {index + 1} · tap to retry</Text>
          </Pressable>
        ) : (
          <Image
            key={attempt}
            source={url}
            style={{ width, height }}
            contentFit="contain"
            cachePolicy="memory-disk"
            onLoad={onLoaded}
            onError={fail}
          />
        )}
      </Pressable>
    </ScrollView>
  );
});

// ---------------------------------------------------------------------------

function EndCard({ chapter, next, onNext, onDetails, mangaTitle }: {
  chapter?: Chapter;
  next?: Chapter;
  onNext: () => void;
  onDetails: () => void;
  mangaTitle: string;
}) {
  return (
    <View style={styles.endCard}>
      <Ionicons name="moon" size={28} color={colors.accent} />
      <Text style={styles.endTitle}>{chapter ? `End of ${chapterLabel(chapter)}` : 'End of chapter'}</Text>
      <Text style={styles.endSub} numberOfLines={2}>{mangaTitle}</Text>
      {next ? (
        <Button
          label={`Next: ${chapterLabel(next)}${isReadable(next) ? '' : ' (official site)'}`}
          icon={isReadable(next) ? 'play-skip-forward' : 'open-outline'}
          onPress={onNext}
          style={{ marginTop: spacing.lg, alignSelf: 'stretch' }}
        />
      ) : (
        <Text style={[styles.endSub, { marginTop: spacing.md }]}>You&apos;re all caught up! 🎉</Text>
      )}
      <Button label="Back to chapters" variant="secondary" onPress={onDetails} style={{ marginTop: spacing.sm, alignSelf: 'stretch' }} />
    </View>
  );
}

function CloseButton({ top }: { top: number }) {
  return (
    <Pressable onPress={() => router.back()} style={[styles.iconBtn, { position: 'absolute', top: top + 6, left: spacing.md }]}>
      <Ionicons name="close" size={24} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.overlay,
  },
  topTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  topSub: { color: colors.textMuted, fontSize: 12, marginTop: 1 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.overlay,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  navText: { color: colors.text, fontWeight: '700' },
  pageText: { color: colors.textMuted, fontWeight: '700', fontVariant: ['tabular-nums'] },
  slowRetry: { position: 'absolute', left: 0, right: 0, bottom: 120, alignItems: 'center', paddingHorizontal: 40 },
  pageLoading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 8 },
  pageNumber: { color: colors.textDim, fontSize: 13 },
  noPages: { color: colors.textMuted, textAlign: 'center', marginBottom: spacing.lg },
  endCard: {
    alignItems: 'center',
    margin: spacing.lg,
    marginTop: spacing.xl,
    marginBottom: 120,
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  endTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: spacing.sm },
  endSub: { color: colors.textMuted, fontSize: 14, marginTop: 4, textAlign: 'center' },
});
