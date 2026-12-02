// The composer's + [D76]: a round button opening a sheet, as phone chat apps have it. On top what can be attached
// (Photos, Files, This computer) as tiles; under them the message's options (its permission level, Overnight, the
// worker it goes to); then the `/` menu's kinds and chats, each a page of its own with a way back. What a pick opens
// (a picker, a sheet) opens once this sheet has slid away: iOS shows one at a time.
import { type ComponentType, type ReactNode, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { COMPOSER_WORDS, KIND_HEADINGS, NIGHT_WORDS } from "../../../app/shared/session/composer";
import { Chat, Desktop, Moon, Paperclip, Plus, type IconProps } from "../../../app/ui/src/icons";
import { ImageSquare } from "../../../app/ui/src/icons/tab";
import { WorkerGlyph } from "../../../app/ui/src/icons/worker-glyphs";
import { Switch } from "../kit";
import { LevelList, type LevelState } from "../powers/Level";
import { Back } from "../sheets/Files";
import { chevron, group, icon } from "../sheets/group";
import { Line, Sheet, st as sheet } from "../sheets/Sheet";
import { color, radius, space, touch } from "../theme";
import { CommandSymbol, MentionSymbol } from "./KindIcons";
import { type Command, type Mention, tools } from "./Menus";

const KINDS = ["tool", "skill", "mcp", "prompt"] as const;
type Page = "main" | "level" | "chats" | (typeof KINDS)[number];

/** The round + in the composer's row, filled as the mic beside it. */
export function PlusButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={COMPOSER_WORDS.add} onPress={onPress} hitSlop={(touch - 36) / 2} style={({ pressed }) => [st.plus, pressed && { opacity: 0.7 }]}>
      <Plus width={20} height={20} color={color.foreground} />
    </Pressable>
  );
}

/**
 * `level`, `night`, `to`: the options this composer has (none in a worker's own tab); `listed`, `chats` with `onCommand`,
 * `onChat`: the `/` menu's and the recent chats (none on a new chat's page).
 */
