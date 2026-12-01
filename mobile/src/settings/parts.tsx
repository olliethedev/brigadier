// The parts the phone's Settings pages are built from, the desktop's (settings/parts.tsx SettingsPage and
// SettingsSection, components/settings-card.tsx, settings-row.tsx) in iOS's own Settings look: a page's large title and
// line, inset-grouped sections (a grey heading over a rounded group of rows, a grey footer under it), a row's label and
// line with its control at the end. A choice shows its value in grey and opens the phone's menu from the bottom; a change
// is signed with no prompt, through `<Confirm>` first only where the desktop asks.
import { Children, Fragment, type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from "react-native";
import { SymbolView } from "expo-symbols";
import type { Frame } from "../../../app/shared/client";
import { type Limit, usageTone } from "../../../app/shared/accounts";
import { signed } from "../act/act";
import { Confirm } from "../act/Confirm";
import type { Power } from "../powers/powers";
import { refusal } from "../powers/powers";
import { MenuItem, MenuLabel, MenuSheet } from "../sheets/Sheet";
import { color, mono, opacity, space, text } from "../theme";
import { ErrorLine } from "../thread/rows/parts";

export function Page({ title, line, actions, children }: { title: string; line?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <ScrollView style={st.page} contentContainerStyle={st.column} keyboardShouldPersistTaps="handled">
      <View style={st.header}>
        <View style={st.headText}>
          <Text accessibilityRole="header" style={st.title}>{title}</Text>
          {line ? <Text style={st.pageLine}>{line}</Text> : null}
        </View>
        {actions}
      </View>
      {children}
    </ScrollView>
  );
}

/** A heading over a group of rows, hairlines between; `aside`: the desktop's words beside the heading, here its footer. */
export function Section({ title, aside, children }: { title?: string; aside?: string; children: ReactNode }) {
  return (
    <View style={st.section}>
      {title ? <Text accessibilityRole="header" style={st.sectionTitle}>{title}</Text> : null}
      <View style={st.card}>
        {Children.toArray(children).map((child, at) => (
          <Fragment key={at}>
            {at > 0 && <View style={st.hair} />}
            {child}
          </Fragment>
        ))}
      </View>
      {aside ? <Text style={st.footer}>{aside}</Text> : null}
    </View>
  );
}

/** A drill-in row's mark at its end. */
export const Chevron = () => <SymbolView name="chevron.right" size={14} weight="semibold" tintColor={color.faintForeground} />;

/** One row: its label over its line (and what its last change failed with), its control at the end. */
export function Row({ label, line, error, children, below }: { label: string; line?: string | null; error?: string | null; children?: ReactNode; below?: ReactNode }) {
  // The words' share grows with the text size, so a large one puts the control under them.
  const words = { minWidth: `${Math.min(100, 45 * useWindowDimensions().fontScale)}%` } as const;
  return (
    <View style={st.rowBox}>
      <View style={st.row}>
        <View style={[st.rowText, words]}>
          <Text style={st.rowTitle}>{label}</Text>
          {line ? <Text style={st.rowLine}>{line}</Text> : null}
          <ErrorLine error={error} xs />
        </View>
        {children}
      </View>
      {below}
    </View>
  );
}

/** The desktop's Switch: its value is the Mac's until a change of it lands. */
export const Toggle = ({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) => (
  <Switch accessibilityLabel={label} value={on} disabled={disabled} onValueChange={onChange} trackColor={{ true: color.toggleOn, false: color.fillHover }} ios_backgroundColor={color.fillHover} thumbColor={color.foreground} style={disabled && { opacity: opacity.switchDisabled }} />
);

/** The desktop's Select: the value's label as a button, its choices in the phone's menu, the picked one checked. */
export function Choice<V extends string>({ label, value, options, disabled, onChange }: { label: string; value: V; options: readonly { value: V; label: string; hint?: string }[]; disabled?: boolean; onChange: (value: V) => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<V | null>(null);
  const now = options.find((each) => each.value === value);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${now?.label ?? value}`} accessibilityState={{ disabled }} disabled={disabled} hitSlop={12} onPress={() => setOpen(true)} style={({ pressed }) => [st.value, (pressed || disabled) && { opacity: opacity.disabled }]}>
        <Text style={st.valueText} numberOfLines={1}>{now?.label ?? value}</Text>
        <SymbolView name="chevron.up.chevron.down" size={12} weight="semibold" tintColor={color.mutedForeground} />
      </Pressable>
      <MenuSheet visible={open} onClose={() => setOpen(false)} onDismiss={() => picked !== null && (onChange(picked), setPicked(null))}>
        <MenuLabel>{label}</MenuLabel>
        {options.map((each) => (
          <MenuItem key={each.value} icon={each.value === value ? <SymbolView name="checkmark" size={15} weight="semibold" tintColor={color.link} /> : <View />} title={each.label} hint={each.hint} onPress={() => (setOpen(false), each.value !== value && setPicked(each.value))} />
        ))}
      </MenuSheet>
    </>
  );
}

/**
 * A page's changes: `ask` signs one (after its sheet, if it has `confirm`); taken, `onDone` gets the Mac's reply, else
 * the row that asked keeps why under it (`failed[key]`).
 */
export function useChanges() {
  const [asked, setAsked] = useState<{ key: string; power: Power; onDone?: (reply: Frame) => void } | null>(null);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const took = (key: string, reply: Frame, onDone?: (reply: Frame) => void) =>
    reply.ok ? onDone?.(reply) : setFailed((all) => ({ ...all, [key]: refusal(reply) }));
  const ask = (key: string, power: Power, onDone?: (reply: Frame) => void) => {
    setFailed(({ [key]: _, ...rest }) => rest);
    if (power.confirm) setAsked({ key, power, onDone });
    else void signed(power.args).then((reply) => took(key, reply, onDone));
  };
  const sheet = asked && (
    <Confirm
      {...asked.power}
      onDone={(reply) => {
        setAsked(null);
        if (reply) took(asked.key, reply, asked.onDone);
      }}
    />
  );
  return { ask, failed, sheet };
}

/** A limit's figure: its name, the share used, in the desktop's tone. */
export const UsageText = ({ limit, suffix = "" }: { limit: Limit; suffix?: string }) => (
  <Text style={[st.rowLine, { color: { destructive: color.destructive, warning: color.warning, normal: color.mutedForeground }[usageTone(limit.used)] }]}>
    {`${limit.name}${suffix} · ${limit.used}% used`}
  </Text>
);

export const st = StyleSheet.create({
  // iOS's inset-grouped list on black: a large title, groups rounded 12 and 16 in, 17 pt rows at least 44 tall.
  page: { flex: 1, backgroundColor: "#000" },
  column: { paddingHorizontal: 16, paddingBottom: space(12), gap: 28 },
  header: { flexDirection: "row", alignItems: "center", gap: space(4), paddingTop: space(1), paddingHorizontal: 4 },
  headText: { flex: 1, gap: space(1) },
  title: { fontSize: 34, fontWeight: "700", color: color.foreground },
  pageLine: { fontSize: 15, color: color.mutedForeground },
  section: { gap: 7 },
  sectionTitle: { fontSize: 13, color: color.mutedForeground, textTransform: "uppercase", paddingHorizontal: 16 },
  footer: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16 },
  card: { borderRadius: 12, backgroundColor: color.composer, overflow: "hidden" },
  hair: { marginLeft: 16, height: StyleSheet.hairlineWidth, backgroundColor: color.divider },
  rowBox: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 11, gap: space(2) },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space(3) },
  rowText: { flexGrow: 1, flexShrink: 1, flexBasis: "40%", gap: 2 },
  rowTitle: { fontSize: 17, color: color.foreground },
  rowLine: { fontSize: 13, color: color.mutedForeground },
  value: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  valueText: { fontSize: 17, color: color.mutedForeground, flexShrink: 1 },
  pressed: { backgroundColor: color.fill },
  mono: { ...text.xs, color: color.mutedForeground, fontFamily: mono },
  link: { fontSize: 17, color: color.link },
});
