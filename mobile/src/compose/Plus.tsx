// The composer's + [D76]: a round button opening a sheet, as phone chat apps have it. On top what can be attached
// (Photos, Files, This computer); under them the message's options (its permission level, Overnight, the
// worker it goes to); then the `/` menu's kinds and chats, each a page of its own with a way back. What a pick opens
// (a picker, a sheet) opens once this sheet has slid away: iOS shows one at a time.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as MediaLibrary from "expo-media-library/legacy";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { COMPOSER_WORDS, KIND_HEADINGS, NIGHT_WORDS } from "../../../app/shared/session/composer";
import { Chat, Copy, Desktop, Moon, Paperclip, Plus } from "../../../app/ui/src/icons";
import { ImageSquare } from "../../../app/ui/src/icons/tab";
import { WorkerGlyph } from "../../../app/ui/src/icons/worker-glyphs";
import { Switch } from "../kit";
import { LevelList, type LevelState } from "../powers/Level";
import { SheetBar } from "../settings/parts";
import { Card, chevron, icon, ListRow } from "../sheets/group";
import { Native, st as sheet } from "../sheets/Sheet";
import { color, space, touch } from "../theme";
import { CommandSymbol, MentionSymbol } from "./KindIcons";
import { type Command, type Mention, tools } from "./Menus";
import type { Picked } from "./state";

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
 * `onChat`: the `/` menu's and the recent chats (none on a new chat's page). Half height on its main page; a page pushed
 * in it slides in from the right and grows it to full height; its bar floats over it, ‹ and ✕ round buttons [D81].
 */
