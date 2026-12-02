// The composer's `/`, `@` and + menus, as the desktop's composer/menus.tsx, kind-icons.tsx and tools.tsx: `/` and `@`
// a glass list as wide as the card just over it, in the rail's place, headed by kind, each row an icon, the name with
// the letters typed in bold, and its line in grey after it; + iOS's own menu on the button.
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button, Host, Image, Menu, Section } from "@expo/ui/swift-ui";
import { accessibilityLabel, contentShape, frame, shapes } from "@expo/ui/swift-ui/modifiers";
import { request } from "../link";
import { color, fontWeight, mono, opacity, space, touch } from "../theme";
import { Glass } from "../Glass";
import { COMMAND_TONES, CommandSymbol, commandSymbol, KIND_SYMBOLS, MentionSymbol } from "./KindIcons";
import { forMac } from "./state";
import { COMPOSER_WORDS, KIND_HEADINGS, MENU_NOTES, NEW_SESSION_WORDS, OVERNIGHT_WORDS, TOOL_LINES } from "../../../app/shared/session/composer";
import { store } from "../../../app/shared/store";
import { commandMatches, type CommandKind, fuzzyMatch, listedCommand, type Mention, type MentionGroup } from "../../../app/shared/menus";
import { isMac } from "../pair/pair";
import { DeskLabel } from "../desk";
export { fuzzyMatch };
export type { Mention };

/** A `/` list row: the agent's command, or Brigadier's own; `run`, one the composer runs itself (/overnight). */
export type Command = { id: string; kind: CommandKind; label: string; description?: string; instant: boolean; /** Its own icon from Rust: an SVG mark or an image. */ icon?: string | null };

/** Brigadier's own tools, as the desktop's tools.tsx. */
const TOOLS: Command[] = TOOL_LINES.map(([id, line]): Command => ({ id, kind: "tool", label: `/${id}`, description: line, instant: false }));
/** Those the computer signed in to has: computer use is macOS's alone, as on the desktop [D146]. */
export const tools = () => TOOLS.filter((tool) => tool.id !== "computer" || isMac());

/** The desktop's session/side.tsx NEW_SESSION and sessions/overnight.ts OVERNIGHT. */
export const NEW_SESSION: Command = { id: "new-session", kind: "command", ...NEW_SESSION_WORDS, instant: false };
export const OVERNIGHT: Command = { id: "overnight", kind: "command", ...OVERNIGHT_WORDS, instant: true };

/** A chip's colour in the text: a command's kind's; a note's orange; any other mention blue. */
export const chipTone = (chip: { kind: string; type: string }) => (chip.kind === "command" ? COMMAND_TONES[chip.type as Command["kind"]] : chip.type === "note" ? color.warning : color.link);

/** A row's name, the letters the query matched in bold. */
export function MatchedText({ words, query }: { words: string; query: string }) {
  const match = query ? fuzzyMatch(words, query) : null;
  if (!match) return <>{words}</>;
  const hit = new Set(match.at);
  const runs: { from: number; words: string; hit: boolean }[] = [];
  Array.from(words).forEach((letter, index) => {
    const last = runs[runs.length - 1];
    if (last && last.hit === hit.has(index)) last.words += letter;
    else runs.push({ from: index, words: letter, hit: hit.has(index) });
  });
  return <>{runs.map((each) => <Text key={each.from} style={each.hit && { fontWeight: fontWeight.semibold }}>{each.words}</Text>)}</>;
}

/** The panel: glass over the card, as wide as it; it scrolls past about seven rows' worth. */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <Glass style={st.panel}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={st.gutter} keyboardShouldPersistTaps="always">
        {children}
      </ScrollView>
    </Glass>
  );
}
export const MenuHeading = ({ children }: { children: string }) => <Text style={st.heading}>{children}</Text>;
export const MenuNote = ({ children }: { children: string }) => (
  <View style={st.note}>
    <Text style={st.noteText}>{children}</Text>
  </View>
);

/**
 * One row, as the desktop's itemClasses with its MenuRow: icon, name, its line in grey after it, a hint at its end
 * (`mono`: a worker's); as tall as a finger needs.
 */
