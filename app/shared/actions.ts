// Workflow runs and job logs as Rust sends them to the desktop and phone.
export type RunState = "success" | "failure" | "cancelled" | "skipped" | "action_required" | "neutral" | "running" | "queued";
export type Run = {
  id: number;
  title: string;
  workflow: string;
  number: number;
  attempt: number;
  event: string;
  actor: string | null;
  branch: string | null;
  sha: string;
  commit: string | null;
  pr: number | null;
  state: RunState;
  createdAtMs: number | null;
  startedAtMs: number | null;
  durationMs: number | null;
  url: string;
};
export type Workflow = { id: number; name: string; path: string };
export type Found = {
  query: string;
  okAt: number | null;
  error: string | null;
  total: number | null;
  runs: Run[];
};
export type Step = {
  number: number;
  name: string;
  state: RunState;
  startedAtMs: number | null;
  completedAtMs: number | null;
};
export type Job = {
  id: number;
  name: string;
  state: RunState;
  startedAtMs: number | null;
  completedAtMs: number | null;
  steps: Step[];
};
export type Annotation = {
  job: string;
  level: "failure" | "warning" | "notice" | null;
  title: string | null;
  message: string;
  path: string | null;
  line: number | null;
};
export type RunRead = {
  run: Run;
  jobs: Job[];
  annotations: Annotation[];
  okAt: number | null;
  error: string | null;
};
export type LogLine = {
  text: string;
  kind?: "error" | "warning" | "notice" | "command" | "debug";
  group?: LogLine[];
};

