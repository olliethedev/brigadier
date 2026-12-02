// The PR page and session sheet share the same host read, actions and content.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import type { PullRequest } from "../../../app/shared/pull-requests";
import type { PrRow } from "../../../app/shared/pull-requests";
import { STATE_WORDS } from "../../../app/shared/prs";
import { failure } from "../../../app/shared/session/run";
import { signed } from "../act/act";
import { forMac } from "../compose/state";
import { macNow } from "../link";
import { Select, Segmented } from "../kit";
import { group } from "../sheets/group";
import { st } from "../sheets/Sheet";
import { Markdown } from "../thread/Markdown";
import { ErrorLine } from "../thread/rows/parts";
import { color } from "../theme";
import { CI } from "./CI";
import { Conversation, Reactions } from "./Conversation";
import { PrFiles } from "./Files";
import { Action, type Act, Field, Writer } from "./parts";
import { pins, refreshPin, togglePin } from "./pins";

const METHODS = [{ value: "squash", label: "Squash" }, { value: "merge", label: "Merge commit" }, { value: "rebase", label: "Do not squash" }];
export function PrDetail({ id, target, onUrl, onAsk, onDetached }: { id: string; target: string; onDetached?: () => void; onUrl: (url: string) => void; onAsk: (pr: PullRequest) => void }) {
  const { run } = forMac();
  const [pr, setPr] = useState<PullRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [tab, setTab] = useState("summary");
  const [mode, setMode] = useState("");
  const [title, setTitle] = useState("");
  const [method, setMethod] = useState("squash");
  const [decision, setDecision] = useState("comment");
  const [tick, setTick] = useState(0);
  const reads = useRef(0);
  const savedPins = useSyncExternalStore(pins.subscribe, pins.get);
  const pinned = savedPins[macNow()]?.some((p) => p.ref === target) ?? false;
  const read = async () => {
    const at = ++reads.current;
    setReading(true);
    const r = await run(["host", id, "view", target]);
    if (at !== reads.current) return;
    setReading(false);
    setFresh(Boolean(r.ok && r.pr && !r.pr.problem));
    if (!r.ok || !r.pr) return setError(failure(r));
    setPr(r.pr);
    setError(r.pr.problem ?? null);
    try {
      refreshPin({ ref: target, number: r.pr.number, title: r.pr.title, url: r.pr.url, state: r.pr.state === "draft" ? "open" : r.pr.state, draft: r.pr.state === "draft" });
    } catch { setError("Couldn't update this pin."); }
  };
  useEffect(() => {
    let live = true;
    void run(["host", id, "view", target, "kept"]).then((r) => live && r.ok && r.pr && setPr((was) => was ?? r.pr));
    void read();
    const timer = setInterval(() => void read(), 30_000);
    return () => { live = false; reads.current++; clearInterval(timer); };
  }, [id, target]);
  const act: Act = async (verb, ...rest) => {
    if (busy || !fresh) return false;
    setBusy(true);
    setError(null);
    const r = await signed(["host", id, verb, target, ...rest]);
    setBusy(false);
    if (!r.ok) { setError(failure(r)); return false; }
    setTick((n) => n + 1);
    await read();
    return true;
  };
  const off = busy || reading || !fresh;
  const options = [{ value: "", label: "Actions" }, { value: "review", label: "Submit review" },
    ...(pr?.canEdit ? [{ value: "title", label: "Edit title" }, { value: "body", label: "Edit description" }] : []),
    ...(pr?.state === "open" ? [{ value: "merge", label: "Merge…" }, { value: "automerge", label: pr.autoMerge ? "Disable auto-merge" : "Enable auto-merge" }, ...(pr.canEdit ? [{ value: "draft", label: "Convert to draft" }, { value: "close", label: "Close pull request" }] : [])] : []),
    ...(pr?.state === "draft" && pr.canEdit ? [{ value: "ready", label: "Mark ready" }, { value: "close", label: "Close pull request" }] : []),
    ...(pr?.state === "closed" && pr.canEdit ? [{ value: "reopen", label: "Reopen pull request" }] : []),
    ...(id !== "@" ? [{ value: "detach", label: "Detach from this chat" }] : []),
  ];
  const choose = (value: string) => {
    if (["title", "body", "merge", "review"].includes(value)) {
      setMode(value);
      setTitle(pr?.title ?? "");
      setDecision(pr?.authored ? "comment" : "approve");
    } else if (value === "automerge") {
      if (pr?.autoMerge) void act("automerge", "off");
      else setMode("automerge");
    } else if (value === "close") Alert.alert("Close pull request?", pr?.title, [{ text: "Cancel", style: "cancel" }, { text: "Close pull request", style: "destructive", onPress: () => void act("close") }]);
    else if (value) void act(value).then((ok) => ok && value === "detach" && onDetached?.());
  };
  const blocked = !pr || pr.state !== "open" || pr.checks.some((c) => c.state === "failed" || c.state === "running") || Boolean(pr.blockers?.conflicts) || ["dirty", "blocked", "unknown"].includes(pr.mergeState ?? "unknown");
  return <View style={{ gap: 16 }}>
    <ErrorLine error={error} xs />
    {!pr ? (!error && <ActivityIndicator color={color.mutedForeground} />) : <>
      <Text style={st.heading}>{pr.title}</Text>
      <Text style={st.muted}>#{pr.number} · {STATE_WORDS[pr.state]} · {pr.openedBy} · {pr.branch} → {pr.base}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <Action title={reading ? "Checking…" : "Check again"} disabled={busy || reading} onPress={() => void read()} />
        <Action title={pinned ? "Unpin" : "Pin"} onPress={() => {
          const row: PrRow = { ref: target, number: pr.number, title: pr.title, url: pr.url, state: pr.state === "draft" ? "open" : pr.state, draft: pr.state === "draft" };
          try { togglePin(row); } catch { setError("Couldn't save this pin."); }
        }} />
        <Action title={`Open on ${pr.host}`} onPress={() => onUrl(pr.url)} />
        <Action title="Ask in chat" onPress={() => onAsk(pr)} />
      </View>
      <Select label="Pull request actions" value={mode} options={options} disabled={off} onChange={choose} />
      {mode ? <View style={{ gap: 12 }}>
        <Action title="Back to pull request" disabled={busy} onPress={() => setMode("")} />
        {mode === "title" ? <><Field label="Title" value={title} onChange={setTitle} disabled={off} /><Action title="Save title" disabled={off || !title.trim()} onPress={() => void act("edit", "--title", title.trim()).then((ok) => ok && setMode(""))} /></> : null}
        {mode === "body" ? <Writer label="Save description" initial={pr.body ?? ""} busy={off} optional onSend={async (text) => { const ok = await act("edit", "--body", "--text", text); if (ok) setMode(""); return ok; }} /> : null}
        {mode === "merge" || mode === "automerge" ? <>
          <Select label="Merge method" value={method} options={METHODS} onChange={setMethod} disabled={off} />
          <Text style={st.muted}>{mode === "merge" ? `Merges only the displayed head ${pr.head.slice(0, 7)}. ${blocked ? "Wait for passing checks and resolve blockers before merging." : ""}` : "The host merges automatically when its requirements pass."}</Text>
          <Action title={mode === "merge" ? "Confirm merge" : "Enable auto-merge"} disabled={off || (mode === "merge" && blocked)} onPress={() => void (mode === "merge" ? act("merge", method, "--head", pr.head) : act("automerge", "on", method)).then((ok) => ok && setMode(""))} />
        </> : null}
        {mode === "review" ? <>
          {pr.pending?.count ? <Text style={st.muted}>{pr.pending.count} pending comments, visible to you until submitted.</Text> : null}
          <Select label="Review decision" value={decision} options={[...(!pr.authored ? [{ value: "approve", label: "Approve" }, { value: "changes", label: "Request changes" }] : []), { value: "comment", label: "Comment" }]} disabled={off} onChange={setDecision} />
          <Writer label="Submit review" busy={off} optional={decision === "approve"} onSend={async (text) => { const ok = await act("review", decision, "--text", text); if (ok) setMode(""); return ok; }} />
          {pr.pending ? <Action title="Discard pending review" disabled={off} onPress={() => Alert.alert("Discard review?", "Permanently deletes every pending comment.", [{ text: "Keep review", style: "cancel" }, { text: "Discard review", style: "destructive", onPress: () => void act("review-discard").then((ok) => ok && setMode("")) }])} /> : null}
        </> : null}
      </View> : <>
        <Segmented label="Pull request content" value={tab} options={[{ value: "summary", label: "Summary" }, { value: "files", label: "Files" }, { value: "ci", label: "Checks" }]} onChange={setTab} />
        {tab === "summary" ? <>
          <Markdown text={pr.body ?? "No description provided."} keep={`${target}:body`} />
          {pr.node ? <Reactions subject={pr.node} reactions={pr.reactions} act={act} busy={off} /> : null}
          <Reviewers id={id} target={target} pr={pr} act={act} busy={off} />
          <Conversation pr={pr} act={act} busy={off} />
        </> : tab === "files" ? <PrFiles id={id} target={target} head={pr.head} tick={tick} onChanged={() => void read()} /> : <>
          {pr.checks.map((c) => <Text key={c.id} style={st.muted}>{c.name} · {c.state}</Text>)}
          <CI id={id} target={target} branch={pr.branch} />
        </>}
      </>}
    </>}
    {!pr && error ? <Action title="Try again" onPress={() => void read()} /> : null}
  </View>;
}

