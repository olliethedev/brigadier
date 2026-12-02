// The Mac's Settings on the phone, from the sessions list's foot as the desktop's sidebar has it: the desktop's pages
// (settings/pages.ts) that mean something away from the Mac, each a native page over the last, Back to it, Done to
// leave; and each project's settings. The sheet's bar is iOS 26's: round glass Back and Close, the page's title between. With Settings and accounts off for this iPhone (Settings › Connections, on the
// Mac only) none is read. Not here: Connections itself (pairing and the powers stay the Mac's), Keyboard shortcuts (no
// keyboard), Import Browser Data (other browsers on the Mac), and Archived (the sessions list's own dock).
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { Branch, Cursor, Desktop, Folder, Globe, Plugin, RobotHead, SettingsCog, Shuffle, Storage as StorageIcon } from "../../../app/ui/src/icons";
import { SettingsSlider } from "../../../app/ui/src/icons/sidebar";
import { Lock } from "../../../app/ui/src/icons/browser";
import { ActionSheetIOS, Pressable, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { refusal } from "../powers/powers";
import { color } from "../theme";
import { Browser, ComputerUse, Configuration, General, Git } from "./General";
import { Project, Projects } from "./Projects";
import { Storage } from "./Storage";
import { Plugins } from "./Plugins";
import { Routing, RoutingJob } from "./Routing";
import { Chevron, Page, PageTitle, Pushed, Row, Section, st, Toggle } from "./parts";
import { faceId, requireFaceId } from "../Lock";
import { Agent, forget, Providers, reload } from "./Providers";
import { keptOf, keepSettings, settings } from "./state";
import { lists } from "../mac/mac";
import { KEEP_AWAKE } from "../../../app/shared/settings";
import { LEVEL_WORDS } from "../../../app/shared/session/composer";
import { isMac } from "../pair/pair";
import { focus, macNow } from "../link";
import { showing } from "../lists/Sessions";

export type At = { page: "home" | "general" | "configuration" | "providers" | "plugins" | "routing" | "git" | "computerUse" | "browser" | "storage" | "projects" } | { page: "agent"; name: string } | { page: "project"; id: string } | { page: "job"; name: string };
export type Go = (at: At) => void;

/** iOS Settings' order [D52]: the most used first, each page with the desktop's icon on its colour; the rarely used lower. */
const GROUPS = [
  [
    { page: "general", label: "General", Icon: SettingsCog },
    { page: "providers", label: "Providers", Icon: RobotHead },
    { page: "projects", label: "Projects", Icon: Folder },
  ],
  [
    { page: "routing", label: "Routing", Icon: Shuffle },
    { page: "plugins", label: "Plugins", Icon: Plugin },
    { page: "configuration", label: "Configuration", Icon: SettingsSlider },
    { page: "git", label: "Git", Icon: Branch },
  ],
  [
    { page: "computerUse", label: "Computer use", Icon: Cursor },
    { page: "browser", label: "Browser", Icon: Globe },
    { page: "storage", label: "Storage", Icon: StorageIcon },
  ],
] as const;
/** The pages the computer signed in to has: computer use is macOS's alone, as on the desktop [D146]. */
const shown = (group: (typeof GROUPS)[number]) => group.filter((each) => each.page !== "computerUse" || isMac());
/** The desktop's icon as its Settings nav has it, plain and quiet, no iOS tile under it [D92]. */
const tile = (Icon: (props: { width: number; height: number; color: string }) => ReactNode) => (
  <View style={st.tile}>
    <Icon width={20} height={20} color={color.quietForeground} />
  </View>
);

const EDGELESS = { top: "hidden", bottom: "hidden" } as const;

/** One page of Settings, pushed on the list's stack with iOS's own back, its title in the bar [phone-polish D44]. */
export function Settings({ computers, at = { page: "home" }, inner, go }: { computers: Record<string, string>; at?: At; inner?: boolean; go: Go }) {
  const [ready, setReady] = useState(Boolean(inner));
  // Before the first paint, so the page slides in with its rows, not empty and then filled [D91].
  useLayoutEffect(() => {
    if (inner) return;
    const computer = showing.get();
    if (computer !== "all") focus(computer);
    forget();
    // Providers' agents asked now, so its page opens on them [D87].
    reload(forMac().run, undefined, true);
    setReady(true);
  }, [inner]);
  const navigation = useNavigation();
  // iOS's band under the bar goes once the page's rows are on screen: react-native-screens hides a screen's edge effects
  // only on the scroll view it finds when they change, and in the commit that mounts the rows it doesn't find it yet [D87 D91].
  const setTitle = useCallback((title: string) => void (navigation.setOptions({ title }), requestAnimationFrame(() => navigation.setOptions({ scrollEdgeEffects: EDGELESS } as object))), [navigation]);
  // Mount pages after initialization so they read only the selected computer's settings [D61].
  if (!ready) return null;
  return (
      <View style={{ flex: 1 }}>
        <Pushed.Provider value>
        <PageTitle.Provider value={setTitle}>
        {at.page === "home" ? <Home computers={computers} go={go} /> : null}
        {at.page === "general" ? <General /> : null}
        {at.page === "configuration" ? <Configuration /> : null}
        {at.page === "providers" ? <Providers go={go} /> : null}
        {at.page === "agent" ? <Agent name={at.name} /> : null}
        {at.page === "plugins" ? <Plugins /> : null}
        {at.page === "routing" ? <Routing go={go} /> : null}
        {at.page === "job" ? <RoutingJob name={at.name} /> : null}
        {at.page === "git" ? <Git /> : null}
        {at.page === "computerUse" ? <ComputerUse /> : null}
        {at.page === "browser" ? <Browser /> : null}
        {at.page === "storage" ? <Storage /> : null}
        {at.page === "projects" ? <Projects go={go} /> : null}
        {at.page === "project" ? <Project id={at.id} /> : null}
        </PageTitle.Provider>
        </Pushed.Provider>
      </View>
  );
}

/** A row that, given options, opens iOS's action sheet of them on a tap (as the new-chat page's pickers); else just the row. */
function Choose({ label, value, options, onChange, children }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; children: ReactNode }) {
  if (!options.length) return children;
  const open = () =>
    ActionSheetIOS.showActionSheetWithOptions({ title: label, options: [...options.map((each) => (each.value === value ? `✓ ${each.label}` : each.label)), "Cancel"], cancelButtonIndex: options.length }, (index) => {
      const picked = options[index];
      if (picked && picked.value !== value) onChange(picked.value);
    });
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={open} style={({ pressed }) => pressed && st.pressed}>{children}</Pressable>;
}

