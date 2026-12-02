// The sessions list's Projects "+": adds a project, the desktop's Add project dialog's This Mac (projects/add-project.tsx),
// by walking This Mac's folders as Files does.
// Not here, as the Mac refuses them from a phone: cloning a repository and creating a new project.
import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, Text, View } from "react-native";
import { Button as UIButton, Host } from "@expo/ui/swift-ui";
import { buttonStyle } from "@expo/ui/swift-ui/modifiers";
import { baseName, FILES_WORDS } from "../../../app/shared/files";
import { newProjectId } from "../../../app/shared/rows";
import { signed } from "../act/act";
import { ask } from "../link";
import { refusal } from "../powers/powers";
import { Chevron, Page, Row, Section, SheetBar, st } from "../settings/parts";
import { color } from "../theme";

type Entry = { name: string; folder: boolean; path: string };
type Browsed = { path: string; up: string | null; entries: Entry[]; truncated: boolean };

export function Folders({ onClose }: { onClose: () => void }) {
  const [path, setPath] = useState("~");
  const [read, setRead] = useState<Browsed | { error: string } | null>(null);
  useEffect(() => {
    let live = true;
    setRead(null);
    void ask({ op: "browse", path }).then(
      (reply) => live && setRead(reply.ok ? (reply as Browsed) : { error: refusal(reply) }),
      () => live && setRead({ error: "The connection was lost." }),
    );
    return () => void (live = false);
  }, [path]);
  const add = (entry: Entry) =>
    void signed(["projects", "add", entry.path, "--id", newProjectId()]).then((reply) => (reply.ok ? (onClose(), Alert.alert(`Added ${reply.project?.name ?? entry.name}`)) : Alert.alert(refusal(reply))));
  const here = read && !("error" in read) ? { name: baseName(read.path) || read.path, folder: true, path: read.path } : null;
  const folders = read && !("error" in read) ? read.entries.filter((entry) => entry.folder) : [];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.background }}>
        <SheetBar title="Add project" onBack={read && !("error" in read) && read.up ? () => setPath(read.up!) : undefined} onClose={onClose} />
        <Page title="Add project" line={read === null ? "Reading…" : "error" in read ? read.error : read.path}>
          {here && (
            <Section aside={`To clone a repository or create a new project, use Brigadier on your computer.`}>
              <Row label="Add this folder" line={here.name}>
                <Host matchContents>
                  <UIButton label="Add" onPress={() => add(here)} modifiers={[buttonStyle("glassProminent")]} />
                </Host>
              </Row>
            </Section>
          )}
          {read && !("error" in read) && (
            <Section title="This computer" aside={read.truncated ? `Only the first ${read.entries.length.toLocaleString()} are listed.` : undefined}>
              {folders.length ? folders.map((entry) => (
                <Pressable key={entry.path} accessibilityRole="button" accessibilityLabel={entry.name} onPress={() => setPath(entry.path)} style={({ pressed }) => pressed && st.pressed}>
                  <Row label={entry.name}>
                    <Chevron />
                  </Row>
                </Pressable>
              )) : <Row label={FILES_WORDS.none} />}
            </Section>
          )}
        </Page>
      </View>
    </Modal>
  );
}
