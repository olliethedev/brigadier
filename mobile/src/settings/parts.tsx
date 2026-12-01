// The parts the phone's Settings pages are built from, the desktop's (settings/parts.tsx SettingsPage and
// SettingsSection, components/settings-card.tsx, settings-row.tsx, as Connections on the phone draws its Macs): a page's
// title and line, a section's heading over its card, a row's label and line with its control at the end. A choice opens
// the phone's menu from the bottom; a change is signed with no prompt, through `<Confirm>` first only where the desktop asks.
import { Children, Fragment, type ReactNode, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from "react-native";
import type { Frame } from "../../../app/shared/client";
import { type Limit, usageTone } from "../../../app/shared/accounts";
import { Check } from "../../../app/ui/src/icons";
import { signed } from "../act/act";
import { Confirm } from "../act/Confirm";
import { DialogButton } from "../Button";
import type { Power } from "../powers/powers";
import { refusal } from "../powers/powers";
import { MenuItem, MenuLabel, MenuSheet } from "../sheets/Sheet";
import { color, fontWeight, mono, opacity, radius, space, text } from "../theme";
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

/** A heading over a card of rows, hairlines between; `aside`: the desktop's words beside the heading, here under it. */
export function Section({ title, aside, children }: { title?: string; aside?: string; children: ReactNode }) {
  return (
    <View style={st.section}>
      {title ? <Text style={st.sectionTitle}>{title}</Text> : null}
      {aside ? <Text style={st.rowLine}>{aside}</Text> : null}
      <View style={st.card}>
        {Children.toArray(children).map((child, at) => (
          <Fragment key={at}>
            {at > 0 && <View style={st.hair} />}
            {child}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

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
      <DialogButton title={now?.label ?? value} variant="soft" size="sm" disabled={disabled} onPress={() => setOpen(true)} />
      <MenuSheet visible={open} onClose={() => setOpen(false)} onDismiss={() => picked !== null && (onChange(picked), setPicked(null))}>
        <MenuLabel>{label}</MenuLabel>
        {options.map((each) => (
          <MenuItem key={each.value} icon={each.value === value ? <Check className="size-icon-md text-foreground" /> : <View />} title={each.label} hint={each.hint} onPress={() => (setOpen(false), each.value !== value && setPicked(each.value))} />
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
  // SettingsPage: px-5, its header py-3 gap-4, its title text-page-title medium, its sections gap-10 below; pb-12.
  page: { flex: 1, backgroundColor: color.background },
  column: { paddingHorizontal: space(5), paddingBottom: space(12), gap: space(8) },
  header: { flexDirection: "row", alignItems: "flex-start", gap: space(4), paddingVertical: space(3) },
  headText: { flex: 1, gap: space(1) },
  title: { ...text.pageTitle, fontWeight: fontWeight.medium, color: color.foreground },
  pageLine: { ...text.sm, color: color.quietForeground },
  section: { gap: space(2) },
  sectionTitle: { ...text.sm, fontWeight: fontWeight.medium, color: color.foreground, paddingHorizontal: space(1) },
  // SettingsCard: rounded-settings, border-divider, bg-card; its rows' hairlines 16 in.
  card: { borderRadius: radius.settings, borderWidth: 1, borderColor: color.divider, backgroundColor: color.card, overflow: "hidden" },
  hair: { marginHorizontal: space(4), height: 1, backgroundColor: color.divider },
  rowBox: { paddingHorizontal: space(4), paddingVertical: space(3), gap: space(2) },
  // SettingsRow: items-center gap-6; its text text-label medium over text-xs quiet.
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space(3) },
  rowText: { flexGrow: 1, flexShrink: 1, flexBasis: "40%", gap: space(0.5) },
  rowTitle: { ...text.label, fontWeight: fontWeight.medium, color: color.foreground },
  rowLine: { ...text.xs, color: color.quietForeground },
  mono: { ...text.xs, color: color.mutedForeground, fontFamily: mono },
  link: { ...text.xs, color: color.link },
});