export function MenuRow({ icon, title, detail, hint, mono: code = false, disabled, onPress }: { icon?: ReactNode; title: ReactNode; detail?: string; hint?: string; mono?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [st.row, pressed && { backgroundColor: color.fill }, disabled && { opacity: opacity.disabled }]}>
      {icon !== undefined ? <View style={st.icon}>{icon}</View> : null}
      <Text style={[st.title, detail ? { flexShrink: 1 } : { flex: 1 }]} numberOfLines={1}>{title}</Text>
      {detail ? <Text style={[st.detail, { flex: 1 }]} numberOfLines={1}>{detail}</Text> : null}
      {hint ? <Text style={[st.hint, code && { fontFamily: mono }]} numberOfLines={1}>{hint}</Text> : null}
    </Pressable>
  );
}

/** Each session's `/` list as its composer last read it, for the chips its answers draw, as the desktop's listedOf [D251]. */
export const listedOf = store<ReadonlyMap<string, Command[]>>(new Map());

/**
 * The agent's commands from Rust and this session's chats, for the `/` and + menus, asked as the thread opens, again as
 * a turn starts or ends (`fresh`) and as a menu opens (`opened`); null while not read yet.
 */
export function useCommands(id: string, fresh: unknown, opened: number) {
  const { run } = forMac();
  const listed = useSyncExternalStore(listedOf.subscribe, () => listedOf.get().get(id) ?? null);
  const [chats, setChats] = useState<Mention[]>([]);
  useEffect(() => {
    let live = true;
    void run(["commands", id]).then((reply) => {
      if (!live) return;
      const list: { name: string; description?: string; kind: Command["kind"]; instant: boolean; icon?: string | null }[] = reply.ok ? (reply.commands ?? []) : [];
      listedOf.set(new Map(listedOf.get()).set(id, list.map((each) => ({ ...listedCommand(each), icon: each.icon }))));
    });
    try {
      request({ op: "mention", owner: id, q: "" }, (reply) => {
        if (live && reply.ok) setChats(reply.groups.flatMap((group: MentionGroup) => group.items.filter((item) => item.type === "chat")));
      });
    } catch {
      // Not connected: no chats in the + menu.
    }
    return () => void (live = false);
  }, [id, fresh, opened]);
  return { listed, chats };
}

/** The `/` menu: Brigadier's tools first, then the agent's commands and `extra`, under their kinds' headings. */
export function Commands({ listed, extra, query, onPick }: { listed: Command[] | null; extra: Command[]; query: string; onPick: (command: Command) => void }) {
  const shown = listed ? commandMatches([...tools(), ...listed, ...extra], query) : [];
  return (
    <Panel>
      {shown.map((each, at) => (
        <View key={each.id}>
          {at === 0 || shown[at - 1].kind !== each.kind ? <MenuHeading>{KIND_HEADINGS[each.kind]}</MenuHeading> : null}
          <MenuRow icon={<CommandSymbol command={each} />} title={<MatchedText words={each.label} query={query} />} detail={each.description} onPress={() => onPick(each)} />
        </View>
      ))}
      {shown.length === 0 ? <MenuNote>{listed ? MENU_NOTES.noCommands : MENU_NOTES.loading}</MenuNote> : null}
    </Panel>
  );
}

/** The `@` menu: the Mac's groups for the query, only the last asked shown [D127]; `onDirect`, a Message directly row. */
export function Mentions({ id, query, onPick, onDirect }: { id: string; query: string; onPick: (item: Mention) => void; onDirect?: (worker: Mention) => void }) {
  const [found, setFound] = useState<{ query: string; groups: MentionGroup[] } | null>(null);
  const asked = useRef(query);
  useEffect(() => {
    asked.current = query;
    try {
      request({ op: "mention", owner: id, q: query }, (reply) => {
        if (reply.ok && reply.query === asked.current) setFound({ query: reply.query, groups: reply.groups });
      });
    } catch {
      // Not connected: the menu stays as it was.
    }
  }, [query]);
  const answered = found?.query === query;
  // Files and folders are the session's checkout's, as git lists them (the Mac keeps out any other); Message directly only where it goes.
  const groups = (found?.groups ?? []).map((group) => ({ ...group, items: group.items.filter((item) => item.type !== "direct" || onDirect) }));
  const empty = groups.every((group) => group.items.length === 0 && !group.note);
  return (
    <Panel>
      {groups.map((group, at) =>
        group.items.length === 0 && !group.note ? null : (
          <View key={group.title ?? `results-${at}`}>
            {group.title ? <MenuHeading>{group.title}</MenuHeading> : null}
            {group.items.map((item) => (
              <MenuRow
                key={`${group.title}:${item.id}`}
                icon={<MentionSymbol item={item} />}
                title={<MatchedText words={item.name ?? item.label} query={query} />}
                detail={item.detail}
                hint={item.type === "chat" ? "Chat" : item.hint}
                mono={item.type === "worker"}
                onPress={() => (item.type === "direct" ? onDirect?.(item) : onPick(item))}
              />
            ))}
            {group.note ? <MenuNote>{group.note}</MenuNote> : null}
          </View>
        ),
      )}
      {empty ? <MenuNote>{answered ? MENU_NOTES.noResults : MENU_NOTES.searching}</MenuNote> : null}
    </Panel>
  );
}

