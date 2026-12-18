import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  getProvider,
  searchAll,
  searchManga,
  splitId,
  visibleProviders,
  type Manga,
  type MangaType,
  type MultiSearchState,
  type SortOrder,
} from '../../providers';
import { ANIME_STATUS_FILTERS, FORMAT_LABELS } from '../../providers/anilistAnime';
import { countFilters, type TitleFilters } from '../../providers/types';
import { AnimeFilterSheet } from '../../components/anime/FilterSheet';
import { externalSites } from '../../providers/external';
import { MangaCard } from '../../components/MangaCard';
import { Chip, EmptyState, ErrorView, SourceIcon } from '../../components/ui';
import { activeProviderId, contentRatings, useSettings } from '../../store/library';
import { useScheme } from '../../store/appearance';
import { reportProblem, reportSlow } from '../../store/diagnostics';
import { SLOW_LOAD_MS } from '../../utils/diagnostics';
import { colors, radius, spacing, themedStyles } from '../../theme';

const TYPES: { key: MangaType | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'manhwa', label: 'Manhwa' },
  { key: 'manga', label: 'Manga' },
  { key: 'manhua', label: 'Manhua' },
];

const ORDERS: { key: SortOrder; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'followedCount', label: 'Popular', icon: 'flame' },
  { key: 'latestUploadedChapter', label: 'Updated', icon: 'time' },
  { key: 'rating', label: 'Top rated', icon: 'star' },
  { key: 'createdAt', label: 'New', icon: 'sparkles' },
];

const COLUMNS = 3;
const PAGE = 30;
/** Room for the search bar and chips until they have been measured. */
const HEADER_GUESS = 150;

