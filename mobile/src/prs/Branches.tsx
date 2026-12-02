// The desktop branch picker's commands, including recovery when the checkout moved or disappeared.
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import type { Branch } from "../../../app/shared/git";
import type { Truth } from "../../../app/shared/git";
import { Branch as BranchIcon } from "../../../app/ui/src/icons";
import { failure } from "../../../app/shared/session/run";
import { signed } from "../act/act";
import { forMac } from "../compose/state";
import { color } from "../theme";
import { Select } from "../kit";
import { Card, icon } from "../sheets/group";
import { Line, st } from "../sheets/Sheet";
import { ErrorLine } from "../thread/rows/parts";
import { Action, Field } from "./parts";

export function Branches({ id, onChanged, onCompare }: { id: string; onChanged: () => void; onCompare: (url: string) => void }) {
  const { run } = forMac();
  const [open, setOpen] = useState(false);
  const [truth, setTruth] = useState<Truth | null>(null);
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [working, setWorking] = useState(false);
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = () => {
    void run(["source", id, "truth"]).then((r) => r.ok ? setTruth(r.truth) : setError(failure(r)));
    void run(["source", id, "branches"]).then((r) => r.ok ? (setBranches(r.branches.branches), setWorking(r.branches.working)) : setError(failure(r)));
  };
  useEffect(read, [id]);
  const move = async (...args: string[]) => {
    setBusy(true);
    setError(null);
    const r = await signed(["source", id, ...args]);
    setBusy(false);
    if (!r.ok) return setError(failure(r));
    setName("");
    read();
    onChanged();
  };
  const compare = async () => {
    setBusy(true);
    const r = await run(["host", id, "compare", "", truth?.branch ?? ""]);
    setBusy(false);
    if (!r.ok) setError(failure(r));
    else onCompare(r.url);
  };
  const off = busy || working || !truth || truth.missing;
  return <View style={{ gap: 12 }}>
    <Card><Line icon={icon(BranchIcon)} onPress={() => setOpen(!open)} end={busy ? <ActivityIndicator color={color.mutedForeground} /> : <Text style={st.link}>{open ? "Done" : "Branches"}</Text>}><Text style={st.lineText} numberOfLines={1} ellipsizeMode="middle">{truth?.branch ?? (truth?.missing ? "Checkout missing" : "Branch")}</Text></Line></Card>
    {truth?.mismatch ? <Card><View style={{ paddingHorizontal: 12, paddingVertical: 8 }}>
      <Text style={st.muted}>On {truth.branch ?? "a detached head"}, recorded as {truth.recordedBranch}</Text>
      <Action title="Use this branch" disabled={busy} onPress={() => void move("use-branch")} />
      <Action title="Switch back" disabled={busy || !truth.recordedExists} onPress={() => void move("switch-back")} />
    </View></Card> : null}
    {truth?.missing ? <Action title="Restore checkout" disabled={busy || !truth.restorable} onPress={() => void move("restore-checkout")} /> : null}
    {open ? <>
      {working ? <Text style={st.muted}>Branches can't switch while the agent is working.</Text> : null}
      <Field label="Find a branch" value={filter} onChange={setFilter} />
      {!branches && !error ? <ActivityIndicator color={color.mutedForeground} /> : null}
      <Card>{branches?.filter((b) => b.name.toLowerCase().includes(filter.toLowerCase())).map((b) => <Line key={`${b.remote}:${b.name}`} icon={icon(BranchIcon)} onPress={off || b.name === truth?.branch ? undefined : () => void move("switch", b.name, ...(b.remote ? ["--remote"] : []))} end={<Text style={st.muted}>{b.name === truth?.branch ? "Current" : b.remote ? "Remote" : ""}</Text>}><Text style={st.lineText}>{b.name}</Text></Line>)}</Card>
      <Field label="New branch name" value={name} onChange={setName} disabled={off} />
      <Select label="Create from" value={from} options={[{ value: "", label: "Current branch" }, ...[...new Set((branches ?? []).map((b) => b.name))].map((name) => ({ value: name, label: name }))]} onChange={setFrom} disabled={off} />
      <Action title="Create branch" disabled={off || !name.trim()} onPress={() => void move("create", name.trim(), ...(from ? ["--from", from] : []))} />
      <Action title="Compare with base" disabled={busy || !truth?.branch} onPress={() => void compare()} />
      <Action title="Refresh branches" disabled={busy} onPress={read} />
    </> : null}
    <ErrorLine error={error} xs />
  </View>;
}
