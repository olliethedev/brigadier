// A session's pull requests, as the desktop's panel/card-prs.tsx and create-pr.tsx: the card's PRs, open ones first and
// the merged behind Merged PRs; one opened shows its last read, then a fresh one, with Detach. Attach takes a link,
// owner/name#n or #n. Create PR asks the base it lands into, then shows the repository, head → base, the title and
// message whole before it's confirmed: it publishes to GitHub as written, so the Mac's message writer isn't asked. A chat on its
// base needs a new branch first, whose own remote may be another repository: that one is made on the Mac.
import { useEffect, useState, useSyncExternalStore } from "react";
import { SymbolView } from "expo-symbols";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { pastedRef, PR_WORDS, STATE_WORDS } from "../../../app/shared/prs";
import { ago, type Pr } from "../../../app/shared/rows";
import { failure } from "../../../app/shared/session/run";
import { PR_LOOK } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { lists } from "../mac/mac";
import type { Power } from "../powers/powers";
import { Toggle } from "../settings/parts";
import { color, colorOf, space } from "../theme";
import { Markdown } from "../thread/Markdown";
import { ErrorLine } from "../thread/rows/parts";
import { group } from "./group";
import { Line, Sheet, st } from "./Sheet";
import { isMac } from "../pair/pair";

const stateOf = (pr: Pick<Pr, "state" | "draft">) => (pr.state === "open" && pr.draft ? "draft" : pr.state);

function PrLine({ pr, onPress }: { pr: Pr; onPress: () => void }) {
  // The desktop's tint for its state, on iOS's own branch arrows.
  const tint = colorOf(PR_LOOK[stateOf(pr)].tint.replace("text-", ""));
  return (
    <Line icon={<SymbolView name={pr.state === "merged" ? "arrow.triangle.merge" : "arrow.triangle.pull"} size={17} tintColor={tint} />} onPress={onPress} end={<Text style={st.muted}>{STATE_WORDS[stateOf(pr)]}</Text>}>
      <Text style={st.lineText} numberOfLines={2}>
        PR #{pr.number} <Text style={{ color: color.mutedForeground }}>{pr.title}</Text>
      </Text>
    </Line>
  );
}

/** The card's PRs; Attach and Create PR at the end. */
export function Prs({ id, onClose, onOpen, onAttach, onCreate }: { id: string; onClose: () => void; onOpen: (pr: Pr) => void; onAttach: () => void; onCreate: () => void }) {
  const kept = useSyncExternalStore(lists.subscribe, () => lists.get().rows.find((row) => row.id === id)?.prs);
  const [merged, setMerged] = useState(false);
  const prs = kept?.prs ?? [];
  const done = prs.filter((pr) => pr.state === "merged");
  const line = (pr: Pr) => <PrLine key={`${pr.repo ?? ""}#${pr.number}`} pr={pr} onPress={() => onOpen(pr)} />;
  return (
    <Sheet
      title={PR_WORDS.title}
      description={prs.length === 0 ? PR_WORDS.none : undefined}
      onClose={onClose}
      footer={
        <View style={css.wrap}>
          <DialogButton title={PR_WORDS.attach} variant="secondary" size="lg" onPress={onAttach} />
          <DialogButton title={PR_WORDS.create} size="lg" onPress={onCreate} />
        </View>
      }
    >
      {prs.length > 0 && <View style={group.card}>
        {prs.filter((pr) => pr.state !== "merged").map(line)}
        {done.length > 0 && (
          <>
            {merged && done.map(line)}
            <Line icon={<SymbolView name={merged ? "chevron.up" : "chevron.right"} size={13} weight="semibold" tintColor={color.mutedForeground} />} onPress={() => setMerged(!merged)}>
              <Text style={st.muted}>{merged ? PR_WORDS.hideMerged : PR_WORDS.merged}</Text>
            </Line>
          </>
        )}
      </View>}
      {kept?.error ? <ErrorLine error={["Couldn't check", kept.okAt && ago(kept.okAt, Date.now()), kept.error.split("\n")[0]].filter(Boolean).join(" · ")} xs /> : null}
    </Sheet>
  );
}

