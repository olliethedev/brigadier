// Ask in chat adds the PR as a pasted-text attachment; the user sends it from the normal composer.
import { File, Paths } from "expo-file-system";
import { useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import type { PullRequest } from "../../../app/shared/pull-requests";
import { forMac, newId, wordsInto } from "../compose/state";
import { lists } from "../mac/mac";
import { Select } from "../kit";
import { st } from "../sheets/Sheet";
import { ErrorLine } from "../thread/rows/parts";
import { Action } from "./parts";

export function AskPr({ pr, session, onOpen, onCancel }: { pr: PullRequest; session?: string; onOpen: (id: string, title: string) => void; onCancel: () => void }) {
  const rows = useSyncExternalStore(lists.subscribe, lists.get).rows.filter((r) => !r.archived);
  const [id, setId] = useState(session ?? "");
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    try {
      const file = new File(Paths.cache, `pr-${newId()}.txt`);
      file.write([`PR #${pr.number}: ${pr.title}`, pr.url, `${pr.branch} → ${pr.base}`, pr.body ?? "", "Checks:", ...pr.checks.map((c) => `${c.name}: ${c.state}`), "Review comments:", ...pr.comments.filter((c) => !c.minimized).map((c) => `${c.author}${c.path ? ` on ${c.path}:${c.line ?? ""}` : ""}: ${c.body}`)].join("\n\n"));
      forMac().files.attach(id, { uri: file.uri, name: `PR ${pr.repo ?? ""} ${pr.number}.txt`, mime: "text/plain", size: file.size }, row.backend);
      wordsInto.set({ id, put: `Review PR #${pr.number} (${pr.url}).` });
      onOpen(id, row.title);
    } catch { setError("Couldn't prepare this pull request for chat."); }
  };
  return <View style={{ gap: 12 }}>
    <Text style={st.muted}>Choose a chat. The pull request, checks and comments are attached; send when you're ready.</Text>
    <Select label="Ask in chat" value={id} options={[{ value: "", label: "Choose a chat" }, ...rows.map((r) => ({ value: r.id, label: r.title || "Untitled chat" }))]} onChange={setId} />
    <ErrorLine error={error} xs />
    <Action title="Add to chat" disabled={!rows.some((r) => r.id === id)} onPress={add} />
    <Action title="Cancel" onPress={onCancel} />
  </View>;
}