/** The chats the + lists, as the old app's menu kept them to a few. */
const CHAT_ROWS = 5;

/**
 * The + button and its menu, iOS's own: this phone's Photo Library and Files and This Mac's folders, then the `/` menu's
 * tools, skills, MCP servers and prompts, and up to five chats, each a menu of its own, picked in at the end of the text.
 * `onOpen`, a touch on it: the commands are asked again, as the menu says nothing as it opens.
 */
export function PlusMenu({ listed, chats, onOpen, onPhotos, onFiles, onMac, onCommand, onChat }: { listed: Command[] | null; chats: readonly Mention[]; onOpen: () => void; onPhotos: () => void; onFiles: () => void; /** This Mac's folders (Files, power (e)). */ onMac?: () => void; /** None: files only, as a new chat's. */ onCommand?: (command: Command) => void; onChat: (chat: Mention) => void }) {
  const kinds = !onCommand ? [] : (["tool", "skill", "mcp", "prompt"] as const).map((kind) => ({ kind, of: [...tools(), ...(listed ?? [])].filter((command) => command.kind === kind) })).filter((each) => each.of.length > 0);
  return (
    <View onTouchStart={onOpen} style={st.plus}>
      <View style={st.disc} pointerEvents="none" />
      <Host matchContents>
        <Menu label={<Image assetName="Desk/Plus" size={20} color={color.foreground} modifiers={[frame({ width: touch, height: touch }), contentShape(shapes.circle())]} />} modifiers={[accessibilityLabel(COMPOSER_WORDS.add)]}>
          <Section>
            <Button onPress={onPhotos}><DeskLabel title="Photo Library" icon="ImageSquare" /></Button>
            <Button onPress={onFiles}><DeskLabel title="Files" icon="Paperclip" /></Button>
            {onMac ? <Button onPress={onMac}><DeskLabel title="This computer" icon="Desktop" /></Button> : null}
          </Section>
          <Section>
            {kinds.map(({ kind, of }) => (
              <Menu key={kind} label={<DeskLabel title={KIND_HEADINGS[kind]} icon={KIND_SYMBOLS[kind]} />}>
                {of.map((command) => <Button key={command.id} onPress={() => onCommand?.(command)}><DeskLabel title={command.label} icon={commandSymbol(command)} /></Button>)}
              </Menu>
            ))}
            {chats.length > 0 ? (
              <Menu label={<DeskLabel title="Chats" icon="Chat" />}>
                {chats.slice(0, CHAT_ROWS).map((chat) => <Button key={chat.id} onPress={() => onChat(chat)}><DeskLabel title={chat.label} icon="Chat" /></Button>)}
              </Menu>
            ) : null}
          </Section>
        </Menu>
      </Host>
    </View>
  );
}

// iOS's own list in a menu: 17 pt rows a finger tall, a 13 pt grey heading over each group, no borders, on glass.
const st = StyleSheet.create({
  // 4 over the card: the column's gap, less 4.
  panel: { maxHeight: touch * 7.5, marginBottom: -space(1), borderRadius: 22, overflow: "hidden" },
  gutter: { paddingVertical: space(1.5) },
  heading: { fontSize: 13, lineHeight: 18, color: color.mutedForeground, paddingHorizontal: 16, paddingTop: space(2), paddingBottom: space(1) },
  note: { minHeight: touch, justifyContent: "center", paddingHorizontal: 16 },
  noteText: { fontSize: 15, color: color.mutedForeground },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: touch, paddingHorizontal: 16 },
  icon: { width: 24, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 17, color: color.foreground },
  detail: { fontSize: 15, color: color.mutedForeground },
  hint: { fontSize: 13, color: color.mutedForeground, flexShrink: 0, marginStart: "auto" },
  // A finger's reach, taking 34 across in the footer.
  plus: { width: touch, height: touch, margin: -(touch - 36) / 2, alignItems: "center", justifyContent: "center" },
  // The round grey button under the +, as the Claude app's [D45].
  disc: { position: "absolute", width: 36, height: 36, borderRadius: 18, backgroundColor: color.fill },
});
