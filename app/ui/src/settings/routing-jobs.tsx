import { type ComponentType, type ReactNode, useState } from "react";

import { Button } from "../components/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/collapsible";
import type { ModelGroup } from "../components/composer/model-picker";
import { cx } from "../components/cx";
import { ErrorLine } from "../components/error-line";
import { TooltipIconButton } from "../components/icon-button";
import { Input } from "../components/input";
import { RowText, SettingsCard } from "../components/settings-card";
import { Bolt, ChevronRight, Code, Globe, type IconProps, ImageSquare, MagnifyingGlassSearch, Nodes, Pencil, Plus, ShieldExclamation, Sparkle } from "../icons";
import { SettingsSection } from "./parts";
import { type Job, type Now, ROUTING_ROWS } from "./routing";
import { OrderList } from "./routing-order";

/** The job reviews run on: it can't be renamed or deleted (spec §2). */
export const REVIEW_JOB = "Review";
/** The job image work runs on: only models that make images, never renamed or deleted [D298]. */
const IMAGES_JOB = "Images";
/** The default jobs besides Review and Images, as Rust seeds them: each keeps its name too. */
const DEFAULT_JOBS = ["Write code", "Look into the codebase", "Research the web", "Plan and orchestrate", "Quick actions"];
/** Why a fixed job keeps its name. */
const FIXED: Readonly<Record<string, string>> = {
  ...Object.fromEntries(DEFAULT_JOBS.map((name) => [name, "This is one of the default jobs, so it can't be renamed or deleted."])),
  [REVIEW_JOB]: "Adversarial review runs on this job by its name, so it can't be renamed or deleted.",
  [IMAGES_JOB]: "Image work runs on this job by its name, so it can't be renamed or deleted. Only models that make images can be added.",
};

/** A seed job keeps its icon by its name; any other job has the plain one [D392 P2]. */
const ICONS: Readonly<Record<string, ComponentType<IconProps>>> = {
  "Write code": Code,
  "Look into the codebase": MagnifyingGlassSearch,
  "Research the web": Globe,
  "Plan and orchestrate": Nodes,
  "Quick actions": Bolt,
  [REVIEW_JOB]: ShieldExclamation,
  [IMAGES_JOB]: ImageSquare,
};

const BLANK: Job = { name: "", for: "", entries: [] };

/**
 * Jobs: one card, each job a block: its header, then its editor when open and its order, which the header folds; all
 * start folded [D383, D425, D321]. New job adds a block with its editor; Rust's refusals show in the editor [D388 Q14].
 */
export function Jobs({
  jobs,
  now,
  groups,
  failed,
  editing,
  draft,
  onEditing,
  onDraft,
  onSave,
}: {
  jobs: Job[];
  now?: Now;
  groups: ModelGroup[];
  failed: string | null;
  editing: string | null;
  draft: Job | null;
  onEditing: (job: string | null) => void;
  onDraft: (job: Job | null) => void;
  onSave: (jobs: Job[]) => Promise<boolean>;
}) {
  // A refused rename's typed job, kept in its editor beside Rust's words while they show [U1].
  const [refused, setRefused] = useState<{ from: string; typed: Job } | null>(null);
  // Images picks only from the models that make images.
  const drawing = groups.map((group) => ({ ...group, models: group.models.filter((model) => model.draws) })).filter((group) => group.models.length > 0);
  const put = (name: string, next: Job) => onSave(jobs.map((job) => (job.name === name ? next : job)));
  const add = (job: Job) => {
    onDraft(null);
    void onSave([...jobs, job]).then((ok) => ok || onDraft(job));
  };
  return (
    <SettingsSection
      title={ROUTING_ROWS.jobs.label}
      description={ROUTING_ROWS.jobs.description}
      setting={ROUTING_ROWS.jobs.label}
      actions={
        <Button
          variant="soft"
          size="sm"
          data-slot="new-job"
          onClick={() => {
            onEditing(null);
            onDraft(BLANK);
          }}
        >
          <Plus aria-hidden />
          New job
        </Button>
      }
    >
      <SettingsCard inset data-slot="jobs">
        {jobs.map((job) => {
          const open = editing === job.name;
          return (
            <JobBlock
              key={job.name}
              job={job}
              setting={job.name === IMAGES_JOB ? ROUTING_ROWS.images.label : undefined}
              runs={now?.[job.name]?.runs}
              editing={open}
              onEdit={() => {
                onDraft(null);
                onEditing(open ? null : job.name);
              }}
            >
              {open && (
                <JobEditor
                  job={job}
                  typed={failed && refused?.from === job.name ? refused.typed : job}
                  error={failed}
                  onCommit={(next) => {
                    if (next.name !== job.name) onEditing(next.name);
                    void put(job.name, next).then((ok) => {
                      if (ok) return;
                      setRefused({ from: job.name, typed: next });
                      onEditing(job.name);
                    });
                  }}
                  actions={
                    !Object.hasOwn(FIXED, job.name) && (
                      <Button
                        variant="soft-destructive"
                        size="sm"
                        onClick={() => {
                          onEditing(null);
                          void onSave(jobs.filter((other) => other !== job));
                        }}
                      >
                        Delete job
                      </Button>
                    )
                  }
                />
              )}
              <OrderList title={job.name} order={job.entries} states={now?.[job.name]?.entries} groups={job.name === IMAGES_JOB ? drawing : groups} onSave={(entries) => void put(job.name, { ...job, entries })} />
            </JobBlock>
          );
        })}
        {draft && (
          <div data-slot="job" className="flex flex-col">
            <JobHead job={draft} />
            <JobEditor
              job={draft}
              error={failed}
              onType={onDraft}
              onCommit={add}
              actions={
                <>
                  <Button variant="soft" size="sm" type="submit">
                    Add job
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => onDraft(null)}>
                    Cancel
                  </Button>
                </>
              }
            />
            <OrderList title={draft.name} order={draft.entries} groups={groups} onSave={(entries) => onDraft({ ...draft, entries })} />
          </div>
        )}
      </SettingsCard>
    </SettingsSection>
  );
}

