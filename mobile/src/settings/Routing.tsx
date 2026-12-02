// Settings › Routing, the desktop's page (settings/routing*.tsx) in iOS's own grouped look [D89]: the jobs as rows that
// open a job's page (its name, what it's for, its models in order: drag to reorder in Edit, swipe to remove, a menu for
// each one's effort or model), the rules (added from iOS's menus, swiped away), the review switch and the results.
// The computer owns routing: each change re-reads its table and sends the whole of it signed, one at a time.
import { cloneElement, type ComponentType, type ReactElement, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button as UIButton, Divider, Host, Menu, Section as UISection, Toggle as UIToggle } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import { useNavigation } from "@react-navigation/native";
import { FIXED_JOBS, IMAGES_JOB, type Job, REVIEW_JOB, ROUTING_ROWS, type Routing as Table, type Rule, routingArgs, ruleTitle } from "../../../app/shared/routing";
import { asGroups, type ModelGroup } from "../../../app/shared/session/model";
import { effortLabel } from "../../../app/shared/session/composer";
import { store } from "../../../app/shared/store";
import { Bolt, Code, Globe, Shuffle, type IconProps, ImageSquare, MagnifyingGlassSearch, Minus, Nodes, Plus as PlusGlyph, ShieldExclamation, Sparkle } from "../../../app/ui/src/icons";
import { DragDots } from "../../../app/ui/src/icons/note";
import { signed } from "../act/act";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { DeskLabel } from "../desk";
import { Input } from "../kit";
import { Skeleton } from "../Loader";
import { macNow } from "../link";
import { refusal } from "../powers/powers";
import { color, mono } from "../theme";
import { ErrorLine } from "../thread/rows/parts";
import { Chevron, Page, Row, Section, st, Toggle, useChanges } from "./parts";
import { cached, keep } from "../cache";
import { readOrder } from "./state";

type Results = { jobs: { job: string | null; models: { agent: string; model: string; kept: number | null; of: number; finished: number; retried: number }[] }[] };
type Kept = { pk: string; table: Table | null; groups: ModelGroup[]; results: Results | null; error: string | null };

/** What routing does, in one plain line. */
const LINE = "Your agents give each piece of work to a job, and the job tries its models in your order. Changes apply to new work only.";
/** Its icon over the page's words, in the pairing stills' card [D122]. */
const HERO = { art: <Shuffle width={44} height={44} color={color.foreground} /> };
const BLANK: Job = { name: "", for: "", entries: [] };

/** The desktop's icon per seeded job; any other job has the plain one [D392 P2]. */
const ICONS: Readonly<Record<string, ComponentType<IconProps>>> = {
  "Write code": Code,
  "Look into the codebase": MagnifyingGlassSearch,
  "Research the web": Globe,
  "Plan and orchestrate": Nodes,
  "Quick actions": Bolt,
  [REVIEW_JOB]: ShieldExclamation,
  [IMAGES_JOB]: ImageSquare,
};
const jobIcon = (name: string) => {
  const Icon = (Object.hasOwn(ICONS, name) && ICONS[name]) || Sparkle;
  return <Icon width={18} height={18} color={color.mutedForeground} />;
};

// The last table, models and results read, per computer and on the device, so both pages paint at once and refresh quietly [D321, D98].
const kept = store<Kept>({ pk: "", table: null, groups: [], results: null, error: null });
const savedOf = (pk: string): Kept => ({ table: null, groups: [], results: null, ...cached<Omit<Kept, "pk" | "error">>(pk, "routing"), pk, error: null });
const put = (pk: string, part: Partial<Kept>) => {
  if (macNow() !== pk) return;
  const now = kept.get();
  const next = { ...(now.pk === pk ? now : savedOf(pk)), ...part };
  kept.set(next);
  keep(pk, "routing", { table: next.table, groups: next.groups, results: next.results });
};
// One change at a time, in the order made, each on the table as the computer has it then.
let chain: Promise<unknown> = Promise.resolve();

