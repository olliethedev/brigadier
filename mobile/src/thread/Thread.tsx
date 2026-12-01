import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useHeaderHeight } from "@react-navigation/elements";
import { ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { Glass } from "../Glass";
import type { Session } from "../../../app/shared/thread";
import { datedMessages } from "../../../app/shared/words";
import { lists, older, openThread, thread } from "../mac/mac";
import { request, streamNow } from "../link";
import { Composer } from "../compose/Composer";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { Screens } from "../mac/MacScreens";
import { useReduceTransparency } from "../sheets/Sheet";
import { Sheets } from "../sheets/Sheets";
import { color, space, text } from "../theme";
import { Cards } from "./Cards";
import { type Line, lineMaker, withSetup } from "../../../app/shared/lines";
import { Row } from "./Row";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

/** The open session's thread, read only: its rows as the desktop draws them, its waiting cards under them. */
export function Thread({ navigation }: NativeStackScreenProps<Screens, "thread">) {
  const open = useSyncExternalStore(thread.subscribe, thread.get);
  useSeen(open?.status === "missing" ? undefined : open?.id);
  const [inset, setInset] = useState(0);
  const header = useHeaderHeight();
  if (!open || (!open.session && open.status === "loading")) return <Centered><ActivityIndicator color={color.foreground} /></Centered>;
  const problem = open.status === "missing" ? `This session is no longer on your ${macWord(isMac())}.` : open.status === "error" ? "Couldn't open this session." : null;
  if (!open.session) return <Centered><Text style={styles.muted}>{problem}</Text></Centered>;
  return (
    <View style={styles.page}>
      {/* Its rows as last seen stay under the reason they're no longer live. */}
      {problem && <Text style={[styles.muted, styles.banner]}>{problem}</Text>}
      <Rows session={open.session} inset={inset} />
      {/* The composer floats over the thread's end, glass, the rows scrolling under it. The keyboard lifts this
          wrapper, not the composer: a keyboard is measured against a frame in the page, and the composer's is in here. */}
      {open.status !== "missing" && (
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={header} style={styles.float} pointerEvents="box-none" onLayout={(e) => setInset(e.nativeEvent.layout.height)}>
          <Composer key={open.id} id={open.id} />
        </KeyboardAvoidingView>
      )}
      <Sheets
        id={open.id}
        onOpen={(id, title) => {
          openThread(id);
          navigation.setParams({ id, title });
        }}
      />
    </View>
  );
}

/**
 * The open session is read up to the end its row shows, as the desktop's sidebar/seen.ts: on opening it, on each
 * later end while it stays open, and again once signed in after a lost stream. That clears its dot here and on the Mac.
 */
function useSeen(id: string | undefined) {
  const finished = useSyncExternalStore(lists.subscribe, () => {
    const row = id ? lists.get().rows.find((each) => each.id === id) : undefined;
    // A mockup's news counts as an end [D560]; the shared row type doesn't name it.
    return row ? Math.max(row.finished ?? 0, (row as { news?: number }).news ?? 0) : -1;
  });
  const conn = useSyncExternalStore(lists.subscribe, () => (lists.get().ready ? streamNow() : -1));
  useEffect(() => {
    if (id && finished >= 0 && conn >= 0) seen(id, finished);
  }, [id, finished, conn]);
}

/** Per chat: the `seen` on its way, and the latest end asked for meanwhile, so an older one never lands last. */
const seenGoing = new Map<string, number | null>();
function seen(id: string, finished: number) {
  if (seenGoing.has(id)) return void seenGoing.set(id, finished);
  seenGoing.set(id, null);
  try {
    request({ op: "run", args: ["seen", id, String(finished)] }, (reply) => {
      const next = seenGoing.get(id);
      seenGoing.delete(id);
      // The stream ended: nothing more on it; the hook sends again once signed in.
      if (reply.error !== "closed" && next != null && next !== finished) seen(id, next);
    });
  } catch {
    // Not connected: sent again once signed in.
    seenGoing.delete(id);
  }
}

/** Rows of a session, newest at the bottom; scrolling up past the first loads the page before it. */
export function Rows({ session, onOlder = older, inset = 0 }: { session: Session; onOlder?: () => void; inset?: number }) {
  const make = useMemo(lineMaker, []);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const turns = useMemo(() => new Map(session.turns.map((t) => [t.id, t])), [session.turns]);
  const work = useMemo(() => new Map((session.work ?? []).map((w) => [w.turnId, w])), [session.work]);
  const lines = setupRow(make(session.items, turns, work, opened), session);
  const dated = useMemo(() => datedMessages(session.items), [session.items]);
  const flat = useReduceTransparency();
  const list = useRef<FlatList<Line>>(null);
  const atEnd = useRef(true);
  // The reader's distance from the end, and when the first row last changed (an older page came in above).
  const fromEnd = useRef(0);
  const top = useRef<{ id: string; at: number; session?: Session }>({ id: "", at: 0 });
  // The content's height and the list's own.
  const height = useRef(0);
  const view = useRef(0);
  // Not before the reader scrolls: the flat list opens at its top for a moment, before it is at its end.
  const [scrolled, setScrolled] = useState(false);
  // Read far enough from the newest row for the jump back to it to show.
  const [away, setAway] = useState(false);
  // A list remade for the setting opens at its end, not where the other one was.
  useLayoutEffect(() => {
    atEnd.current = true;
    setScrolled(false);
  }, [flat]);
  // From the measured heights: scrollToEnd reckons from its rows' measurements, none yet as the list opens.
  const toEnd = () => list.current?.scrollToOffset({ offset: Math.max(0, height.current - view.current), animated: false });
  // The keyboard shortens the list over its animation, so its end is only reachable once the keyboard is up.
  useEffect(() => {
    if (!flat) return;
    const up = Keyboard.addListener("keyboardDidShow", () => atEnd.current && toEnd());
    return () => up.remove();
  }, [flat]);
  // Inverted, so it opens at the newest row and stays there as rows come.
  const data = useMemo(() => (flat ? lines : lines.slice().reverse()), [lines, flat]);
  const toggle = (id: string) =>
    setOpened((was) => {
      const next = new Set(was);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const cards = <Cards approvals={session.approvals} questions={session.questions} session={session.id} />;
  const loading = session.before != null ? <ActivityIndicator style={{ padding: space(4) }} color={color.mutedForeground} /> : undefined;
  // shortcut: two list paths because iOS 27.2 does not draw a flipped scroll view under Reduce Transparency, move to one non-inverted path when the thread list is next reworked
  const shape = flat
    ? {
        // Oldest first, opening at the end and following new rows while the reader is there; a page put on top keeps the row being read in place.
        contentContainerStyle: [styles.content, styles.flat, { paddingBottom: space(8) + inset }],
        maintainVisibleContentPosition: { minIndexForVisible: 0 },
        onScroll: ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
          fromEnd.current = e.contentSize.height - e.contentOffset.y;
          atEnd.current = fromEnd.current - e.layoutMeasurement.height < 40;
          setAway(fromEnd.current - e.layoutMeasurement.height > AWAY);
        },
        // The list taller or shorter (the composer growing, the keyboard going) keeps the newest row in sight.
        onLayout: (e: LayoutChangeEvent) => {
          view.current = e.nativeEvent.layout.height;
          if (atEnd.current) toEnd();
        },
        onContentSizeChange: (_w: number, h: number) => {
          const grew = h - height.current;
          height.current = h;
          if (data[0]?.id !== top.current.id) top.current = { id: data[0]?.id, at: Date.now(), session };
          if (atEnd.current) toEnd();
          // The list's own shift misses a page's rows it draws a moment later (it anchors on their placeholder): for a second, the reader stays as far from the end.
          else if (Date.now() - top.current.at < 1000) {
            // But news from the Mac meanwhile grew below the reader, whom the list keeps in place: as far from the new end, then.
            if (session !== top.current.session) {
              top.current.session = session;
              fromEnd.current += grew;
            } else list.current?.scrollToOffset({ offset: h - fromEnd.current, animated: false });
          }
        },
        // A touch ends that second: a row the reader opens grows below them, which the list's own shift keeps right.
        onTouchStart: () => (top.current.at = 0),
        onScrollBeginDrag: () => setScrolled(true),
        onStartReached: scrolled ? () => void onOlder() : undefined,
        onStartReachedThreshold: 0.5,
        ListHeaderComponent: loading,
        ListFooterComponent: cards,
      }
    : {
        inverted: true,
        onScroll: ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => setAway(e.contentOffset.y > AWAY),
        contentContainerStyle: [styles.content, { paddingTop: space(8) + inset }],
        // Rows coming in keep the one being read in place; near the newest, it follows them.
        maintainVisibleContentPosition: { minIndexForVisible: 0, autoscrollToTopThreshold: 40 },
        onEndReached: () => void onOlder(),
        onEndReachedThreshold: 0.5,
        // Inverted: the header is at the bottom, under the newest row.
        ListHeaderComponent: cards,
        ListFooterComponent: loading,
      };
  const newest = () => list.current?.scrollToOffset({ offset: flat ? Math.max(0, height.current - view.current) : 0, animated: true });
  return (
    <View style={styles.page}>
      <FlatList
        // Remade when the setting changes: an offset of one list is the other end of the other.
        key={flat ? "flat" : "inverted"}
        ref={list}
        style={styles.page}
        data={data}
        keyExtractor={(line) => line.id}
        renderItem={({ item }) => <Row line={item} onToggle={toggle} dated={dated.has(item.id)} />}
        {...shape}
      />
      {away && (
        <View style={[styles.jump, { bottom: inset + space(2) }]} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel="Jump to the newest" onPress={newest}>
            <Glass interactive style={styles.round}>
              <SymbolView name="arrow.down" size={17} weight="semibold" tintColor={color.foreground} />
            </Glass>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** How far from the newest row, in points, the jump back to it shows. */
const AWAY = 200;

/** The worktree's setup row under its input (app/shared/lines.ts); before its input is in (a start still setting up, or one that failed doing it), the newest row. */
const setupRow = (rows: Line[], session: Session): Line[] =>
  session.setup?.after === null ? [...rows, { type: "setup", id: `${session.id}:setup`, gap: rows.length ? "turn" : "first", setup: session.setup }] : withSetup(rows, session.id, session.setup);

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={[styles.page, { alignItems: "center", justifyContent: "center", padding: space(6) }]}>{children}</View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#000" },
  float: { position: "absolute", left: 0, right: 0, bottom: 0 },
  jump: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  // The desktop's COLUMN, px-4, and the thread's pb-8 under the newest row: the list is inverted, so its top here.
  // Each row's gap is above it (Row.tsx).
  content: { paddingHorizontal: space(4), paddingTop: space(8) },
  // Not inverted: the pb-8 under the newest row, a short thread at the bottom as the inverted one.
  flat: { paddingTop: 0, paddingBottom: space(8), flexGrow: 1, justifyContent: "flex-end" },
  muted: { ...text.sm, color: color.mutedForeground, textAlign: "center" },
  banner: { padding: space(3), borderBottomWidth: 1, borderBottomColor: color.border },
});
