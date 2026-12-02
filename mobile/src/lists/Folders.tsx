// This computer browser, shared by Add project, Clone, project paths and skill folders.
import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, Text, View } from "react-native";
import { Button as UIButton, Host } from "@expo/ui/swift-ui";
import { buttonStyle } from "@expo/ui/swift-ui/modifiers";
import { baseName, FILES_WORDS } from "../../../app/shared/files";
import { newProjectId } from "../../../app/shared/rows";
import { signed } from "../act/act";
import { ask } from "../link";
import { refusal } from "../powers/powers";
import { Chevron, Page, Row, Section, SheetBar, TextSetting, st } from "../settings/parts";
import { color } from "../theme";

type Entry = { name: string; folder: boolean; path: string };
type Browsed = { path: string; up: string | null; entries: Entry[]; truncated: boolean };

export function Folders({ onClose, onPick, files = false, title = "Add project", initial = "~" }: { onClose: () => void; onPick?: (path: string) => void; files?: boolean; title?: string; initial?: string }) {
  const [path, setPath] = useState(initial);
  const [cloning, setCloning] = useState(false);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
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
  const folders = read && !("error" in read) ? read.entries.filter((entry) => entry.folder || files) : [];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.background }}>
        <SheetBar title={title} onBack={read && !("error" in read) && read.up ? () => setPath(read.up!) : undefined} onClose={onClose} />
        <Page title={title} line={read === null ? "Reading…" : "error" in read ? read.error : read.path}>
          {here && (
            <Section>
              <Row label={onPick ? "Use this folder" : "Add this folder"} line={here.name}>
                <Host matchContents>
                  <UIButton label={onPick ? "Choose" : "Add"} onPress={() => onPick ? onPick(here.path) : add(here)} modifiers={[buttonStyle("glassProminent")]} />
                </Host>
              </Row>
            </Section>
          )}
          {here && !onPick ? <Section title="Clone a repository" aside="Clone into a new folder inside the folder shown above.">
            <TextSetting draft label="Repository URL or owner/name" value={source} onSave={setSource} />
            <TextSetting draft label="New folder name" value={destination} onSave={setDestination} />
            <Row label="Clone here"><Host matchContents><UIButton label={cloning ? "Cloning…" : "Clone"} onPress={() => {
              if (cloning) return;
              if (!source.trim() || !destination.trim() || /[\\/]/.test(destination) || [".", ".."].includes(destination.trim())) return Alert.alert("Enter a repository and a new folder name.");
              setCloning(true);
              void signed(["projects", "clone", source.trim(), "--to", `${here.path.replace(/\/$/, "")}/${destination.trim()}`, "--id", newProjectId()]).then((r) => { setCloning(false); if (r.ok) onClose(); else Alert.alert("Couldn't clone", refusal(r)); });
            }} modifiers={[buttonStyle("glassProminent")]} /></Host></Row>
          </Section> : null}
          {read && !("error" in read) && (
            <Section title="This computer" aside={read.truncated ? `Only the first ${read.entries.length.toLocaleString()} are listed.` : undefined}>
              {folders.length ? folders.map((entry) => (
                <Pressable key={entry.path} accessibilityRole="button" accessibilityLabel={entry.name} onPress={() => entry.folder ? setPath(entry.path) : onPick?.(entry.path)} style={({ pressed }) => pressed && st.pressed}>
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