/** The table and how to change it, shared by Routing and a job's page. */
function useRouting() {
  const { run } = forMac();
  const pk = macNow();
  const all = useSyncExternalStore(kept.subscribe, kept.get);
  const now = all.pk === pk ? all : savedOf(pk);
  const [failed, setFailed] = useState<Record<string, string>>({});
  // A refused change answers with the table as it is, and why.
  const took = (reply: Record<string, any>) => {
    if (!Array.isArray(reply.jobs)) return false;
    put(pk, { table: reply as Table, error: null });
    return true;
  };
  const load = () => {
    put(pk, { error: null });
    const tableCurrent = readOrder(pk, "routing");
    const modelsCurrent = readOrder(pk, "routing-models");
    const resultsCurrent = readOrder(pk, "routing-results");
    void run(["routing"]).then((reply) => tableCurrent() && put(pk, reply.ok && Array.isArray(reply.jobs) ? { table: reply as Table } : { error: refusal(reply) }));
    void run(["models", "--all"]).then((reply) => modelsCurrent() && put(pk, reply.ok ? { groups: asGroups(reply.groups) } : { error: refusal(reply) }));
    void run(["routing", "results"]).then((reply) => resultsCurrent() && put(pk, reply.ok ? { results: reply as Results } : { error: refusal(reply) }));
  };
  /** Shows the change at once, then sends it over the computer's table as it is now; refused, the computer's table comes back with why, under `key`'s row. */
  const save = (key: string, edit: (table: Table) => Partial<Pick<Table, "jobs" | "rules" | "review">>) => {
    if (now.table) put(pk, { table: { ...now.table, ...edit(now.table) } });
    // Shown now: a read asked before it can't put the old table back.
    readOrder(pk, "routing")();
    setFailed(({ [key]: _, ...rest }) => rest);
    const current = readOrder(pk, "routing-change");
    chain = chain.then(() => {
      if (macNow() !== pk) return;
      return run(["routing"]).then((table) => {
        if (macNow() !== pk) return;
        if (!Array.isArray(table.jobs)) return void (put(pk, { error: refusal(table) }), setFailed((all) => ({ ...all, [key]: refusal(table) })));
        return signed(routingArgs(table as Table, edit(table as Table))).then((reply) => {
          if (!current()) return;
          readOrder(pk, "routing")();
          if (!took(reply)) load();
          if (!reply.ok) setFailed((all) => ({ ...all, [key]: refusal(reply) }));
        });
      });
    }).catch((error) => {
      if (macNow() !== pk) return;
      const message = String(error);
      put(pk, { error: message });
      setFailed((all) => ({ ...all, [key]: message }));
    });
  };
  const named = (agent: string, model: string) => now.groups.find((group) => group.provider === agent)?.models.find((each) => each.id === model)?.name ?? model;
  return { ...now, load, save, failed, named };
}

