// PR comments and threads retain their host permissions; writes are submitted through the parent's signed action.
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import type { PrComment, PrReaction, PullRequest } from "../../../app/shared/pull-requests";
import { Select } from "../kit";
import { Markdown } from "../thread/Markdown";
import { group } from "../sheets/group";
import { st } from "../sheets/Sheet";
import { Action, type Act, Writer } from "./parts";

const EMOJI: Record<string, string> = { THUMBS_UP: "👍", THUMBS_DOWN: "👎", LAUGH: "😄", HOORAY: "🎉", CONFUSED: "😕", HEART: "❤️", ROCKET: "🚀", EYES: "👀" };

export function Reactions({ subject, reactions = [], act, busy }: { subject: string; reactions?: PrReaction[]; act: Act; busy: boolean }) {
  const [picked, setPicked] = useState("");
  return <View style={{ gap: 4 }}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>{reactions.map((r) => <Action key={r.content} title={`${EMOJI[r.content] ?? r.content} ${r.count}${r.mine ? " ✓" : ""}`} disabled={busy} onPress={() => void act("react", subject, r.content, r.mine ? "off" : "on")} />)}</View>
    <Select label="Add a reaction" value={picked} options={[{ value: "", label: "Add reaction" }, ...Object.entries(EMOJI).map(([value, emoji]) => ({ value, label: emoji }))]} disabled={busy} onChange={(content) => {
      setPicked(content);
      if (!content) return;
      void act("react", subject, content, reactions.find((r) => r.content === content)?.mine ? "off" : "on").then(() => setPicked(""));
    }} />
  </View>;
}

export function Conversation({ pr, busy, act }: { pr: PullRequest; busy: boolean; act: Act }) {
  const [bots, setBots] = useState(false);
  return <View style={{ gap: 16 }}>
    {pr.comments.filter((c) => !c.minimized && (!c.bot || bots)).map((comment) => <Comment key={comment.id} comment={comment} pr={pr} busy={busy} act={act} />)}
    {pr.comments.some((c) => c.bot) ? <Action title={bots ? "Hide bot comments" : "Show bot comments"} onPress={() => setBots(!bots)} /> : null}
    <Writer label="Leave a comment" busy={busy} onSend={(text) => act("comment", "--text", text)} />
  </View>;
}

function Comment({ comment: c, pr, busy, act }: { comment: PrComment; pr: PullRequest; busy: boolean; act: Act }) {
  const [editing, setEditing] = useState(false);
  const [replying, setReplying] = useState(false);
  const remove = () => Alert.alert("Delete comment?", "This comment will be permanently deleted from the host.", [
    { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => void act("comment-delete", c.node!) },
  ]);
  return <View style={[group.card, { padding: 12, gap: 8 }]}>
    <Text style={st.heading}>{c.author}{c.bot ? " · Bot" : ""}{c.pending ? " · Pending review" : ""}</Text>
    {c.path ? <Text style={st.note}>{c.path}{c.line ? `:${c.line}` : ""}{c.resolved ? " · Resolved" : ""}</Text> : null}
    {editing ? <Writer label="Save comment" initial={c.body} busy={busy} onCancel={() => setEditing(false)} onSend={async (text) => {
      const ok = await act("comment-edit", c.node!, "--text", text);
      if (ok) setEditing(false);
      return ok;
    }} /> : <Markdown text={c.body} keep={`${pr.ref}:${c.id}`} />}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
      {c.node && c.canEdit ? <Action title="Edit" disabled={busy} onPress={() => setEditing(true)} /> : null}
      {c.node && c.canDelete ? <Action title="Delete" disabled={busy} onPress={remove} /> : null}
      {c.thread ? <>
        <Action title="Reply" disabled={busy} onPress={() => setReplying(!replying)} />
        <Action title={c.resolved ? "Unresolve" : "Resolve"} disabled={busy} onPress={() => void act(c.resolved ? "unresolve" : "resolve", c.thread!)} />
      </> : null}
    </View>
    {replying && c.thread ? <Writer label="Reply" busy={busy} onCancel={() => setReplying(false)} onSend={async (text) => {
      const ok = await act("reply", c.thread!, "--text", text);
      if (ok) setReplying(false);
      return ok;
    }} /> : null}
    {c.node && !c.pending ? <Reactions subject={c.node} reactions={c.reactions} act={act} busy={busy} /> : null}
  </View>;
}
