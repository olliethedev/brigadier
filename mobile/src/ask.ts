// Native action sheets and text prompts: Android can replace this file without changing the callers.
import { ActionSheetIOS, Alert } from "react-native";

type Options = { message?: string; destructiveButtonIndex?: number; disabledButtonIndices?: number[]; selected?: number };

/** The option's original index, or null on Cancel. */
export function choose(title: string | undefined, options: string[], { selected, ...details }: Options = {}): Promise<number | null> {
  return new Promise((resolve) => ActionSheetIOS.showActionSheetWithOptions({
    ...details,
    title,
    options: [...options.map((label, at) => at === selected ? `✓ ${label}` : label), "Cancel"],
    cancelButtonIndex: options.length,
  }, (at) => resolve(at === options.length ? null : at)));
}

/** The entered text (including empty), or null on Cancel; keep each prompt's existing words and button order. */
export function askText(title: string, initial?: string, { message, confirm }: { message?: string; confirm?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    const cancel = { text: "Cancel", style: "cancel" as const, onPress: () => resolve(null) };
    const accept = { text: confirm ?? "OK", onPress: (value = "") => resolve(value) };
    Alert.prompt(title, message, confirm ? [cancel, accept] : [accept, cancel], "plain-text", initial);
  });
}
