// A session's pull requests, as the desktop's panel and the phone both name them [D143, D160, D168, D202].
import { macWord } from "./files";

/** A PR's state as GitHub says it, wherever a PR shows [D202]: never Ready for one waiting on review. */
export const STATE_WORDS: Record<"open" | "draft" | "merged" | "closed", string> = { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" };

/** A PR named by a pasted link or `owner/name#n`, as its ref; null for anything else [D160]. */
export function pastedRef(text: string): string | null {
  const t = text.trim();
  const url = /^(?:https?:\/\/)?([^/\s]+)\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/.exec(t);
  if (url) return `${url[1]}/${url[2]}/${url[3]}#${url[4]}`;
  const short = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(t);
  return short ? `github.com/${short[1]}/${short[2]}#${short[3]}` : null;
}

/** The words of Create PR and Attach pull request [D168, D169]. */
export const PR_WORDS = {
  title: "Pull requests",
  none: "No pull requests for this chat yet.",
  create: "Create PR",
  createDraft: "Create draft PR",
  attach: "Attach pull request",
  attachHint: "Paste a pull request link, owner/name#n or #n.",
  detach: "Detach from this chat",
  newBranch: "New branch",
  commit: "Commit and push local changes",
  titleField: "Title",
  message: "Message",
  // The phone sends its text as written: the Mac's message writer would change it after the signature.
  messageHint: "Description",
  noBase: (mac = true) => `Brigadier couldn't name the branch this lands into. Create it on your ${macWord(mac)}.`,
  onBase: (mac = true) => `This chat is on the branch it would land into. Create it on your ${macWord(mac)}, with a new branch.`,
  merged: "Merged PRs",
  hideMerged: "Hide merged PRs",
  ask: "Create this pull request on GitHub?",
  askBody: "It publishes the branch and the pull request to GitHub as shown.",
};
