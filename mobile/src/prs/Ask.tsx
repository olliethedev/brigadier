// Ask in chat adds the PR as a text attachment; the user sends it from the normal composer.
import { File, Paths } from "expo-file-system";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { HOME_DRAFT } from "../../../app/shared/session/draft";
import type { PullRequest } from "../../../app/shared/pull-requests";
import { forMac, newId, wordsInto } from "../compose/state";
import { lists } from "../mac/mac";
import { Select } from "../kit";
import { st } from "../sheets/Sheet";
import { ErrorLine } from "../thread/rows/parts";
import { Action } from "./parts";

export function AskPr({ pr, session, onOpen, onCancel }: { pr: PullRequest; session?: string; onOpen: (id: string, title: string) => void; onCancel: () => void }) {
  const rows = useSyncExternalStore(lists.subscribe, lists.get).rows.filter((r) => !r.archived);
  const [id, setId] = useState(session ?? HOME_DRAFT);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    const row = rows.find((r) => r.id === id);
    if (!row && id !== HOME_DRAFT) return;
    const mac = forMac();
    setBusy(true);
    try {
      const text = `Review PR #${pr.number} (${pr.url}).`;
      if (id === HOME_DRAFT) {
        await mac.drafts.loadDraft(mac.run, id);
        if (!live.current) return;
        const draft = mac.drafts.draftOf(id);
        if (!draft) throw new Error("Couldn't read the draft");
        mac.drafts.keepDraft(mac.run, id, { ...draft, parts: [text, "\n\n", ...draft.parts] });
      }
      const file = new File(Paths.cache, `pr-${newId()}.txt`);
      file.write([`PR #${pr.number}: ${pr.title}`, pr.url, `${pr.branch} → ${pr.base}`, pr.body ?? "", "Checks:", ...pr.checks.map((c) => `${c.name}: ${c.state}`), "Review comments:", ...pr.comments.filter((c) => !c.minimized).map((c) => `${c.author}${c.path ? ` on ${c.path}:${c.line ?? ""}` : ""}: ${c.body}`)].join("\n\n"));
      mac.files.attach(id, { uri: file.uri, name: `PR ${pr.repo ?? ""} ${pr.number}.txt`, mime: "text/plain", size: file.size }, row?.backend);
      if (id !== HOME_DRAFT) wordsInto.set({ id, put: text });
      onOpen(id, row?.title ?? "New chat");
    } catch { setError("Couldn't prepare this pull request for chat."); }
    finally { setBusy(false); }
  };
  return <View style={{ gap: 12 }}>
    <Text style={st.muted}>Choose a chat. The pull request, checks and comments are attached; send when you're ready.</Text>
    <Select label="Ask in chat" disabled={busy} value={id} options={[{ value: HOME_DRAFT, label: "New chat" }, ...rows.map((r) => ({ value: r.id, label: r.title || "Untitled chat" }))]} onChange={setId} />
    <ErrorLine error={error} xs />
    <Action title="Add to chat" disabled={busy || (id !== HOME_DRAFT && !rows.some((r) => r.id === id))} onPress={() => void add()} />
    <Action title="Cancel" disabled={busy} onPress={onCancel} />
  </View>;
}