export default function SearchScreen() {
  useScheme();
  const params = useLocalSearchParams<{ type?: string; order?: string; q?: string; n?: string }>();
  const [settings] = useSettings();
  // 'all' searches every source at once when you type a title; browsing (no title) uses your chosen source.
  const [chosenSource, setSource] = useState<string>('all');
  // 18+ sources are left out entirely while "Show mature titles" is off.
  const novel = settings.contentKind === 'novel';
  const anime = settings.contentKind === 'anime';
  /** Manga, manhwa or manhua: only comics have the type filter and the extra websites. */
  const comics = !novel && !anime;
  const sources = visibleProviders(settings.showMature, settings.contentKind);
  const source = chosenSource === 'all' || sources.some((p) => p.id === chosenSource) ? chosenSource : 'all';
  const provider = getProvider(source === 'all' ? activeProviderId(settings) : source);
  const { width } = useWindowDimensions();
  const cardWidth = Math.floor((width - spacing.lg * 2 - spacing.md * (COLUMNS - 1)) / COLUMNS);

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [type, setType] = useState<MangaType | 'all'>('all');
  const [order, setOrder] = useState<SortOrder>('followedCount');
  // Anime: genres, format, airing status and year (see src/components/anime/FilterSheet.tsx).
  const [filters, setFilters] = useState<TitleFilters>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const filterCount = anime ? countFilters(filters) : 0;
  const [items, setItems] = useState<Manga[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const multiState = useRef<MultiSearchState | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  // The search bar and the chips slide away while you scroll down and come back as soon as you scroll up.
  const listRef = useRef<FlatList<any>>(null);
  const [headerH, setHeaderH] = useState(HEADER_GUESS);
  const [scrollY] = useState(() => new Animated.Value(0));
  const hide = useMemo(() => {
    // Overscroll (pulling past the top) must not count as scrolling up or down.
    const offset = scrollY.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: 'clamp' });
    return Animated.diffClamp(offset, 0, headerH);
  }, [scrollY, headerH]);
  const headerStyle = {
    transform: [{ translateY: Animated.multiply(hide, -1) }],
    opacity: hide.interpolate({ inputRange: [0, headerH * 0.7, headerH], outputRange: [1, 0.4, 0], extrapolate: 'clamp' }),
  };
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }),
    [scrollY],
  );

  // "All sources" + a title: one row per source (source name on top, its titles in a line below).
  const grouped = source === 'all' && !!debounced;
  const groups = useMemo(() => {
    if (!grouped) return [];
    return sources
      .map((p) => ({ id: p.id, name: p.name, iconUrl: p.iconUrl, items: items.filter((m) => splitId(m.id).provider.id === p.id) }))
      .filter((g) => g.items.length > 0);
  }, [grouped, items, sources]);

  // Allow Discover's "See all" to preset filters. This adjusts state while rendering (React's recommended way
  // to react to a changed prop), which also applies the preset on the very first render.
  const [appliedParams, setAppliedParams] = useState<{ type?: string; order?: string; n?: string }>({});
  if (appliedParams.type !== params.type || appliedParams.order !== params.order || appliedParams.n !== params.n) {
    setAppliedParams({ type: params.type, order: params.order, n: params.n });
    // "Search in app" (long-press on a title): type the title in and search every source right away.
    if (params.q && params.n !== appliedParams.n) {
      setQuery(params.q);
      setDebounced(params.q.trim());
      setSource('all');
      setType('all');
    }
    if (params.type && TYPES.some((t) => t.key === params.type)) setType(params.type as MangaType | 'all');
    if (params.order && ORDERS.some((o) => o.key === params.order)) setOrder(params.order as SortOrder);
  }

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 400);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(
    async (offset: number) => {
      const id = ++requestId.current;
      // A new search starts at the top, with the search bar and chips back in view.
      if (offset === 0) listRef.current?.scrollToOffset({ offset: 0, animated: false });
      if (offset === 0) setLoading(true);
      else setLoadingMore(true);
      setError(null);
      const startedAt = Date.now();
      try {
        const base = {
          title: debounced || undefined,
          type: comics ? type : ('all' as const), // novels and anime have no manga/manhwa/manhua split
          order: debounced ? ('relevance' as SortOrder) : order,
          language: settings.language,
          ratings: contentRatings(settings),
          limit: PAGE,
          kind: settings.contentKind,
          filters: filterCount > 0 ? filters : undefined,
        };
        let pageItems: Manga[];
        if (source === 'all' && debounced) {
          // Search every source at once and merge the results.
          if (offset === 0) multiState.current = undefined;
          // On a fresh search, show each source's results the moment it answers instead of waiting for the slowest one.
          const onProgress =
            offset === 0
              ? (partial: Manga[]) => {
                  if (id === requestId.current) setItems(partial);
                }
              : undefined;
          const res = await searchAll({ ...base, offset: 0 }, multiState.current, onProgress);
          if (id !== requestId.current) return;
          multiState.current = res.state;
          pageItems = res.items;
          setHasMore(res.hasMore);
          setTotal(0);
        } else {
          const page = await searchManga({ ...base, provider: source === 'all' ? activeProviderId(settings) : source, offset });
          if (id !== requestId.current) return;
          pageItems = page.items;
          setHasMore(offset + page.items.length < page.total);
          setTotal(page.total);
        }
        setItems((prev) => {
          if (offset === 0) return pageItems;
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...pageItems.filter((m) => !seen.has(m.id))];
        });
        const took = Date.now() - startedAt;
        if (took >= SLOW_LOAD_MS) reportSlow(`Search (${source === 'all' && debounced ? 'all sources' : source === 'all' ? activeProviderId(settings) : source})`, took);
      } catch (e: any) {
        if (id === requestId.current) {
          setError(e?.message ?? 'Search failed');
          reportProblem('load', 'Search did not work', e?.message ?? 'Search failed');
        }
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [debounced, type, order, settings, source, comics, filters, filterCount],
  );

  // Start (or restart) the search whenever a filter changes. It begins on the next tick, so the loading state
  // is not set synchronously inside the effect; a newer change cancels a search that has not started yet.
  useEffect(() => {
    const t = setTimeout(() => load(0), 0);
    return () => clearTimeout(t);
  }, [load]);

  const onEndReached = () => {
    if (!loading && !loadingMore && hasMore && items.length < 9900) load(items.length);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Animated.View
        style={[styles.header, headerStyle]}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h > 0 && h !== headerH) setHeaderH(h);
        }}
      >
      <View style={styles.searchBar}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={anime ? 'Search anime…' : novel ? 'Search light novels…' : 'Search manga, manhwa, manhua…'}
          placeholderTextColor={colors.textDim}
          style={styles.input}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="while-editing"
          onSubmitEditing={() => Keyboard.dismiss()}
        />
      </View>

      <View>
        {sources.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { paddingBottom: 0 }]}>
            <Chip label="All sources" icon="globe-outline" active={source === 'all'} color={colors.moon} onPress={() => setSource('all')} />
            {sources.map((p) => (
              <Chip
                key={p.id}
                label={p.name}
                leading={<SourceIcon name={p.name} iconUrl={p.iconUrl} />}
                active={source === p.id}
                color={colors.moon}
                onPress={() => setSource(p.id)}
              />
            ))}
          </ScrollView>
        )}
        {anime && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { paddingBottom: 0 }]}>
            <Chip
              label={filterCount > 0 ? `Filters (${filterCount})` : 'Filters'}
              icon="options-outline"
              active={filterCount > 0}
              onPress={() => setFilterOpen(true)}
            />
            {/* Each chosen filter, tap to remove it. */}
            {filterLabels(filters).map((f) => (
              <Chip key={f.key} label={`${f.label}  ✕`} active color={colors.moon} onPress={() => setFilters((cur) => f.remove(cur))} />
            ))}
          </ScrollView>
        )}
        {comics && externalSites.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, { paddingBottom: 0 }]}>
            {externalSites.map((site) => (
              <Chip
                key={site.id}
                label={debounced && site.searchUrl ? `Search “${debounced}” on ${site.name}` : `Open ${site.name}`}
                leading={<SourceIcon name={site.name} iconUrl={site.iconUrl} />}
                icon="open-outline"
                color={colors.moon}
                onPress={() =>
                  WebBrowser.openBrowserAsync(debounced && site.searchUrl ? site.searchUrl(debounced) : site.homeUrl).catch(() => {})
                }
              />
            ))}
          </ScrollView>
        )}
        {comics && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {TYPES.filter((t) => t.key === 'all' || provider.types.includes(t.key as MangaType)).map((t) => (
              <Chip key={t.key} label={t.label} active={type === t.key} onPress={() => setType(t.key)} />
            ))}
          </ScrollView>
        )}
        {!debounced && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chips, comics && { paddingTop: 0 }]}>
            {ORDERS.filter((o) => provider.sorts.includes(o.key)).map((o) => (
              <Chip
                key={o.key}
                label={o.label}
                icon={o.icon}
                active={order === o.key}
                color={colors.moon}
                onPress={() => setOrder(o.key)}
              />
            ))}
          </ScrollView>
        )}
      </View>
      </Animated.View>

      {loading && items.length === 0 ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: headerH + 60 }} size="large" />
      ) : error && items.length === 0 ? (
        <View style={{ flex: 1, paddingTop: headerH }}>
          <ErrorView message={error} onRetry={() => load(0)} />
        </View>
      ) : (
        <Animated.FlatList
          ref={listRef as any}
          onScroll={onScroll}
          scrollEventThrottle={16}
          key={grouped ? 'grouped' : 'grid'} // numColumns can't change on a live list
          data={(grouped ? groups : items) as any[]}
          keyExtractor={(x: any) => x.id}
          numColumns={grouped ? 1 : COLUMNS}
          renderItem={({ item }: { item: any }) =>
            grouped ? (
              <View>
                <View style={styles.groupHeader}>
                  <SourceIcon name={item.name} iconUrl={item.iconUrl} size={22} />
                  <Text style={styles.groupTitle}>{item.name}</Text>
                  <Text style={styles.groupCount}>{item.items.length}</Text>
                </View>
                <FlatList
                  horizontal
                  data={item.items as Manga[]}
                  keyExtractor={(m) => m.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: spacing.md, paddingHorizontal: spacing.lg }}
                  renderItem={({ item: m }) => <MangaCard manga={m} width={cardWidth} />}
                />
              </View>
            ) : (
              <MangaCard manga={item} width={cardWidth} />
            )
          }
          columnWrapperStyle={grouped ? undefined : { gap: spacing.md, paddingHorizontal: spacing.lg }}
          contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xl, paddingTop: headerH + spacing.sm }}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.6}
          // Search can load hundreds of titles: keep only the cards near the screen alive (each holds a cover picture).
          initialNumToRender={12}
          maxToRenderPerBatch={9}
          windowSize={7}
          removeClippedSubviews
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            debounced ? (
              <Text style={styles.resultCount}>
                {source === 'all'
                  ? `${items.length}${hasMore ? '+' : ''} result${items.length === 1 ? '' : 's'} for “${debounced}” from all sources`
                  : `${total.toLocaleString()} result${total === 1 ? '' : 's'} for “${debounced}”`}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              icon="planet-outline"
              title="Nothing found"
              message={filterCount > 0 ? 'No anime matches every filter. Try removing one.' : 'Try a different title or remove filters.'}
            />
          }
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={{ margin: spacing.lg }} /> : undefined}
        />
      )}
      {filterOpen && (
        <AnimeFilterSheet
          visible
          value={filters}
          showMature={settings.showMature}
          onClose={() => setFilterOpen(false)}
          onApply={(f) => {
            setFilters(f);
            setFilterOpen(false);
          }}
        />
      )}
    </View>
  );
}

