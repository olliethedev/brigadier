// The Mac's sessions as the desktop's sidebar lists them by projects (sidebar/sidebar.tsx, project-row.tsx, row.tsx,
// components/nav.tsx): Pinned projects, Projects by name, each folding its chats under it, then Chats, the sessions in
// no project; rows by the user's last send, newest first, each with its one trailing mark [D30 D31 D63 D173]; and
// Archived docked below the list (sessions/archived.tsx) [D198].
import { useEffect, useLayoutEffect, useReducer, useState, useSyncExternalStore } from "react";
import { Alert, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { Button as UIButton, ContextMenu, Host, Menu, RNHostView, Section as UISection } from "@expo/ui/swift-ui";
import { buttonStyle, controlSize } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { SafeAreaView } from "react-native-safe-area-context";
import { attentionOf, hueOf, type Hit, type Project, projectInitials, type Row, statusWords } from "../../../app/shared/rows";
import { archivedOf, closed, deleteAsk, deleteFailed, deleting as underWay, laidOver } from "../../../app/shared/session/actions";
import { store } from "../../../app/shared/store";
import { CONNECTION_WORDS, newSessionIn, SIDEBAR_WORDS } from "../../../app/shared/words";
import { Chat, SidebarSpinner } from "../../../app/ui/src/icons";
import { Settings } from "../settings/Settings";
import { Confirm } from "../act/Confirm";
import { Spin } from "../compose/motion";
import { linkOf, macNow } from "../link";
import { computers, type Listed, type ListedProject, shown, useSessions } from "../mac/mac";
import { color, fontWeight, radius, space, spacing, text, touch } from "../theme";
import { actionsOf, deleting, leftWords, rowChoices, rowMenu } from "./actions";

// The tiles' hues in theme.css's order, which is the desktop's TAGS (sidebar/row.tsx) [D283].
const TILES = Object.keys(color).filter((name) => name.startsWith("tile") && name !== "tileInk").map((name) => color[name]!);

/**
 * A project's badge, the desktop's ProjectBadge: an emoji picked in its settings, else its initials on its tile's hue,
 * picked or from its name; no project, the chat bubble its tab shows [D62 D214].
 * shortcut: no logo or picked image, which the desktop reads from the Mac's `/project-icon/`; initials stand in.
 */
export function ProjectBadge({ project }: { project: Pick<Project, "name" | "icon"> | undefined }) {
  if (!project) return <Chat className="size-icon-md" />;
  const at = project.icon?.indexOf(":") ?? -1;
  const [kind, value] = project.icon && at > 0 ? [project.icon.slice(0, at), project.icon.slice(at + 1)] : [];
  if (kind === "emoji") return <View style={[st.badge, { backgroundColor: color.fill }]}><Text style={{ ...text.base, lineHeight: spacing.iconMd }}>{value}</Text></View>;
  const hue = TILES[kind === "tag" ? Number(value) : hueOf(project.name, TILES.length)] ?? TILES[0];
  return (
    <View style={[st.badge, { backgroundColor: hue }]}>
      <Text style={{ ...text.badge, color: color.tileInk }}>{projectInitials(project.name)}</Text>
    </View>
  );
}

/** A row's one trailing mark, the desktop's SidebarMark: a spinner while it runs, a small blue dot when it has news or needs you. */
function SidebarMark({ mark, label }: { mark: Row["mark"]; label: string }) {
  if (mark === "working")
    return (
      <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={st.slot}>
        <Spin><SidebarSpinner className="size-icon-sm text-foreground" /></Spin>
      </View>
    );
  if (mark === "needs" || mark === "amber" || mark === "unread")
    return (
      <View style={st.slot}>
        <View accessible accessibilityRole="image" accessibilityLabel={label} style={st.dot} />
      </View>
    );
  return null;
}

type Line = { kind: "project"; project: ListedProject; open: boolean; dot: boolean } | { kind: "row"; row: Listed; indent: boolean; snippet?: string; badged?: boolean } | { kind: "empty"; words: string; indent: boolean; of: string };
type Section = { key: string; title: string; open: boolean; data: Line[] };

const byLastSend = (a: Row, b: Row) => b.sent - a.sent || b.id.localeCompare(a.id);

/**
 * The Mac's sessions, as the desktop's sidebar by projects. A tap on a section's title or a project folds it; each
 * project's pencil starts a new session there. A held row offers its own actions (`actions.ts`), each shown at once
 * till Rust's row has it. A search, as the desktop's ⌘K, lists those whose title has the words, then
 * those whose messages do, Rust's best message under each (`search`).
 */
export function Sessions({ onOpen, onSamples, onNew }: { onOpen: (row: Listed) => void; onSamples: () => void; onNew: (project: ListedProject) => void }) {
  // All the connected computers' sessions, or one computer's [phone-polish D24, D25].
  const [pc, setPc] = useState("all");
  const { rows: rust, projects, ready, pcs } = useSessions(pc);
  // A computer whose stream ended leaves its tab: the list shows all again.
  useEffect(() => void (pc !== "all" && !pcs.some((each) => each.pk === pc) && setPc("all")), [pc, pcs]);
  // Rows of a computer no longer connected (shown till its next snapshot comes) are inert.
  const macOf = (row: Listed) => (pcs.some((each) => each.pk === row.mac) ? row.mac : undefined);
  // Each connected computer's queue lays its actions over its rows, and waits on its own rows, whichever are shown.
  const all = useSyncExternalStore(computers.subscribe, computers.get);
  const connected = pcs.map((each) => each.pk).join();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const offs = pcs.map((each) => actionsOf(each.pk).queues.subscribe(redraw));
    return () => offs.forEach((off) => off());
  }, [connected]);
  useEffect(() => pcs.forEach((each) => actionsOf(each.pk).caught(all[each.pk]?.rows)), [all, connected]);
  const pending = new Map(pcs.flatMap((each) => [...actionsOf(each.pk).queues.get()]));
  const rows = laidOver(rust, pending)!;
  const asked = useSyncExternalStore(deleting.subscribe, deleting.get);
  const words = asked && deleteAsk([asked.row], asked.running);
  // What's folded, by the desktop's keys: "pinned", "projects", "none" and `project:<id>`.
  const [folded, setFolded] = useState<string[]>([]);
  const isOpen = (key: string) => !folded.includes(key);
  const toggle = (key: string) => (key === "archived" ? setDockOpen(!dockOpen) : setFolded(isOpen(key) ? [...folded, key] : folded.filter((each) => each !== key)));
  // The dock's fold, folded at first as the desktop's.
  const [dockOpen, setDockOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ q: string; hits: Hit[] }>({ q: "", hits: [] });
  const needle = query.trim();
  // Each computer shown is searched.
  const searching = pc === "all" ? pcs.map((each) => each.pk).join() : pc;
  useEffect(() => {
    if (!needle) return;
    const asking = setTimeout(async () => {
      const replies = await Promise.all(searching.split(",").filter(Boolean).map((pk) => linkOf(pk).ask({ op: "search", q: needle }).catch(() => null)));
      setHits({ q: needle, hits: replies.flatMap((reply) => (reply?.ok ? reply.hits : [])) });
    }, 200);
    return () => clearTimeout(asking);
  }, [needle, searching]);

  const navigation = useNavigation();
  // The bar's ⋯: what the list's foot held, as an iOS menu; the search, iOS's own bar under the large title.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerSearchBarOptions: { placeholder: "Search sessions", autoCapitalize: "none", hideWhenScrolling: false, onChangeText: (e: { nativeEvent: { text: string } }) => setQuery(e.nativeEvent.text) },
      unstable_headerRightItems: () => [
        {
          type: "menu",
          label: "More",
          icon: { type: "sfSymbol", name: "ellipsis" },
          menu: {
            items: [
              { type: "action", label: "Settings", icon: { type: "sfSymbol", name: "gearshape" }, onPress: () => setSettingsOpen(true) },
              ...(__DEV__ ? [{ type: "action" as const, label: "Samples", icon: { type: "sfSymbol" as const, name: "square.grid.2x2" as const }, onPress: onSamples }] : []),
            ],
          },
        },
      ],
    });
  }, [navigation]);

  const live = rows.filter(shown).sort(byLastSend);
  const archived = archivedOf(rows.filter((row) => !row.noteChat && !row.worker && !underWay(row)));
  const projectOf = new Map(projects.map((project) => [`${project.mac}:${project.id}`, project]));
  const chatsIn = (project: ListedProject) => live.filter((row) => row.project === project.id && row.mac === project.mac);
  const homeless = live.filter((row) => !row.project || !projectOf.has(`${row.mac}:${row.project}`));
  const byName = [...projects].filter((p) => !p.removing || chatsIn(p).length > 0).sort((a, b) => a.name.localeCompare(b.name));
  const projectLines = (list: ListedProject[]) =>
    list.flatMap((project): Line[] => {
      const key = `project:${project.mac}:${project.id}`;
      const chats = chatsIn(project);
      const head: Line = { kind: "project", project, open: isOpen(key), dot: !isOpen(key) && attentionOf(chats, null) };
      if (!isOpen(key)) return [head];
      return [head, ...(chats.length ? chats.map((row): Line => ({ kind: "row", row, indent: true })) : [{ kind: "empty", words: SIDEBAR_WORDS.noChats, indent: true, of: key } as const])];
    });
  const section = (key: string, title: string, data: Line[]): Section => ({ key, title, open: isOpen(key), data: isOpen(key) ? data : [] });
  const pinned = byName.filter((p) => p.pinned).sort((a, b) => b.pinned! - a.pinned!);
  const unpinned = byName.filter((p) => !p.pinned);

  // A search reaches archived sessions too, as the desktop's ⌘K does.
  const searched = rows.filter((row) => !row.noteChat && !row.worker).sort(byLastSend);
  const titled = searched.filter((row) => (row.title || "").toLowerCase().includes(needle.toLowerCase()));
  const snippets = new Map((hits.q === needle ? hits.hits : []).map((hit) => [hit.id, hit.snippet]));
  const found = [...titled, ...searched.filter((row) => snippets.has(row.id) && !titled.includes(row))];

  const sections: Section[] = needle
    ? found.length ? [{ key: "found", title: "Sessions", open: true, data: found.map((row): Line => ({ kind: "row", row, indent: false, snippet: snippets.get(row.id) })) }] : []
    : !ready && !rows.length
      ? []
      : [
          ...(pinned.length ? [section("pinned", SIDEBAR_WORDS.pinned, projectLines(pinned))] : []),
          ...(unpinned.length ? [section("projects", SIDEBAR_WORDS.projects, projectLines(unpinned))] : []),
          section("none", SIDEBAR_WORDS.chats, homeless.length ? homeless.map((row): Line => ({ kind: "row", row, indent: false })) : [{ kind: "empty", words: SIDEBAR_WORDS.noChatsYet, indent: false, of: "none" }]),
          // The desktop's Archived dock as the list's last section, folded at first: iOS keeps its search bar down there.
          ...(archived.length ? [{ key: "archived", title: `${SIDEBAR_WORDS.archived} · ${archived.length}`, open: dockOpen, data: dockOpen ? archived.map((row): Line => ({ kind: "row", row: row.lifecycle?.left ? { ...row, mark: "amber" } : row, indent: false, badged: true })) : [] }] : []),
        ];
  return (
    <>
    <SectionList
      style={st.page}
      contentContainerStyle={st.list}
      contentInsetAdjustmentBehavior="automatic"
      sections={sections}
      keyExtractor={(line) => (line.kind === "project" ? `p:${line.project.mac}:${line.project.id}` : line.kind === "row" ? `${line.row.mac}:${line.row.id}` : `e:${line.of}`)}
      stickySectionHeadersEnabled={false}
      ItemSeparatorComponent={Hair}
      renderSectionHeader={({ section: { key, title, open } }) => (
        <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} disabled={key === "found"} onPress={() => toggle(key)} style={st.head}>
          <Text style={st.sectionTitle} numberOfLines={1}>{title}</Text>
          {key !== "found" && <Fold open={open} />}
        </Pressable>
      )}
      ListHeaderComponent={
        <>
          {/* shortcut: plain words for All and each computer; the redesign draws them as its capsule tabs. */}
          {pcs.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.tabs}>
              {[{ pk: "all", name: "All" }, ...pcs].map((each) => (
                <Pressable key={each.pk} accessibilityRole="tab" accessibilityState={{ selected: pc === each.pk }} onPress={() => setPc(each.pk)} hitSlop={8}>
                  <Text style={[st.faint, pc === each.pk && { color: color.foreground }]}>{each.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {/* Rows of a lost stream stay but are inert: say why, under the title. */}
          {!ready && rows.length ? <Text style={st.offline}>{CONNECTION_WORDS.connecting}</Text> : null}
        </>
      }
      renderItem={({ item }) =>
        item.kind === "project" ? (
          <ProjectRow project={item.project} open={item.open} dot={item.dot} onToggle={() => toggle(`project:${item.project.mac}:${item.project.id}`)} onNew={() => onNew(item.project)} />
        ) : item.kind === "row" ? (
          <SessionRow row={item.row} indent={item.indent} badged={item.badged} project={item.row.project ? projectOf.get(`${item.row.mac}:${item.row.project}`) : undefined} mac={macOf(item.row)} snippet={item.snippet} onOpen={onOpen} />
        ) : (
          <Text style={[st.empty, item.indent && st.indent, !item.indent && { color: color.quietForeground }]}>{item.words}</Text>
        )
      }
      ListEmptyComponent={<Text style={st.empty}>{needle ? `No sessions match “${needle}”` : CONNECTION_WORDS.connecting}</Text>}
      // Room for the floating New chat.
      ListFooterComponent={<View style={{ height: 96 }} />}
    />
    {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
    {/* New chat floats over the list, as iOS's own apps put their main action; its menu lists the projects. */}
    {byName.length > 0 && !needle && (
      <SafeAreaView edges={["bottom"]} pointerEvents="box-none" style={st.float}>
        <Host matchContents>
          <Menu label="New chat" systemImage="square.and.pencil" modifiers={[buttonStyle("glass"), controlSize("large")]}>
            {byName.map((project) => <UIButton key={`${project.mac}:${project.id}`} label={project.name} onPress={() => onNew(project)} />)}
          </Menu>
        </Host>
      </SafeAreaView>
    )}
    {asked && words && asked.mac === macNow() && (
      <Confirm
        mac={asked.mac}
        title={words.title}
        body={words.description}
        confirm={words.confirm}
        shown={asked.row.folder ?? asked.row.title ?? SIDEBAR_WORDS.untitled}
        args={["delete", asked.row.id, "--branch", "keep"]}
        onDone={(reply) => {
          deleting.set(null);
          if (reply && !reply.ok) Alert.alert(deleteFailed(asked.row, reply));
        }}
      />
    )}
    </>
  );
}

// Rows a hair apart, as the desktop's NavList.
const Hair = () => <View style={{ height: 1 }} />;

/** A project's row, the desktop's ProjectRow: its badge, its name, a dot while folded over a session that needs you, and its New session. */
function ProjectRow({ project, open, dot, onToggle, onNew }: { project: Project; open: boolean; dot: boolean; onToggle: () => void; onNew: () => void }) {
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={project.name} accessibilityState={{ expanded: open }} onPress={onToggle} style={({ pressed }) => [st.row, st.indent, st.projectRow, pressed && st.pressed]}>
        <Text style={st.title} numberOfLines={1}>{project.name}</Text>
        <Fold open={open} />
        <View style={{ flex: 1 }} />
        {dot && <SidebarMark mark="unread" label={SIDEBAR_WORDS.attention} />}
      </Pressable>
      {/* On the desktop it shows on hover; a phone has none, so it stays: beside the fold, so VoiceOver reaches it. */}
      <View style={st.projectAction}>
        <Pressable accessibilityRole="button" accessibilityLabel={newSessionIn(project.name)} onPress={onNew} hitSlop={(touch - space(5)) / 2} style={({ pressed }) => [st.action, pressed && st.pressed]}>
          <SymbolView name="square.and.pencil" size={18} tintColor={color.mutedForeground} />
        </Pressable>
      </View>
      <View pointerEvents="none" style={st.badgeAt}>
        <ProjectBadge project={project} />
      </View>
    </View>
  );
}

/**
 * A session on one line, the desktop's SessionRowItem: with `badged` (the dock's) its project's badge first; its title and
 * its mark; under its project, at the name's x. A search's hit has its message under the title. `mac`, the Mac its list
 * came from; none, a stale list's, it is inert.
 */
function SessionRow({ row, badged, project, indent, snippet, mac, onOpen }: { row: Listed; badged?: boolean; project?: Project; indent: boolean; snippet?: string; mac?: string; onOpen: (row: Listed) => void }) {
  const onPress = mac === undefined ? undefined : () => onOpen(row);
  // VoiceOver's Actions opens them from the bottom: iOS's context menu is the RN row's host's, out of VoiceOver's reach.
  const onActions = mac === undefined ? undefined : () => rowMenu(row, mac);
  const title = row.title || SIDEBAR_WORDS.untitled;
  const words = statusWords(row);
  const line = (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, words].filter(Boolean).join(", ")} accessibilityHint={onActions && "Hold for its actions"} accessibilityActions={onActions && [{ name: "longpress", label: "Actions" }]} onAccessibilityAction={onActions} onPress={onPress} style={({ pressed }) => [st.row, indent && st.indent, pressed && st.pressed]}>
      {badged && <ProjectBadge project={project} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[st.chatTitle, row.archived ? { color: color.markerForeground } : null]} numberOfLines={1}>{title}</Text>
        {snippet || words ? <Text style={st.snippet} numberOfLines={1}>{snippet ?? words}</Text> : null}
      </View>
      <View style={!closed(row) && { marginRight: space(0.5) }}>
        <SidebarMark mark={row.mark} label={words ?? ""} />
      </View>
    </Pressable>
  );
  if (mac === undefined) return line;
  const items = rowChoices(row, mac).map((each) => <UIButton key={each.label} label={each.label} systemImage={each.icon} role={each.label === "Delete" ? "destructive" : "default"} onPress={each.run} />);
  const left = leftWords(row);
  // Held, iOS's own context menu lifts the row over its actions.
  return (
    <Host matchContents={{ vertical: true }}>
      <ContextMenu>
        <ContextMenu.Items>{left ? <UISection title={left}>{items}</UISection> : items}</ContextMenu.Items>
        <ContextMenu.Trigger>
          <RNHostView matchContents={{ vertical: true }}>{line}</RNHostView>
        </ContextMenu.Trigger>
      </ContextMenu>
    </Host>
  );
}