export function Routing({ go }: { go: (at: { page: "job"; name: string }) => void }) {
  const { table, groups, results, error, load, save, failed, named } = useRouting();
  const [editing, setEditing] = useState(false);
  useEffect(load, []);
  if (!table)
    return (
      <Page title="Routing" line={LINE} hero={HERO}>
        {error ? (
          <Section title={ROUTING_ROWS.jobs.label}>
            <Row label="Couldn't read your computer's routing" error={error}>
              <DialogButton title="Try again" variant="soft" size="sm" onPress={load} />
            </Row>
          </Section>
        ) : <Skeleton words="Reading your computer's routing…" />}
      </Page>
    );
  // Only agents that can run, as the desktop's Add rule; every effort of theirs, or one agent's.
  const ready = groups.filter((group) => !group.unavailable && group.models.length > 0);
  const effortsOf = (some: ModelGroup[]) => [...new Set(some.flatMap((group) => group.models.flatMap((model) => model.efforts)))];
  const addRule = (rule: Rule) => {
    if (table.rules.some((other) => ruleTitle(other, groups, named) === ruleTitle(rule, groups, named))) return;
    save("addRule", (now) => ({ rules: [...now.rules, rule] }));
  };
  const removeRule = (rule: Rule) => save("rules", (now) => ({ rules: now.rules.filter((each) => JSON.stringify(each) !== JSON.stringify(rule)) }));
  return (
    <Page title="Routing" line={error ?? LINE} hero={HERO} actions={error ? <DialogButton title="Try again" variant="soft" size="sm" onPress={load} /> : undefined}>
      <Section title={ROUTING_ROWS.jobs.label}>
        {table.jobs.map((job) => (
          <Pressable key={job.name} accessibilityRole="button" accessibilityLabel={job.name} onPress={() => go({ page: "job", name: job.name })} style={({ pressed }) => pressed && st.pressed}>
            <Row label={job.name} line={table.now?.[job.name]?.runs ?? (job.entries.map((entry) => named(entry.agent, entry.model)).join(" → ") || "No models yet")} icon={jobIcon(job.name)}>
              <Chevron />
            </Row>
          </Pressable>
        ))}
        <AddRow title="New job" onPress={() => go({ page: "job", name: "" })} />
      </Section>
      <Section title={ROUTING_ROWS.rules.label} aside={table.notes.rules} action={table.rules.length ? <EditButton on={editing} onPress={() => setEditing(!editing)} /> : undefined}>
        {table.rules.length === 0 ? <Row label="No rules yet" line={`${ROUTING_ROWS.rules.description}: keep them off a model, or under an effort.`} /> : null}
        {table.rules.map((rule) => {
          const title = ruleTitle(rule, groups, named);
          return <Place key={title} editing={editing} label={title} onRemove={() => removeRule(rule)} />;
        })}
        <MenuRow title="Add rule" error={failed.addRule ?? failed.rules}>
          <Menu label="Never use a model…">
            {ready.map((group) => (
              <Menu key={group.provider} label={group.label}>
                {group.models.map((model) => <UIButton key={model.id} label={model.name} onPress={() => addRule({ never: "model", agent: group.provider, model: model.id })} />)}
              </Menu>
            ))}
          </Menu>
          <Menu label="Never above an effort…">
            {[{ agent: null as string | null, label: "Every agent", efforts: effortsOf(ready) }, ...ready.map((group) => ({ agent: group.provider, label: group.label, efforts: effortsOf([group]) }))].map((scope) => (
              <Menu key={scope.label} label={scope.label}>
                {scope.efforts.map((effort) => <UIButton key={effort} label={effortLabel(effort)} onPress={() => addRule({ never: "above", effort, agent: scope.agent })} />)}
              </Menu>
            ))}
          </Menu>
        </MenuRow>
      </Section>
      <Section title={ROUTING_ROWS.review.label} aside={table.notes.review}>
        <Row label={ROUTING_ROWS.review.label} line={ROUTING_ROWS.review.description} error={failed.review}>
          <Toggle label={ROUTING_ROWS.review.label} on={table.review} onChange={(on) => save("review", () => ({ review: on }))} />
        </Row>
      </Section>
      <Section title={ROUTING_ROWS.results.label} aside={ROUTING_ROWS.results.description}>
        {!results ? <Skeleton rows={2} words="Reading your results…" /> : results.jobs.length === 0 ? <Row label="No results yet" line="They show once your agents' work is merged or dropped." /> : null}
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
    </Page>
  );
}

