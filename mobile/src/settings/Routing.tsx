// The computer owns routing; each edit re-reads the current table before sending a signed replacement.
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { ROUTING_LINE, ROUTING_ROWS, type Routing as Table, type Rule, routingArgs, ruleTitle } from "../../../app/shared/routing";
import { asGroups, type ModelGroup } from "../../../app/shared/session/model";
import { effortLabel } from "../../../app/shared/session/composer";
import { X } from "../../../app/ui/src/icons";
import { color } from "../theme";
import { forMac } from "../compose/state";
import { type Power, refusal } from "../powers/powers";
import { Choice, Page, Row, Section, st, Toggle, useChanges } from "./parts";
import { DialogButton } from "../Button";
import { change } from "./state";

type Results = { jobs: { job: string | null; models: { agent: string; model: string; kept: number | null; of: number; finished: number; retried: number }[] }[] };

export function Routing(_: { go: (at: { page: "job"; name: string }) => void }) {
  const { run } = forMac();
  const [ruleKind, setRuleKind] = useState("model");
  const [ruleModel, setRuleModel] = useState("");
  const [ruleAgent, setRuleAgent] = useState("");
  const [ruleEffort, setRuleEffort] = useState("high");
  const [table, setTable] = useState<Table | null>(null);
  const [groups, setGroups] = useState<ModelGroup[]>([]);
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ask, failed, sheet } = useChanges();
  // A refused change answers with the table as it is, and why.
  const took = (reply: Record<string, any>) => Array.isArray(reply.jobs) && setTable(reply as Table);
  useEffect(() => {
    void run(["routing"]).then((reply) => (reply.ok ? took(reply) : setError(refusal(reply))));
    void run(["models", "--all"]).then((reply) => reply.ok && setGroups(asGroups(reply.groups)));
    void run(["routing", "results"]).then((reply) => reply.ok && setResults(reply as Results));
  }, []);
  const named = (agent: string, model: string) => groups.find((group) => group.provider === agent)?.models.find((each) => each.id === model)?.name ?? model;
  // The whole table goes with each change, as the desktop's: read again first, so the rest is the Mac's as it is now.
  const save = (key: string, make: (now: Table) => Power) =>
    void run(["routing"]).then((now) => (took(now), Array.isArray(now.jobs) ? ask(key, make(now as Table), took) : setError(refusal(now))));
  const options = groups.flatMap((g) => g.models.map((m) => ({value: `${g.provider}/${m.id}`, label: `${g.short ?? g.label} · ${m.name}`})));
  const move = <T,>(items: T[], at: number, to: number) => { if (at < 0 || to < 0 || at >= items.length || to >= items.length) return items; const next = [...items]; next.splice(to, 0, next.splice(at, 1)[0]!); return next; };
  if (!table) return <Page title="Routing" line={error ?? `Reading your computer's routing…`}>{null}</Page>;
  return (
    <Page title="Routing" line={ROUTING_LINE}>
      <Section title={ROUTING_ROWS.jobs.label} aside={ROUTING_ROWS.jobs.description}>
        {table.jobs.map((job, jobAt) => <Row key={job.name} label={job.name} line={job.for} error={failed[job.name]} below={<>
          <Row label="Job order">{[-1, 1].map((direction) => <DialogButton key={direction} title={direction < 0 ? "Up" : "Down"} size="sm" disabled={jobAt + direction < 0 || jobAt + direction >= table.jobs.length} onPress={() => save(job.name, (now) => { const at = now.jobs.findIndex((j) => j.name === job.name); return change(job.name, "Reorder", routingArgs(now, {jobs: move(now.jobs, at, at + direction)})); })} />)}</Row>
          {job.entries.map((entry, at) => <Row key={`${entry.agent}/${entry.model}/${at}`} label={named(entry.agent, entry.model)} line={[entry.effort && effortLabel(entry.effort), table.now?.[job.name]?.entries[`${entry.agent}/${entry.model}`]?.text].filter(Boolean).join(" · ")}>
            {[-1, 1].map((direction) => <DialogButton key={direction} title={direction < 0 ? "Up" : "Down"} size="sm" disabled={at + direction < 0 || at + direction >= job.entries.length} onPress={() => save(job.name, (now) => change(job.name, "Reorder models", routingArgs(now, {jobs: now.jobs.map((j) => j.name === job.name ? {...j, entries: (() => {const i = j.entries.findIndex((e) => JSON.stringify(e) === JSON.stringify(entry)); return move(j.entries, i, i + direction);})()} : j)})))} />)}
          </Row>)}
        </>} />)}
      </Section>
      <Section title={ROUTING_ROWS.review.label} aside={table.notes.review}>
        <Row label={ROUTING_ROWS.review.label} line={ROUTING_ROWS.review.description} error={failed.review}>
          <Toggle label={ROUTING_ROWS.review.label} on={table.review} onChange={(on) => save("review", (now) => change(ROUTING_ROWS.review.label, on ? "On" : "Off", routingArgs(now, { review: on })))} />
        </Row>
      </Section>
      <Section title={ROUTING_ROWS.rules.label} aside={table.notes.rules}>
        <Row label="New rule"><Choice label="Rule type" value={ruleKind} options={[{value: "model", label: "Never use a model"}, {value: "above", label: "Limit effort"}]} onChange={setRuleKind} /></Row>
        {ruleKind === "model" ? <Row label="Model"><Choice label="Model" value={ruleModel} options={[{value: "", label: "Choose…"}, ...options]} onChange={setRuleModel} /></Row> : <>
          <Row label="Agent"><Choice label="Agent" value={ruleAgent} options={[{value: "", label: "Every agent"}, ...groups.map((g) => ({value: g.provider, label: g.label}))]} onChange={setRuleAgent} /></Row>
          <Row label="Maximum effort"><Choice label="Maximum effort" value={ruleEffort} options={[...new Set(groups.filter((g) => !ruleAgent || g.provider === ruleAgent).flatMap((g) => g.models.flatMap((m) => m.efforts ?? [])))].map((value) => ({value, label: effortLabel(value)}))} onChange={setRuleEffort} /></Row>
        </>}
        <Row label="Add rule" error={failed.addRule}><DialogButton title="Add" size="sm" disabled={ruleKind === "model" && !ruleModel} onPress={() => save("addRule", (now) => {
          const at = ruleModel.indexOf("/");
          const rule: Rule = ruleKind === "model" ? {never: "model", agent: ruleModel.slice(0, at), model: ruleModel.slice(at + 1)} : {never: "above", agent: ruleAgent || null, effort: ruleEffort};
          return change("Add rule", ruleTitle(rule, groups, named), routingArgs(now, {rules: [...now.rules, rule]}));
        })} /></Row>
        {table.rules.length === 0 ? <Row label="No rules yet" line={ROUTING_ROWS.rules.description} /> : null}
        {table.rules.map((rule, at) => {
          const title = ruleTitle(rule, groups, named);
          return (
            <Row key={title} label={title} error={failed[`rule:${at}`]}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${title}`} hitSlop={12} onPress={() => save(`rule:${at}`, (now) => ({ destructive: true, title: "Remove this rule?", body: "Models Brigadier starts no longer follow it.", shown: title, args: routingArgs(now, { rules: now.rules.filter((each) => JSON.stringify(each) !== JSON.stringify(rule)) }) }))}>
                <X width={22} height={22} color={color.destructive} />
              </Pressable>
            </Row>
          );
        })}
      </Section>
      <Section title={ROUTING_ROWS.results.label} aside={ROUTING_ROWS.results.description}>
        {!results ? <Row label="Reading your results…" /> : null}
        {results?.jobs.map((job) => (
          <Row
            key={job.job ?? "named"}
            label={job.job ?? "Started on a named model"}
            below={job.models.map((model) => (
              <Text key={`${model.agent}/${model.model}`} style={st.rowLine}>
                {`${named(model.agent, model.model)} · ${model.kept === null ? `${model.finished} finished, ${model.retried} retried` : `${model.kept} of ${model.of} kept`}`}
              </Text>
            ))}
          />
        ))}
      </Section>
      {sheet}
    </Page>
  );
}

/** One job's page: built next. */
export function RoutingJob(_: { name: string }) {
  return null;
}
