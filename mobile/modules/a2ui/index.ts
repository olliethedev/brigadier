import { requireNativeViewManager } from "expo-modules-core";
import type { ViewProps } from "react-native";

export const A2UIView = requireNativeViewManager<ViewProps & {
  input: string;
  onHeight: (event: { nativeEvent: { height: number } }) => void;
  onAction: (event: { nativeEvent: { action: unknown } }) => void;
  onDraft: (event: { nativeEvent: { draft: unknown } }) => void;
  onLink: (event: { nativeEvent: { url: string } }) => void;
  onError: () => void;
}>("BrigadierA2UI");