/** One job's page: its name and what it's for, then its models in the order it tries them; `name` "" is a new job's. */
export function RoutingJob({ name }: { name: string }) {
  const navigation = useNavigation();
  const { table, groups, error, load, save, failed, named } = useRouting();
  const [draft, setDraft] = useState<Job>(BLANK);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const { ask, sheet } = useChanges();
  useEffect(() => void (table || load()), []);
  const saved = table?.jobs.find((each) => each.name === name);
  const job = name ? saved : draft;
  const [typed, setTyped] = useState({ name: job?.name ?? "", for: job?.for ?? "" });
  // The table read after this opened, or changed from the computer: the fields show it.
  useEffect(() => void (saved && setTyped({ name: saved.name, for: saved.for })), [saved?.name, saved?.for]);
  // A rename shows the job's page under its new name.
  const open = (next: string) => navigation.setParams({ at: { page: "job", name: next } } as never);
  if (!table || !job)
    return (
      <Page title={name || "New job"}>
        {table || error ? (
          <Section>
            <Row label={table ? "This job is gone" : error!} line={table ? "It was renamed or deleted on your computer." : undefined}>
              {error ? <DialogButton title="Try again" variant="soft" size="sm" onPress={load} /> : null}
            </Row>
          </Section>
        ) : <Skeleton words="Reading your computer's routing…" />}
      </Page>
    );
  const fixed = name && Object.hasOwn(FIXED_JOBS, name) ? FIXED_JOBS[name] : undefined;
  // Images picks only from the models that make images.
  const choices = (name === IMAGES_JOB ? groups.map((group) => ({ ...group, models: group.models.filter((model) => model.draws) })) : groups).filter((group) => group.models.length > 0);
  const keyOf = (entry: { agent: string; model: string }) => `${entry.agent}/${entry.model}`;
  const setEntries = (entries: Job["entries"]) => (name ? save(`job:${name}`, (now) => ({ jobs: now.jobs.map((each) => (each.name === name ? { ...each, entries } : each)) })) : setDraft({ ...draft, entries }));
  // Name and "Use this for" save as they're left, as the desktop's; a fixed job's name stays.
  const commit = () => {
    const next = { name: fixed ? name : typed.name.trim(), for: typed.for.trim() };
    if (!name) return setDraft({ ...draft, ...next });
    if (!next.name || (next.name === saved!.name && next.for === saved!.for)) return setTyped({ name: saved!.name, for: saved!.for });
    save(`job:${name}`, (now) => ({ jobs: now.jobs.map((each) => (each.name === name ? { ...each, ...next } : each)) }));
    if (next.name !== name) open(next.name);
  };
  const add = () => {
    const next = { ...draft, name: typed.name.trim(), for: typed.for.trim() };
    save(`job:${next.name}`, (now) => ({ jobs: [...now.jobs, next] }));
    open(next.name);
  };
  const taken = new Set(job.entries.map(keyOf));
  return (
    <Page title={job.name || "New job"} scroll={!dragging} line={error ?? undefined} actions={error ? <DialogButton title="Try again" variant="soft" size="sm" onPress={load} /> : undefined}>
      <Section title="Job" aside={fixed ?? "Use this for: what your agents read to pick this job."}>
        <View style={st.rowBox}>
          <Input bare label="Name" value={typed.name} editable={!fixed} onChange={(text) => setTyped({ ...typed, name: text })} onBlur={commit} onSubmitEditing={commit} returnKeyType="done" />
        </View>
        <View style={st.rowBox}>
          <Input bare label="Use this for" value={typed.for} onChange={(text) => setTyped({ ...typed, for: text })} onBlur={commit} onSubmitEditing={commit} returnKeyType="done" error={failed[`job:${name}`]} />
        </View>
      </Section>
      <Section title="Models, tried in order" aside="The next one runs only when one is out of quota or can't run." action={job.entries.length > 1 ? <EditButton on={editing} onPress={() => setEditing(!editing)} /> : undefined}>
        {job.entries.length === 0 ? <Row label="No models yet" line="Add the model this job should try first." /> : (
        <Ordered
          editing={editing}
          count={job.entries.length}
          onDragging={setDragging}
          onMove={(from, to) => {
            const next = [...job.entries];
            next.splice(to, 0, next.splice(from, 1)[0]!);
            setEntries(next);
          }}
        >
          {job.entries.map((entry, at) => {
            const model = groups.find((group) => group.provider === entry.agent)?.models.find((each) => each.id === entry.model);
            const state = table.now?.[job.name]?.entries[keyOf(entry)];
            const swap = (next: typeof entry) => !job.entries.some((other) => other !== entry && keyOf(other) === keyOf(next)) && setEntries(job.entries.map((other) => (other === entry ? next : other)));
            return (
              <Place
                key={keyOf(entry)}
                editing={editing}
                label={named(entry.agent, entry.model)}
                line={state?.text ?? undefined}
                lead={<Text style={css.place}>{at + 1}</Text>}
                dim={state?.off}
                onRemove={() => setEntries(job.entries.filter((other) => other !== entry))}
                end={
                  <Host matchContents>
                    <Menu label={entry.effort ? effortLabel(entry.effort) : "Default"} modifiers={[tint(color.mutedForeground)]}>
                      <UISection title="Effort">
                        {[null, ...(model?.efforts ?? [])].map((effort) => <UIToggle key={effort ?? ""} label={effort ? effortLabel(effort) : "Default"} isOn={entry.effort === effort} onIsOnChange={() => swap({ ...entry, effort })} />)}
                      </UISection>
                      <Menu label="Use another model">
                        {choices.map((group) => (
                          <Menu key={group.provider} label={group.label}>
                            {group.models.map((each) => <UIToggle key={each.id} label={each.name} isOn={keyOf(entry) === `${group.provider}/${each.id}`} onIsOnChange={() => swap({ agent: group.provider, model: each.id, effort: null })} />)}
                          </Menu>
                        ))}
                      </Menu>
                      <Divider />
                      <UIButton role="destructive" onPress={() => setEntries(job.entries.filter((other) => other !== entry))}><DeskLabel title="Remove" icon="Trash" /></UIButton>
                    </Menu>
                  </Host>
                }
              />
            );
          })}
        </Ordered>
        )}
        <MenuRow title="Add model">
          {choices.map((group) => (
            <Menu key={group.provider} label={group.label}>
              {group.models.filter((each) => !taken.has(`${group.provider}/${each.id}`)).map((each) => <UIButton key={each.id} label={each.name} onPress={() => setEntries([...job.entries, { agent: group.provider, model: each.id, effort: null }])} />)}
            </Menu>
          ))}
        </MenuRow>
      </Section>
      {!name ? (
        <DialogButton title="Add job" size="lg" disabled={!typed.name.trim() || table.jobs.some((each) => each.name === typed.name.trim())} onPress={add} />
      ) : !fixed ? (
        <DialogButton
          title="Delete job"
          size="lg"
          variant="secondary-destructive"
          onPress={() => ask(`job:${name}`, { title: "Delete this job?", body: "Your agents stop giving work to it. Work already running keeps going.", shown: name, confirm: "Delete", destructive: true, args: routingArgs(table, { jobs: table.jobs.filter((each) => each.name !== name) }) }, (reply) => (Array.isArray(reply.jobs) && put(macNow(), { table: reply as Table }), navigation.goBack()))}
        />
      ) : null}
      {sheet}
    </Page>
  );
}

