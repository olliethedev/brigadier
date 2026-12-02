// GitHub Actions reads and reruns use the desktop's existing host commands and structured log.
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import type { Job, LogLine, Run, RunRead } from "../../../app/shared/actions";
import { failure } from "../../../app/shared/session/run";
import { signed } from "../act/act";
import { forMac } from "../compose/state";
import { group } from "../sheets/group";
import { Line, st } from "../sheets/Sheet";
import { CodeBlock } from "../thread/Code";
import { ErrorLine } from "../thread/rows/parts";
import { color } from "../theme";
import { Action, Field } from "./parts";

export function CI({ id, target, branch }: { id: string; target: string; branch: string }) {
  const { run } = forMac();
  const [query, setQuery] = useState(`branch:${branch}`);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [page, setPage] = useState<RunRead | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const read = async () => {
      setBusy(true);
      const r = await run(["host", id, ...(selected === null ? ["runs", query] : ["run", String(selected)]), "--pr", target]);
      if (!live) return;
      setBusy(false);
      if (!r.ok) return setError(failure(r));
      if (selected === null) { setRuns(r.found[0]?.runs ?? []); setError(r.found[0]?.error ?? null); }
      else { setPage(r.run); setError(r.run?.error ?? null); }
    };
    const timer = setTimeout(() => void read(), 300);
    const every = setInterval(() => void read(), 10_000);
    return () => { live = false; clearTimeout(timer); clearInterval(every); };
  }, [id, target, query, selected, tick]);
  const rerun = (failed: boolean) => {
    if (!page) return;
    const runId = page.run.id;
    Alert.alert(failed ? "Re-run failed jobs?" : "Re-run all jobs?", `${page.run.workflow} #${page.run.number}`, [
      { text: "Cancel", style: "cancel" },
      { text: "Re-run", onPress: () => {
        setBusy(true);
        void signed(["host", id, "rerun", String(runId), failed ? "failed" : "all", "--pr", target]).then((r) => {
          setBusy(false);
          if (!r.ok) setError(failure(r));
          else setTick((n) => n + 1);
        });
      } },
    ]);
  };
  return <View style={{ gap: 12 }}>
    <ErrorLine error={error} xs />
    <Action title={busy ? "Checking…" : "Refresh runs"} disabled={busy} onPress={() => setTick((n) => n + 1)} />
    {selected !== null ? <>
      <Action title="All workflow runs" onPress={() => { setSelected(null); setPage(null); }} />
      {!page && !error ? <ActivityIndicator color={color.mutedForeground} /> : null}
      {page ? <>
        <Text style={st.heading}>{page.run.workflow} #{page.run.number} · {page.run.state}</Text>
        <Text style={st.muted}>{page.run.title} · {page.run.branch} · {page.run.sha.slice(0, 7)}</Text>
        {page.run.state === "failure" ? <Action title="Re-run failed jobs" disabled={busy} onPress={() => rerun(true)} /> : null}
        <Action title="Re-run all jobs" disabled={busy || ["running", "queued"].includes(page.run.state)} onPress={() => rerun(false)} />
        {page.annotations.map((a, at) => <Text key={at} style={st.muted}>{a.job} · {a.path}{a.line ? `:${a.line}` : ""} · {a.title} {a.message}</Text>)}
        {page.jobs.map((job) => <JobRow key={`${job.id}:${page.run.attempt}`} id={id} target={target} job={job} />)}
        {!page.jobs.length ? <Text style={st.muted}>This run has no jobs.</Text> : null}
      </> : null}
    </> : <>
      <Field label="Find workflow runs" value={query} onChange={setQuery} />
      {!runs && !error ? <ActivityIndicator color={color.mutedForeground} /> : null}
      <View style={group.card}>{runs?.map((r) => <Line key={r.id} onPress={() => setSelected(r.id)} end={<Text style={st.muted}>{r.state}</Text>}><Text style={st.lineText}>{r.workflow} #{r.number}</Text><Text style={st.note}>{r.title}</Text></Line>)}</View>
      {runs?.length === 0 ? <Text style={group.empty}>No workflow runs match.</Text> : null}
    </>}
  </View>;
}

function JobRow({ id, target, job }: { id: string; target: string; job: Job }) {
  const { run } = forMac();
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<{ lines: LogLine[]; cut: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = !["running", "queued"].includes(job.state);
  useEffect(() => {
    if (!open || !done) return;
    let live = true;
    void run(["host", id, "job-log", String(job.id), "--pr", target]).then((r) => live && (r.ok ? setLog(r.log) : setError(failure(r))));
    return () => void (live = false);
  }, [id, target, job.id, open, done]);
  const text = (lines: LogLine[]): string => lines.map((line) => [line.text, ...(line.group ? [text(line.group)] : [])].join("\n")).join("\n");
  return <View style={{ gap: 8 }}>
    <View style={group.card}><Line onPress={() => setOpen(!open)} end={<Text style={st.muted}>{job.state}</Text>}><Text style={st.lineText}>{job.name}</Text></Line></View>
    {open ? <>
      {job.steps.map((step) => <Text key={step.number} style={st.muted}>{step.name} · {step.state}</Text>)}
      <ErrorLine error={error} xs />
      {!done ? <Text style={st.muted}>The log shows once the job finishes.</Text> : log ? <>
        {log.cut ? <Text style={st.note}>{log.cut} earlier lines not shown</Text> : null}
        <CodeBlock code={text(log.lines)} language="text" keep={`job:${job.id}`} live={false} />
      </> : !error ? <ActivityIndicator color={color.mutedForeground} /> : null}
    </> : null}
  </View>;
}
