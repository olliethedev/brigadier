// Native menus live here so a future Android implementation can keep the callers and their actions.
import { Button as UIButton, Divider, Menu, Toggle } from "@expo/ui/swift-ui";
import { DeskLabel } from "./desk";
import type { Choice } from "./lists/actions";

export { Button, ContextMenu, Divider, Host, Image, Menu, RNHostView, Section, Toggle } from "@expo/ui/swift-ui";
export { accessibilityLabel, aspectRatio, buttonStyle, controlSize, disabled, foregroundStyle, frame, resizable, tint } from "@expo/ui/swift-ui/modifiers";

/** A held row's menu in iOS's own: its actions, a line over each `cut`, a submenu for each `sub`. */
export const menuOf = (choices: Choice[]) =>
  choices.flatMap((each) => [
    ...(each.cut ? [<Divider key={`cut:${each.label}`} />] : []),
    each.sub ? (
      <Menu key={each.label} label={<DeskLabel title={each.label} icon={each.icon} />}>{menuOf(each.sub)}</Menu>
    ) : each.on !== undefined ? (
      <Toggle key={each.label} label={each.label} isOn={each.on} onIsOnChange={each.run} />
    ) : (
      <UIButton key={each.label} role={each.destructive ? "destructive" : "default"} onPress={each.run} ><DeskLabel title={each.label} icon={each.icon} /></UIButton>
    ),
  ]);