/** iOS's Edit / Done at the end of a section's heading. */
const EditButton = ({ on, onPress }: { on: boolean; onPress: () => void }) => <DialogButton title={on ? "Done" : "Edit"} variant="link-blue" size="inline" onPress={onPress} />;

const PlusIcon = () => <PlusGlyph width={18} height={18} color={color.link} />;

/** A row that adds: the link-blue + and its words. */
const AddRow = ({ title, onPress }: { title: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => pressed && st.pressed}>
    <Row label={title} icon={<PlusIcon />} />
  </Pressable>
);

/** A row that opens iOS's own menu of what can be added. */
const MenuRow = ({ title, error, children }: { title: string; error?: string; children: ReactNode }) => (
  <View style={st.rowBox}>
    <Host matchContents>
      <Menu label={<DeskLabel title={title} icon="Plus" />}>{children}</Menu>
    </Host>
    <ErrorLine error={error} xs />
  </View>
);

const DELETE = 92;

/**
 * One place in a list: swiped left it shows Delete, as iOS's lists; in Edit, iOS's red − before it (tapped, its Delete
 * at the end) and, inside `Ordered`, the grip after it.
 */
function Place({ label, line, lead, end, dim, editing, onRemove, grip }: { label: string; line?: string; lead?: ReactNode; end?: ReactNode; dim?: boolean; editing: boolean; onRemove: () => void; grip?: ReactNode }) {
  const [width, setWidth] = useState(0);
  const [armed, setArmed] = useState(false);
  useEffect(() => setArmed(false), [editing]);
  const remove = <DialogButton title="Delete" variant="destructive" size="sm" onPress={onRemove} />;
  const row = (
    <View style={[{ width: width || undefined }, dim && { opacity: 0.5 }]}>
      <Row
        label={label}
        line={line}
        icon={
          editing ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${label}`} hitSlop={10} onPress={() => setArmed(!armed)} style={css.minus}>
              <Minus width={14} height={14} color={color.primary} />
            </Pressable>
          ) : (
            lead
          )
        }
      >
        {editing ? (armed ? remove : grip) : end}
      </Row>
    </View>
  );
  if (editing) return row;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false} directionalLockEnabled decelerationRate="fast" snapToOffsets={[0, DELETE]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityActions={[{ name: "delete", label: "Delete" }]} onAccessibilityAction={onRemove}>
      {row}
      <View style={css.swiped}>{remove}</View>
    </ScrollView>
  );
}

/** Its `Place`s, each with a grip in Edit to drag it to another place (or VoiceOver's move up and down). */
function Ordered({ editing, count, onMove, onDragging, children }: { editing: boolean; count: number; onMove: (from: number, to: number) => void; onDragging: (on: boolean) => void; children: ReactNode[] }) {
  const [drag, setDrag] = useState<{ at: number; dy: number } | null>(null);
  const height = useRef(56);
  const latest = useRef({ onMove, onDragging, count });
  latest.current = { onMove, onDragging, count };
  const to = (at: number, dy: number) => Math.max(0, Math.min(latest.current.count - 1, at + Math.round(dy / height.current)));
  // Kept per place: a gesture's state lives in its responder, which a new one each render would lose.
  const grips = useRef(new Map<number, ReturnType<typeof PanResponder.create>>());
  const grip = (at: number) => {
    if (!grips.current.has(at)) {
      const end = (dy: number | null) => {
        setDrag(null);
        latest.current.onDragging(false);
        if (dy !== null && to(at, dy) !== at) latest.current.onMove(at, to(at, dy));
      };
      grips.current.set(at, PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => (latest.current.onDragging(true), setDrag({ at, dy: 0 })),
        onPanResponderMove: (_, gesture) => setDrag({ at, dy: gesture.dy }),
        onPanResponderRelease: (_, gesture) => end(gesture.dy),
        onPanResponderTerminate: () => end(null),
      }));
    }
    return grips.current.get(at)!.panHandlers;
  };
  const target = drag ? to(drag.at, drag.dy) : -1;
  const offset = (at: number) => (!drag ? 0 : at === drag.at ? drag.dy : drag.at < at && at <= target ? -height.current : target <= at && at < drag.at ? height.current : 0);
  return children.map((child, at) => (
    <View key={at} onLayout={at === 0 ? (e) => (height.current = e.nativeEvent.layout.height + StyleSheet.hairlineWidth) : undefined} style={[{ transform: [{ translateY: offset(at) }] }, drag?.at === at && css.lifted]}>
      {at > 0 ? <View style={st.hair} /> : null}
      {editing ? (
        cloneElement(child as ReactElement<{ grip?: ReactNode }>, { grip: (
          <View
            {...grip(at)}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Move, place ${at + 1} of ${count}`}
            accessibilityActions={[{ name: "increment", label: "Move down" }, { name: "decrement", label: "Move up" }]}
            onAccessibilityAction={(e) => {
              const next = at + (e.nativeEvent.actionName === "increment" ? 1 : -1);
              if (next >= 0 && next < count) onMove(at, next);
            }}
            hitSlop={12}
            style={css.grip}
          >
            <DragDots width={10} height={16} color={color.mutedForeground} />
          </View>
        ) })
      ) : (
        child
      )}
    </View>
  ));
}

const css = StyleSheet.create({
  place: { width: 24, textAlign: "center", fontFamily: mono, fontSize: 13, color: color.mutedForeground },
  minus: { width: 22, height: 22, borderRadius: 11, backgroundColor: color.destructive, alignItems: "center", justifyContent: "center" },
  swiped: { width: DELETE, alignItems: "center", justifyContent: "center" },
  grip: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  lifted: { zIndex: 1, backgroundColor: color.fillHover },
});
