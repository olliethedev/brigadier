import { bringTab, giveTabToChat, takeBackTab } from "../browser/give";
import { useDriverNames } from "../browser/tab-icon";
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "../components/menu";
import { ArrowRight, Plus, Undo } from "../icons";
import { HOME_DRAFT } from "../session/draft";
import { type Tab, useTabs } from "./tab-store";

/** Tabs and chips slide to new places as Chrome's, by a drag or a key: 200ms, its EASE_OUT, 1-(1-t)² (--ease-session-tab; tween.cc). */
export const SLIDE = { duration: 200, easing: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)", idle: true };

/**
 * A browser tab's menu items for agents' groups [mockup-rebuild D12 D17]: Add tab to group, listing the live groups
 * with no New group, as only agents start one, and Remove from group, which takes it back. One in no group can still
 * be given to the session's own agent, Brigadier to the user, whichever CLI it runs [D775 D778].
 */
export function TabGroupItems({ owner, tab }: { owner: string; tab: Tab }) {
  const { groups } = useTabs(owner);
  const others = Object.keys(groups).filter((driver) => driver !== tab.driver);
  const names = useDriverNames(others);
  if (tab.kind !== "browser" || owner.startsWith(HOME_DRAFT)) return null;
  return (
    <>
      {others.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Plus />
            Add tab to group
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {others.map((driver, at) => (
              <DropdownMenuItem key={driver} onClick={() => bringTab(owner, tab.id, driver)}>
                <span aria-hidden data-group-color={groups[driver]!.color} className="tab-group-swatch" />
                {names[at]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {tab.driver ? (
        <DropdownMenuItem onClick={() => takeBackTab(owner, tab.id)}>
          <Undo />
          Remove from group
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem onClick={() => giveTabToChat(owner, tab.id)}>
          <ArrowRight />
          Give to Brigadier
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
    </>
  );
}
