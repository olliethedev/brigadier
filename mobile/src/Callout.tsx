import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { CalloutTone } from "../../app/shared/a2ui/surface";
import { Check, Info, Warning } from "../../app/ui/src/icons";
import { color, fontWeight, radius, space, text } from "./theme";

const tones = {
  info: { Icon: Info, accent: "link", fill: "fillSubtle" },
  success: { Icon: Check, accent: "success", fill: "successWash" },
  warning: { Icon: Warning, accent: "warning", fill: "warningWash" },
  error: { Icon: Warning, accent: "destructive", fill: "destructiveWash" },
} as const;

export function Callout({ title, message, tone, alert, children }: {
  title: string; message: string; tone: CalloutTone; alert?: boolean; children?: ReactNode;
}) {
  const { Icon, accent, fill } = tones[tone];
  return (
    <View accessibilityRole={alert ? "alert" : undefined} style={[styles.box, { backgroundColor: color[fill] }]}>
      <Icon width={16} height={16} color={color[accent]} />
      <View style={styles.content}>
        {title ? <Text style={styles.title}>{title}</Text> : null}
        {message ? <Text selectable style={styles.message}>{message}</Text> : null}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "flex-start", gap: space(3), padding: space(3), borderRadius: radius.image, borderColor: color.divider, borderWidth: StyleSheet.hairlineWidth },
  content: { flex: 1, gap: space(1.5) },
  title: { ...text.sm, fontWeight: fontWeight.medium, color: color.foreground },
  message: { ...text.sm, color: color.mutedForeground },
});