export function PlusSheet(props: {
  onClose: () => void;
  onPhotos: () => void;
  /** One of the recent photos in the strip on top, as Claude's app has it [D84]. */
  onPhoto: (picked: Picked) => void;
  onFiles: () => void;
  onPaste?: () => void;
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
  const { width, height } = useWindowDimensions();
  const [page, setPage] = useState<Page>("main");
  // The main page's own height, so the sheet rests as tall as its rows, none cut off [D85].
  const [rest, setRest] = useState<number>();
  // What a pick does once the sheet has gone; ✕ shuts it with nothing to do.
  const [shut, setShut] = useState(false);
  const then = useRef<(() => void) | null>(null);
  const after = (run: () => void) => ((then.current = run), setShut(true));
  const slide = useRef(new Animated.Value(0)).current;
  const go = (to: Page) => {
    slide.setValue(to === "main" ? -width / 3 : width);
    setPage(to);
    Animated.timing(slide, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  const kinds = onCommand ? KINDS.map((kind) => ({ kind, of: [...tools(), ...(props.listed ?? [])].filter((command) => command.kind === kind) })).filter((each) => each.of.length > 0) : [];
  const chats = onChat ? (props.chats ?? []).slice(0, CHAT_ROWS) : [];
  const title = page === "main" ? "Add to message" : page === "level" ? "Permission" : page === "chats" ? "Chats" : KIND_HEADINGS[page];
  return (
    <Native open={!shut} fill={color.background} large={page !== "main"} rest={rest} onClose={() => (props.onClose(), then.current?.())}>
      <View style={st.page}>
        <ScrollView contentContainerStyle={st.column} keyboardShouldPersistTaps="handled" onContentSizeChange={(_, tall) => page === "main" && setRest(Math.min(Math.ceil(tall), height * 0.9))}>
          <Animated.View style={[st.stack, { transform: [{ translateX: slide }] }]}>
            {page === "main" ? (
              <>
                <Recent onPick={(picked) => after(() => props.onPhoto(picked))} />
                <Card>
                  <ListRow icon={icon(ImageSquare)} title="Photos" onPress={() => after(props.onPhotos)} />
                  <ListRow icon={icon(Paperclip)} title="Files" onPress={() => after(props.onFiles)} />
                  {props.onPaste ? <ListRow icon={icon(Copy)} title="Paste" onPress={() => after(props.onPaste!)} /> : null}
                  {props.onMac ? <ListRow icon={icon(Desktop)} title="This computer" end={chevron} onPress={() => after(props.onMac!)} /> : null}
                </Card>
                {level?.levels.length || night || to ? (
                  <Card>
                    {level?.levels.length ? <ListRow icon={<level.shown.Icon width={17} height={17} color={level.tone} />} title="Permission" label={`Permission: ${level.shown.label}`} end={<Value words={level.shown.label} tone={level.value === "full" ? level.tone : undefined} />} onPress={() => go("level")} /> : null}
                    {night ? <ListRow icon={icon(Moon, night.on ? color.tileViolet : color.mutedForeground)} title={NIGHT_WORDS.pill} end={<Switch label={NIGHT_WORDS.pill} on={night.on} disabled={night.disabled} onChange={night.toggle} />} /> : null}
                    {to ? <ListRow icon={<WorkerGlyph id={to.id} />} title={`To ${to.name}`} label={`To ${to.name}: send to this session instead`} disabled={to.busy} end={<Text style={st.link}>Send here instead</Text>} onPress={() => (to.clear(), setShut(true))} /> : null}
                  </Card>
                ) : null}
                {level?.error ? <Text style={sheet.error}>{level.error}</Text> : null}
                {kinds.length > 0 || chats.length > 0 ? (
                  <Card>
                    {kinds.map(({ kind, of }) => <ListRow key={kind} icon={<CommandSymbol command={of[0]!} />} title={KIND_HEADINGS[kind]} end={<Value words={String(of.length)} />} onPress={() => go(kind)} />)}
                    {chats.length > 0 ? <ListRow icon={icon(Chat)} title="Chats" end={chevron} onPress={() => go("chats")} /> : null}
                  </Card>
                ) : null}
              </>
            ) : page === "level" && level ? (
              <LevelList level={level} onPick={() => go("main")} />
            ) : page === "chats" ? (
              <Card>{chats.map((chat) => <ListRow key={chat.id} icon={<MentionSymbol item={chat} />} title={chat.label} onPress={() => after(() => onChat?.(chat))} />)}</Card>
            ) : (
              <Card>
                {kinds.find((each) => each.kind === page)?.of.map((command) => (
                  <ListRow key={command.id} icon={<CommandSymbol command={command} />} title={command.label} line={command.description} onPress={() => after(() => onCommand?.(command))} />
                ))}
              </Card>
            )}
          </Animated.View>
        </ScrollView>
        <SheetBar title={title} onBack={page === "main" ? undefined : () => go("main")} onClose={() => setShut(true)} />
      </View>
      {/* Full access asks first, over this sheet. */}
      {level?.confirm}
    </Native>
  );
}

/** The newest photos, a row scrolled sideways; none (or no access to them) and it isn't there. iOS asks once. */
function Recent({ onPick }: { onPick: (picked: Picked) => void }) {
  const [shown, setShown] = useState<MediaLibrary.Asset[]>([]);
  useEffect(() => {
    let live = true;
    void MediaLibrary.requestPermissionsAsync(false)
      .then(({ granted }) => (granted ? MediaLibrary.getAssetsAsync({ first: RECENT, mediaType: "photo", sortBy: [["creationTime", false]] }) : null))
      .then((page) => live && page && setShown(page.assets), () => {});
    return () => void (live = false);
  }, []);
  // The file itself (`ph://` is only for showing it); what the agents can't read (HEIC, a camera's photos) goes as JPEG.
  const pick = (asset: MediaLibrary.Asset) =>
    void MediaLibrary.getAssetInfoAsync(asset)
      .then(async (info) => {
        if (!info.localUri) return;
        const ext = asset.filename.split(".").pop()?.toLowerCase() ?? "";
        if (READABLE.includes(ext)) return onPick({ uri: info.localUri, name: asset.filename, mime: `image/${ext === "jpg" ? "jpeg" : ext}` });
        const saved = await (await ImageManipulator.manipulate(info.localUri).renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
        onPick({ uri: saved.uri, name: `${asset.filename.replace(/\.[^.]*$/, "")}.jpg`, mime: "image/jpeg" });
      })
      .catch(() => {});
  if (shown.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.strip} contentContainerStyle={st.stripIn}>
      {shown.map((asset) => (
        <Pressable key={asset.id} accessibilityRole="button" accessibilityLabel={`Attach ${asset.filename}`} onPress={() => pick(asset)} style={({ pressed }) => pressed && { opacity: 0.7 }}>
          <Image source={{ uri: asset.uri }} style={st.thumb} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** The kinds of picture the agents read as they are. */
const READABLE = ["jpg", "jpeg", "png", "gif", "webp"];
/** This many of the newest photos in the strip. */
const RECENT = 24;

/** Up to this many recent chats, as the menu had. */
const CHAT_ROWS = 5;

/** A row's value before its ›, grey (or its tone). */
const Value = ({ words, tone }: { words: string; tone?: string }) => (
  <View style={st.value}>
    <Text style={[st.valueText, tone !== undefined && { color: tone }]} numberOfLines={1}>{words}</Text>
    {chevron}
  </View>
);

const st = StyleSheet.create({
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.fill, alignItems: "center", justifyContent: "center" },
  page: { flex: 1 },
  // Under the floating bar (settings/parts.tsx SheetBar, 72 tall).
  column: { paddingTop: 80, paddingHorizontal: 16, paddingBottom: space(8) },
  stack: { gap: space(5) },
  value: { flexDirection: "row", alignItems: "center", gap: space(2), maxWidth: 160 },
  valueText: { fontSize: 15, color: color.mutedForeground, flexShrink: 1 },
  link: { fontSize: 15, color: color.link },
  // Edge to edge past the column's 16, its first photo in line with the cards.
  strip: { marginHorizontal: -16 },
  stripIn: { paddingHorizontal: 16, gap: 8 },
  thumb: { width: 104, height: 104, borderRadius: 16, backgroundColor: color.fill },
});