type Check = { name: string; state: string };
type Comment = { id: string; author: string | null; body: string | null; minimized?: boolean };
type Read = { title: string; number: number; state: string; openedBy?: string | null; branch?: string | null; base?: string | null; body?: string | null; url?: string | null; checks?: Check[]; comments?: Comment[] };

/** One PR: its last read at once, then a fresh one; its words, checks and comments read only, Detach and its link. */
export function PrView({ id, pr, onClose }: { id: string; pr: Pr; onClose: () => void }) {
  const { run } = forMac();
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Named whole by its address, as the Mac's card keeps it: a read of that repository's PR, whatever the checkout's now.
  const ref = pr.url ? pastedRef(pr.url) : null;
  useEffect(() => {
    let live = true;
    if (!ref) return void setError("This pull request has no address to read it by.");
    const at = ref;
    void run(["host", id, "view", at, "kept"]).then((reply) => live && reply.ok && reply.pr && setRead((now) => now ?? reply.pr));
    void run(["host", id, "view", at]).then((reply) => live && (reply.ok ? setRead(reply.pr) : setError(failure(reply))));
    return () => {
      live = false;
    };
  }, [id, ref]);
  const detach = () => {
    setBusy(true);
    void run(["host", id, "detach", ref!]).then((reply) => (setBusy(false), reply.ok ? onClose() : setError(failure(reply))));
  };
  const shown = read ?? pr;
  const said = [`#${shown.number}`, STATE_WORDS[stateOf(pr)], read?.openedBy, read?.branch && read.base ? `${read.branch} → ${read.base}` : null].filter(Boolean).join(" · ");
  return (
    <Sheet
      title={shown.title}
      description={said}
      onClose={onClose}
      footer={
        <View style={css.wrap}>
          {ref ? <DialogButton title={PR_WORDS.detach} variant="secondary-destructive" size="lg" busy={busy} onPress={detach} /> : null}
          {pr.url ? <DialogButton title="Open on GitHub" size="lg" onPress={() => void Linking.openURL(pr.url!)} /> : null}
        </View>
      }
    >
      <ErrorLine error={error} xs />
      {read?.body ? <Markdown text={read.body} keep={`pr-${id}-${shown.number}`} /> : null}
      {(read?.checks ?? []).map((check) => (
        <Text key={check.name} style={st.muted}>{`${check.name} · ${check.state}`}</Text>
      ))}
      {(read?.comments ?? []).filter((each) => !each.minimized).map((each) => (
        <View key={each.id} style={css.comment}>
          <Text style={st.heading}>{each.author ?? "Someone"}</Text>
          <Text selectable style={st.body}>{each.body ?? ""}</Text>
        </View>
      ))}
    </Sheet>
  );
}

/** Attach pull request: a link, owner/name#n, or #n of the session's own repository. */
export function AttachPr({ id, onClose }: { id: string; onClose: () => void }) {
  const { run } = forMac();
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    const number = /^#?(\d+)$/.exec(words.trim())?.[1];
    const repo = number ? (await run(["host", id, "base"])).repo : null;
    const ref = pastedRef(words) ?? (number && repo ? `${repo}#${number}` : null);
    const reply = ref ? await run(["host", id, "attach", ref]) : { ok: false, error: PR_WORDS.attachHint };
    setBusy(false);
    if (reply.ok) return onClose();
    setError(failure(reply));
  };
  return (
    <Sheet
      title={PR_WORDS.attach}
      onClose={onClose}
      footer={
        <>
          <DialogButton title="Cancel" variant="secondary" size="lg" disabled={busy} onPress={onClose} />
          <DialogButton title="Attach" size="lg" busy={busy} disabled={!words.trim()} onPress={() => void go()} />
        </>
      }
    >
      <TextInput style={group.field} autoFocus autoCapitalize="none" autoCorrect={false} editable={!busy} value={words} onChangeText={setWords} placeholder="Existing pull request" accessibilityLabel="Existing pull request" placeholderTextColor={color.placeholder} />
      <ErrorLine error={error} xs />
    </Sheet>
  );
}