/** The chosen anime filters as removable chips. */
function filterLabels(f: TitleFilters): { key: string; label: string; remove: (cur: TitleFilters) => TitleFilters }[] {
  const out: { key: string; label: string; remove: (cur: TitleFilters) => TitleFilters }[] = [];
  for (const g of f.genres ?? []) {
    out.push({ key: `g-${g}`, label: g, remove: (cur) => ({ ...cur, genres: cur.genres?.filter((x) => x !== g).length ? cur.genres.filter((x) => x !== g) : undefined }) });
  }
  if (f.format) out.push({ key: 'format', label: FORMAT_LABELS[f.format] ?? f.format, remove: (cur) => ({ ...cur, format: undefined }) });
  if (f.status) out.push({ key: 'status', label: ANIME_STATUS_FILTERS.find((x) => x.key === f.status)?.label ?? f.status, remove: (cur) => ({ ...cur, status: undefined }) });
  if (f.year) out.push({ key: 'year', label: String(f.year), remove: (cur) => ({ ...cur, year: undefined }) });
  return out;
}

const styles = themedStyles(() => StyleSheet.create({
  // Over the list, so it can slide out of the way; its background hides the titles that pass underneath.
  header: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, backgroundColor: colors.bg },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  input: { flex: 1, color: colors.text, fontSize: 16, height: '100%' },
  chips: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  resultCount: { color: colors.textMuted, paddingHorizontal: spacing.lg, fontSize: 13 },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  groupTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  groupCount: { color: colors.textMuted, fontSize: 13 },
}));
