// The Mac's Settings on the phone, from the sessions list's foot as the desktop's sidebar has it: the desktop's pages
// (settings/pages.ts) that mean something away from the Mac, each a native page over the last, Back to it, Done to
// leave; and each project's settings. With Settings and accounts off for this iPhone (Settings › Connections, on the
// Mac only) none is read. Not here: Connections itself (pairing and the powers stay the Mac's), Keyboard shortcuts (no
// keyboard), Import Browser Data (other browsers on the Mac), and Archived (the sessions list's own dock).
import { useEffect, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { SafeAreaView } from "react-native-safe-area-context";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { refusal } from "../powers/powers";
import { color } from "../theme";
import { Browser, ComputerUse, Configuration, General, Git } from "./General";
import { Project, Projects } from "./Projects";
import { Storage } from "./Storage";
import { Plugins } from "./Plugins";
import { Routing } from "./Routing";
import { Chevron, Page, Row, Section, st } from "./parts";
import { Agent, forget, Providers } from "./Providers";
import { kept } from "./state";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

type At = { page: "home" | "general" | "configuration" | "providers" | "plugins" | "routing" | "git" | "computerUse" | "browser" | "storage" | "projects" } | { page: "agent"; name: string } | { page: "project"; id: string };
export type Go = (at: At) => void;

const PAGES = [
  { page: "general", label: "General" },
  { page: "configuration", label: "Configuration" },
  { page: "providers", label: "Providers" },
  { page: "plugins", label: "Plugins" },
  { page: "routing", label: "Routing" },
  { page: "git", label: "Git" },
  { page: "computerUse", label: "Computer use" },
  { page: "browser", label: "Browser" },
  { page: "storage", label: "Storage" },
  { page: "projects", label: "Projects" },
] as const;
/** The pages the computer signed in to has: computer use is macOS's alone, as on the desktop [D146]. */
const shown = () => PAGES.filter((each) => each.page !== "computerUse" || isMac());

export function Settings({ onClose }: { onClose: () => void }) {
  // Before any page reads: the first render of each is of this Mac's answers only.
  useState(forget);
  const [stack, setStack] = useState<At[]>([{ page: "home" }]);
  const at = stack[stack.length - 1]!;
  const go: Go = (next) => setStack([...stack, next]);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: "#000" }}>
        <View style={bar.row}>
          {stack.length > 1 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => setStack(stack.slice(0, -1))} style={bar.back}>
              <SymbolView name="chevron.left" size={20} weight="semibold" tintColor={color.link} />
              <Text style={bar.button}>Back</Text>
            </Pressable>
          ) : <View />}
          <Pressable accessibilityRole="button" accessibilityLabel="Done" hitSlop={12} onPress={onClose}>
            <Text style={[bar.button, { fontWeight: "600" }]}>Done</Text>
          </Pressable>
        </View>
        {at.page === "home" ? <Home go={go} /> : null}
        {at.page === "general" ? <General /> : null}
        {at.page === "configuration" ? <Configuration /> : null}
        {at.page === "providers" ? <Providers go={go} /> : null}
        {at.page === "agent" ? <Agent name={at.name} /> : null}
        {at.page === "plugins" ? <Plugins /> : null}
        {at.page === "routing" ? <Routing /> : null}
        {at.page === "git" ? <Git /> : null}
        {at.page === "computerUse" ? <ComputerUse /> : null}
        {at.page === "browser" ? <Browser /> : null}
        {at.page === "storage" ? <Storage /> : null}
        {at.page === "projects" ? <Projects go={go} /> : null}
        {at.page === "project" ? <Project id={at.id} /> : null}
      </SafeAreaView>
    </Modal>
  );
}

/** The pages, once the Mac has said Settings and accounts is on for this iPhone; else its words alone. */
function Home({ go }: { go: Go }) {
  const { run } = forMac();
  const [off, setOff] = useState<string | null | undefined>(undefined);
  const read = () => void run(["settings"]).then((reply) => (kept(reply), setOff(reply.ok ? null : refusal(reply))));
  useEffect(read, []);
  return (
    <Page title="Settings" line={off === undefined ? `Reading your ${macWord(isMac())}'s settings…` : undefined}>
      {off ? (
        <Section>
          <Row label={off} line={`Settings and accounts is turned on or off for each iPhone in Settings › Connections on your ${macWord(isMac())}.`}>
            <DialogButton title="Try again" variant="soft" size="sm" onPress={read} />
          </Row>
        </Section>
      ) : off === null ? (
        <Section>
          {shown().map((each) => (
            <Pressable key={each.page} accessibilityRole="button" onPress={() => go({ page: each.page })} style={({ pressed }) => pressed && st.pressed}>
              <Row label={each.label}>
                <Chevron />
              </Row>
            </Pressable>
          ))}
        </Section>
      ) : null}
    </Page>
  );
}

// iOS's bar over a sheet: Back with its chevron at the start, Done at the end, both in the link's blue.
const bar = {
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 44, paddingHorizontal: 16 },
  back: { flexDirection: "row", alignItems: "center", gap: 4, marginLeft: -4 },
  button: { fontSize: 17, color: color.link },
} as const;