/**
 * Create PR: Commit and push when there are changes, Title and Message, then Create PR or Create draft PR, each the
 * confirm sheet of exactly what is published.
 */
export function CreatePr({ id, onClose, onAsk }: { id: string; onClose: () => void; onAsk: (power: Power) => void }) {
  const { run } = forMac();
  // undefined while it's asked; null: no one could name it.
  const [at, setAt] = useState<{ base: string | null; repo: string | null; branch: string | null; changed: boolean } | null | undefined>(undefined);
  const [commit, setCommit] = useState(true);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    void Promise.all([run(["host", id, "base"]), run(["source", id, "status"])]).then(([base, status]) =>
      setAt(base.ok === false ? null : { base: base.base || null, repo: base.repo ?? null, branch: status.git?.head?.branch ?? null, changed: (status.git?.files?.length ?? 0) > 0 }),
    );
  }, [id]);
  const onBase = !at?.branch || at.branch === at.base;
  const head = at?.branch ?? "-";
  const blocked = !at?.base || !at.repo || onBase || !title.trim();
  const ask = (draft: boolean) => {
    if (!at?.base || !at.repo) return;
    const doCommit = commit && at.changed;
    const args = ["host", id, "create", ...(doCommit ? ["--commit"] : []), "--title", title.trim(), "--message", message.trim(), "--as-is", ...(draft ? ["--draft"] : []), "--base", at.base, "--head", head, "--repo", at.repo];
    const lines = [at.repo, `${head} → ${at.base}`, `${draft ? "Draft: " : ""}${title.trim()}`, ...(doCommit ? [PR_WORDS.commit] : []), ...(message.trim() ? ["", message.trim()] : [])];
    onAsk({ title: PR_WORDS.ask, body: PR_WORDS.askBody, shown: lines.join("\n"), args, confirm: PR_WORDS.create });
  };
  return (
    <Sheet
      title={PR_WORDS.create}
      description={at === null ? "Couldn't read this chat's branch." : at && !at.base ? PR_WORDS.noBase(isMac()) : at && onBase ? PR_WORDS.onBase(isMac()) : undefined}
      onClose={onClose}
      footer={
        <>
          <DialogButton title={PR_WORDS.createDraft} variant="secondary" size="lg" disabled={blocked} onPress={() => ask(true)} />
          <DialogButton title={PR_WORDS.create} size="lg" disabled={blocked} onPress={() => ask(false)} />
        </>
      }
    >
      {at?.changed ? <Toggle label={PR_WORDS.commit} on={commit} onChange={setCommit} /> : null}
      <TextInput style={group.field} value={title} onChangeText={setTitle} placeholder={PR_WORDS.titleField} accessibilityLabel={PR_WORDS.titleField} placeholderTextColor={color.placeholder} />
      <TextInput style={[group.field, css.message]} multiline value={message} onChangeText={setMessage} placeholder={PR_WORDS.messageHint} accessibilityLabel={PR_WORDS.message} placeholderTextColor={color.placeholder} />
      <Text style={css.mono} numberOfLines={1}>{`${at?.repo ? `${at.repo} · ` : ""}${head} → ${at?.base ?? "-"}`}</Text>
    </Sheet>
  );
}

const css = StyleSheet.create({
  // Two capsules too wide for one line take two.
  wrap: { flex: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space(2) },
  message: { minHeight: space(30), textAlignVertical: "top" },
  mono: { fontSize: 13, color: color.mutedForeground },
  comment: { gap: space(1) },
});