/** A job's header: its icon, name and line, and what it `runs` now; with `open`, it folds the block's body and its chevron shows which way. */
function JobHead({ job, runs, open, children }: { job: Job; runs?: string; open?: boolean; children?: ReactNode }) {
  const Icon = (Object.hasOwn(ICONS, job.name) && ICONS[job.name]) || Sparkle;
  const words = (
    <>
      <Icon aria-hidden className="size-4 shrink-0 text-quiet-foreground" />
      <RowText title={job.name || "New job"} line={job.for} />
      {runs && <span className="max-w-1/2 text-end text-xs text-muted-foreground">{runs}</span>}
    </>
  );
  return (
    <div data-slot="job-head" className="flex items-center gap-3.5 py-3.5">
      {open === undefined ? (
        <span className="flex min-w-0 flex-1 items-center gap-3.5">{words}</span>
      ) : (
        <CollapsibleTrigger className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-control text-start focus-visible:focus-ring">
          {words}
          <ChevronRight aria-hidden className={cx("size-icon-sm shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
        </CollapsibleTrigger>
      )}
      {children}
    </div>
  );
}

/** A job in the card: its header folds its editor and order. An open editor keeps it unfolded; folding closes it [D425]. */
function JobBlock({ job, setting, runs, editing, onEdit, children }: { job: Job; setting?: string; runs?: string; editing: boolean; onEdit: () => void; children: ReactNode }) {
  // A rename draws it afresh under its new name, still editing: it stays unfolded.
  const [shown, setShown] = useState(editing);
  const open = shown || editing;
  const fold = (next: boolean) => {
    setShown(next);
    if (!next && editing) onEdit();
  };
  return (
    <Collapsible open={open} onOpenChange={fold} data-slot="job" data-setting={setting} className="flex flex-col">
      <JobHead job={job} runs={runs} open={open}>
        <TooltipIconButton
          tooltip="Edit job"
          aria-label={`Edit ${job.name}`}
          aria-expanded={editing}
          onClick={() => {
            setShown(true);
            onEdit();
          }}
          className="shrink-0 text-muted-foreground"
        >
          <Pencil />
        </TooltipIconButton>
      </JobHead>
      <CollapsibleContent className="flex flex-col">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The editor, in the block over its order: Name and "Use this for", nothing else [D384, D387]. A field saves as it's
 * left or on Enter (`onCommit`); a new job's on Add job or Enter. A default job's name can't change, and says why.
 * `typed` opens it on what was typed, not yet saved.
 */
function JobEditor({
  job,
  typed: first = job,
  error,
  onType,
  onCommit,
  actions,
}: {
  job: Job;
  typed?: Job;
  error: string | null;
  onType?: (job: Job) => void;
  onCommit: (job: Job) => void;
  actions: ReactNode;
}) {
  const [typed, setTyped] = useState(first);
  const type = (next: Job) => {
    setTyped(next);
    onType?.(next);
  };
  // Only the two fields over the job as it is now: its order may have changed since this opened. What it opened on, a
  // refused rename, isn't sent again as it's left, so the user can still leave it for another editor; typed back to the
  // job as saved, it is, so the refusal goes.
  const changed = (from: Job) => typed.name !== from.name || typed.for !== from.for;
  const commit = () => (onType || changed(first)) && onCommit({ ...job, name: typed.name, for: typed.for });
  const fixed = !onType && Object.hasOwn(FIXED, job.name) ? FIXED[job.name] : undefined;
  const leave = onType ? undefined : commit;
  return (
    <form
      data-slot="job-editor"
      className="flex flex-col gap-2 ps-7.5 pb-3"
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <label className="flex flex-col gap-2">
        <span className="text-label text-quiet-foreground">Name</span>
        <Input value={typed.name} readOnly={Boolean(fixed)} onValueChange={(name) => type({ ...typed, name })} onBlur={leave} />
      </label>
      {fixed && <p className="text-xs text-quiet-foreground">{fixed}</p>}
      <label className="flex flex-col gap-2 pt-2">
        <span className="text-label text-quiet-foreground">Use this for · what your agents read to pick it</span>
        <Input value={typed.for} onValueChange={(line) => type({ ...typed, for: line })} onBlur={leave} />
      </label>
      <ErrorLine error={error} />
      {/* A job's own editor saves as it's left, with no Save to draw: Enter needs a submit button to submit a form. */}
      {!onType && <button type="submit" hidden />}
      {actions && <div className="flex items-center gap-2 pt-2">{actions}</div>}
      <p className="pt-4 text-label text-quiet-foreground">Models, tried in order · the next runs only when one is out of quota or can't run</p>
    </form>
  );
}