function Reviewers({ id, target, pr, act, busy }: { id: string; target: string; pr: PullRequest; act: Act; busy: boolean }) {
  const { run } = forMac();
  const [users, setUsers] = useState<{ login: string; name: string | null }[]>([]);
  const [login, setLogin] = useState("");
  useEffect(() => {
    if (!login.trim()) return void setUsers([]);
    let live = true;
    const timer = setTimeout(() => void run(["host", id, "users", target, login.trim()]).then((r) => live && setUsers(r.ok ? r.users : [])), 250);
    return () => { live = false; clearTimeout(timer); };
  }, [id, target, login]);
  return <View style={{ gap: 8 }}>
    <Text style={group.heading}>Reviewers</Text>
    {pr.reviewers.map((r) => <View key={r.login} style={group.card}>
      <Text style={st.muted}>{r.login} · {r.state}</Text>
      {pr.canEdit ? <View style={{ flexDirection: "row", gap: 16 }}>
        <Action title="Re-request" disabled={busy} onPress={() => void act("reviewers", "rerequest", r.login)} />
        <Action title="Remove" disabled={busy} onPress={() => void act("reviewers", "remove", r.login)} />
      </View> : null}
    </View>)}
    {pr.canEdit ? <><Field label="Reviewer login or team" value={login} onChange={setLogin} disabled={busy} />{users.filter((user) => user.login !== pr.openedBy && !pr.reviewers.some((r) => r.login === user.login)).slice(0, 10).map((user) => <Action key={user.login} title={`Request ${user.login}${user.name ? ` · ${user.name}` : ""}`} disabled={busy} onPress={() => void act("reviewers", "add", user.login).then((ok) => ok && setLogin(""))} />)}<Action title="Request review" disabled={busy || !login.trim()} onPress={() => void act("reviewers", "add", login.trim()).then((ok) => ok && setLogin(""))} /></> : null}
  </View>;
}
