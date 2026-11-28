// A project's settings, the words both apps say of them: the desktop's (projects/settings.tsx) and the phone's
// (mobile/src/settings/Projects.tsx) [D103].
import type { Project } from "./rows";

export const PROJECT_WORDS = {
  name: { label: "Name", line: "What the sidebar calls it" },
  trust: { label: "Trust this folder", line: "Agents work here, asking only as your permission level says; off, every session here asks first" },
  branchPrefix: { label: "Branch prefix", line: "Starts each new session's branch name; leave it empty for none", none: "No prefix", default: "brigadier/" },
  github: { label: "GitHub account" },
} as const;

/** What a project's GitHub account is for, and whether a login can see it: as Rust last read its repositories. */
export function githubWords(github: Project["github"], checking: boolean) {
  // A folder's several repositories are seen together; one is in a single repository's words.
  const several = github?.of && github.of.length > 1 ? `all ${github.of.length} repositories` : null;
  const on = github?.host ? ` on ${github.host}` : "";
  const sees = (known: boolean | null) => (known === null ? (checking ? "Checking…" : undefined) : `${known ? "Can" : "Can't"} see ${several ? several + on : "this repository"}`);
  const used = `${several ? `Pull requests and sessions in ${several}` : "Its pull requests and sessions"}${on} use it`;
  return { sees, line: github?.ssh ? `${used}; pushes over SSH use your SSH key` : used };
}