export function PlusSheet(props: {
  onClose: () => void;
  onPhotos: () => void;
  onFiles: () => void;
  onMac?: () => void;
  level?: LevelState | null;
  night?: { on: boolean; disabled?: boolean; toggle: () => void } | null;
  to?: { id: string; name: string; busy: boolean; clear: () => void } | null;
  listed?: Command[] | null;
  chats?: readonly Mention[];
  onCommand?: (command: Command) => void;
  onChat?: (chat: Mention) => void;
}) {
  const { level, night, to, onCommand, onChat } = props;
  const [page, setPage] = useState<Page>("main");
  // What a pick does once the sheet has gone.
  const [then, setThen] = useState<(() => void) | null>(null);
  const after = (run: () => void) => setThen(() => run);
  const kinds = onCommand ? KINDS.map((kind) => ({ kind, of: [...tools(), ...(props.listed ?? [])].filter((command) => command.kind === kind) })).filter((each) => each.of.length > 0) : [];
  const chats = onChat ? (props.chats ?? []).slice(0, CHAT_ROWS) : [];
  const title = page === "main" ? "Add to message" : page === "level" ? "Permission" : page === "chats" ? "Chats" : KIND_HEADINGS[page];
  const back = <Back title="Back" onPress={() => setPage("main")} />;
  return (
    <Sheet title={title} shut={then !== null} onClose={() => (props.onClose(), then?.())}>
      {page === "main" ? (
        <>
          <View style={st.tiles}>
            <Tile Icon={ImageSquare} label="Photos" onPress={() => after(props.onPhotos)} />
            <Tile Icon={Paperclip} label="Files" onPress={() => after(props.onFiles)} />
            {props.onMac ? <Tile Icon={Desktop} label="This computer" onPress={() => after(props.onMac!)} /> : null}
          </View>
          {level?.levels.length || night || to ? (
            <View style={group.card}>
              {level?.levels.length ? (
                <Line icon={<level.shown.Icon width={17} height={17} color={level.tone} />} end={<Value words={level.shown.label} tone={level.value === "full" ? level.tone : undefined} />} onPress={() => setPage("level")} label={`Permission: ${level.shown.label}`}>
                  <Text style={sheet.lineText}>Permission</Text>
                </Line>
              ) : null}
              {night ? (
                <Line icon={icon(Moon, night.on ? color.tileViolet : color.mutedForeground)} end={<Switch label={NIGHT_WORDS.pill} on={night.on} disabled={night.disabled} onChange={night.toggle} />}>
                  <Text style={sheet.lineText}>{NIGHT_WORDS.pill}</Text>
                </Line>
              ) : null}
              {to ? (
                <Line icon={<WorkerGlyph id={to.id} />} end={<Text style={[st.link, to.busy && { opacity: 0.5 }]}>Send here instead</Text>} onPress={to.busy ? undefined : () => (to.clear(), props.onClose())} label={`To ${to.name}: send to this session instead`}>
                  <Text style={sheet.lineText} numberOfLines={1}>To {to.name}</Text>
                </Line>
              ) : null}
            </View>
          ) : null}
          {level?.error ? <Text style={sheet.error}>{level.error}</Text> : null}
          {kinds.length > 0 || chats.length > 0 ? (
            <View style={group.card}>
              {kinds.map(({ kind, of }) => (
                <Line key={kind} icon={<CommandSymbol command={of[0]!} />} end={<Value words={String(of.length)} />} onPress={() => setPage(kind)} label={KIND_HEADINGS[kind]}>
                  <Text style={sheet.lineText}>{KIND_HEADINGS[kind]}</Text>
                </Line>
              ))}
              {chats.length > 0 ? (
                <Line icon={icon(Chat)} end={chevron} onPress={() => setPage("chats")} label="Chats">
                  <Text style={sheet.lineText}>Chats</Text>
                </Line>
              ) : null}
            </View>
          ) : null}
        </>
      ) : page === "level" && level ? (
        <>
          {back}
          <LevelList level={level} onPick={() => setPage("main")} />
        </>
      ) : page === "chats" ? (
        <>
          {back}
          <View style={group.card}>
            {chats.map((chat) => (
              <Line key={chat.id} icon={<MentionSymbol item={chat} />} onPress={() => after(() => onChat?.(chat))} label={chat.label}>
                <Text style={sheet.lineText} numberOfLines={1}>{chat.label}</Text>
              </Line>
            ))}
          </View>
        </>
      ) : (
        <>
          {back}
          <View style={group.card}>
            {kinds.find((each) => each.kind === page)?.of.map((command) => (
              <Line key={command.id} icon={<CommandSymbol command={command} />} onPress={() => after(() => onCommand?.(command))} label={command.label}>
                <Text style={sheet.lineText} numberOfLines={1}>{command.label}</Text>
                {command.description ? <Text style={group.detail} numberOfLines={2}>{command.description}</Text> : null}
              </Line>
            ))}
          </View>
        </>
      )}
      {/* Full access asks first, over this sheet. */}
      {level?.confirm}
    </Sheet>
  );
}

/** Up to this many recent chats, as the menu had. */
const CHAT_ROWS = 5;

/** An attach tile: the kit's card, its icon over its name. */
function Tile({ Icon, label, onPress }: { Icon: ComponentType<IconProps>; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [st.tile, pressed && { backgroundColor: color.fill }]}>
      <Icon width={22} height={22} color={color.foreground} />
      <Text style={st.tileText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** A row's value before its ›, grey (or its tone). */
const Value = ({ words, tone }: { words: string; tone?: string }): ReactNode => (
  <View style={st.value}>
    <Text style={[st.valueText, tone !== undefined && { color: tone }]} numberOfLines={1}>{words}</Text>
    {chevron}
  </View>
);

const st = StyleSheet.create({
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.fill, alignItems: "center", justifyContent: "center" },
  tiles: { flexDirection: "row", gap: space(2) },
  tile: { flex: 1, height: 84, alignItems: "center", justifyContent: "center", gap: space(2), borderRadius: radius.settings, borderWidth: 1, borderColor: color.divider, backgroundColor: color.card },
  tileText: { fontSize: 13, color: color.foreground },
  value: { flexDirection: "row", alignItems: "center", gap: space(2), maxWidth: "50%" },
  valueText: { fontSize: 15, color: color.mutedForeground, flexShrink: 1 },
  link: { fontSize: 15, color: color.link },
});