/** The pages, once the Mac has said Settings and accounts is on for this iPhone; else its words alone. */
function Home({ computers, go }: { computers: Record<string, string>; go: Go }) {
  const [pk, setPk] = useState(macNow);
  const { run } = forMac(pk);
  const [off, setOff] = useState<string | null | undefined>(() => keptOf(pk) ? null : undefined);
  const read = () => {
    const keep = keepSettings(pk);
    void run(["settings"]).then((reply) => keep(reply) && setOff(reply.ok ? null : refusal(reply)));
  };
  useEffect(read, [pk]);
  // Another computer's settings: it comes in front, and nothing of the last one's stays shown [D61].
  const pick = (next: string) => (focus(next), forget(), setOff(keptOf(next) ? null : undefined), setPk(next));
  const several = Object.keys(computers).length > 1;
  const now = useSyncExternalStore(settings.subscribe, settings.get);
  const { projects } = useSyncExternalStore(lists.subscribe, lists.get);
  const valueOf = (page: string) =>
    page === "general" ? KEEP_AWAKE.find((each) => each.value === now?.awake)?.label && `Awake: ${KEEP_AWAKE.find((each) => each.value === now?.awake)!.label}`
    : page === "configuration" ? LEVEL_WORDS.find((each) => each.level === now?.default_level)?.label
    : page === "projects" ? (projects.length ? String(projects.length) : undefined)
    : undefined;
  const locks = useSyncExternalStore(faceId.subscribe, faceId.get);
  return (
    <Page title="Settings" line={off === undefined ? `Reading your computer's settings…` : undefined}>
      {/* Whose settings these are, as iOS's account card at the top. */}
      <Section>
        {/* With several, a tap picks whose settings these are, as iOS's account switchers do [D61]. */}
        <Choose label="Computer" value={pk} options={several ? Object.entries(computers).map(([value, label]) => ({ value, label })) : []} onChange={pick}>
          <Row label={computers[pk] ?? ""} line={several ? "Tap to change computer" : "The computer these settings are on"} icon={<View style={[st.tile, st.bigTile, { backgroundColor: color.fill }]}><Desktop width={26} height={26} color={color.foreground} /></View>}>
            {several ? <Chevron /> : null}
          </Row>
        </Choose>
      </Section>
      {off ? (
        <Section>
          <Row label={off} line={`Settings and accounts is turned on or off for each iPhone in Settings › Connections on your computer.`}>
            <DialogButton title="Try again" variant="soft" size="sm" onPress={read} />
          </Row>
        </Section>
      ) : off === null ? (
        GROUPS.map((group, at) => (
          <Section key={at}>
            {shown(group).map((each) => (
              <Pressable key={each.page} accessibilityRole="button" onPress={() => go({ page: each.page })} style={({ pressed }) => pressed && st.pressed}>
                {/* General's keep-awake is too long beside its name: its subtitle, as iOS Settings' account row [D52 D115]. */}
                <Row label={each.label} line={each.page === "general" ? valueOf(each.page) || undefined : undefined} icon={tile(each.Icon)}>
                  {/* iOS Settings' value before the chevron, where the page has one at a glance [D52]. */}
                  {each.page !== "general" && valueOf(each.page) ? <Text style={home.value} numberOfLines={1}>{valueOf(each.page)}</Text> : null}
                  <Chevron />
                </Row>
              </Pressable>
            ))}
          </Section>
        ))
      ) : null}
      {/* This phone's own, there even when the computer's Settings are off. */}
      <Section title="This iPhone">
        <Row label="Require Face ID" line="Asks when Brigadier opens and when you come back to it." icon={tile(Lock)}>
          <Toggle label="Require Face ID" on={locks} onChange={requireFaceId} />
        </Row>
      </Section>
    </Page>
  );
}


const home = StyleSheet.create({ value: { flexShrink: 1, fontSize: 15, color: color.quietForeground } });
