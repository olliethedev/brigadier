// The phone's checked browser verbs reach the same guest as the agent's hands.
import { tabsOf, tabsRead } from "../shell/tab-store";
import { agentPage } from "./layer";
import { browserPage, openPage } from "./pages";

export async function screenCall(owner: string, op: Record<string, any>, take: (tab: string) => void): Promise<object> {
  await tabsRead(owner);
  const tab = tabsOf(owner).tabs.find((tab) => tab.id === op.tab && tab.kind === "browser" && !tab.id.startsWith("phone-"));
  if (!tab) throw new Error("This tab closed.");
  if (!browserPage(tab.id)) {
    if (op.op !== "screen_watch") throw new Error("This live view ended.");
    await openPage(owner, tab.id, tab.target || "about:blank", { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
  }
  if (op.op === "screen_take") {
    take(tab.id);
    return { ok: true };
  }
  const { guest } = agentPage(tab.id);
  if (op.op === "screen_input") {
    if (tab.driver) throw new Error("Take over this tab first.");
    return await window.brigadierShell.agent({ call: "screenInput", guest, op }) as object;
  }
  const answer = await window.brigadierShell.agent({ call: "screen", guest, op }) as object;
  if (op.op === "screen_stop" && !tab.driver) await window.brigadierShell.agent({ call: "release", guest });
  return answer;
}