/** A fold's chevron: right while folded, down while open. */
const Fold = ({ open }: { open: boolean }) => <SymbolView name={open ? "chevron.down" : "chevron.right"} size={13} weight="semibold" tintColor={color.faintForeground} />;

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#000" },
  list: { paddingHorizontal: space(2), paddingBottom: space(2) },
  float: { position: "absolute", right: 16, bottom: 64 },
  // The desktop's sidebar search field (pull-requests/nav.tsx, settings/shell.tsx).
  searchBox: { paddingTop: space(2) },
  search: { flexDirection: "row", alignItems: "center", gap: space(2), height: spacing.navSearch, paddingHorizontal: space(3), borderRadius: radius.capsule, borderWidth: 1, borderColor: color.fillActive, backgroundColor: color.fill },
  searchText: { ...text.sm, color: color.foreground, flex: 1, padding: 0 },
  // NavSection's title row, a section's gap (gap-4) over it.
  head: { flexDirection: "row", alignItems: "center", gap: space(1), minHeight: spacing.sectionTitle, marginTop: space(4), marginBottom: space(1), paddingLeft: space(2), paddingRight: space(1.5) },
  sectionTitle: { fontSize: 15, fontWeight: "600", color: color.mutedForeground, flexShrink: 1 },
  // NavRow: r10, ps-2 pe-1.5, gap-2; as tall as a finger needs, where the desktop's is 30.
  row: { flexDirection: "row", alignItems: "center", gap: space(3), minHeight: 52, borderRadius: 14, paddingLeft: space(2), paddingRight: space(1.5) },
  indent: { paddingLeft: space(8) },
  // The project row leaves its New session room at its end; the button sits over it, a sibling.
  projectRow: { paddingRight: space(1.5) + space(5.25) + space(2) },
  projectAction: { position: "absolute", top: 0, bottom: 0, right: space(1.5), justifyContent: "center" },
  pressed: { backgroundColor: color.fill },
  title: { fontSize: 17, fontWeight: "600", color: color.foreground, flexShrink: 1 },
  chatTitle: { fontSize: 17, color: color.foreground },
  snippet: { fontSize: 13, color: color.mutedForeground, marginTop: 2 },
  slot: { width: space(5.25), height: space(5), alignItems: "center", justifyContent: "center" },
  dot: { width: space(1.5), height: space(1.5), borderRadius: radius.capsule, backgroundColor: color.link },
  // RowAction: 21×20, its 14 glyph.
  action: { width: space(5.25), height: space(5), borderRadius: radius.xs, alignItems: "center", justifyContent: "center" },
  badge: { width: spacing.iconMd, height: spacing.iconMd, borderRadius: radius.badge, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  // Over the room the row leaves it, 5 in, as RowAction's 22 square there.
  badgeAt: { position: "absolute", top: 0, bottom: 0, left: space(1.25), width: space(5.5), alignItems: "center", justifyContent: "center" },
  offline: { fontSize: 13, color: color.mutedForeground, textAlign: "center", paddingVertical: space(2) },
  empty: { ...text.sm, color: color.faintForeground, minHeight: spacing.navRow, paddingHorizontal: space(2), lineHeight: spacing.navRow },
  footer: { padding: space(5), alignItems: "center", gap: space(4) },
  settings: { flexDirection: "row", alignItems: "center", gap: space(2), minHeight: 44 },
  settingsText: { ...text.label, color: color.quietForeground },
  // The dock: px-2 pt-1 pb-2, at most 2/5 of the list's height; its title row has no section gap over it; rows 4 apart.
  dock: { maxHeight: "40%", backgroundColor: "#000", paddingHorizontal: space(2), paddingTop: space(1), paddingBottom: space(2) },
  dockHead: { marginTop: 0 },
  dockList: { gap: space(1) },
  // ArchivedActions' count: text-xs, faint, tabular, me-1.
  count: { ...text.xs, color: color.faintForeground, fontVariant: ["tabular-nums"], marginLeft: "auto", marginRight: space(1) },
  faint: { ...text.sm, color: color.faintForeground },
  tabs: { gap: space(4), paddingHorizontal: space(2), paddingBottom: space(2) },
});
