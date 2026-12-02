// The parts the phone's Settings pages are built from, the desktop's (settings/parts.tsx SettingsPage and
// SettingsSection, components/settings-card.tsx, settings-row.tsx) in iOS's own Settings look: the page's title in the
// sheet's bar, inset-grouped sections (a bold heading over a rounded group of rows, a grey footer under it), a row's
// label and line with its control at the end. A choice is iOS's own menu picker; a switch the kit's, as buttons are
// [D77]; a change is signed with no prompt, through `<Confirm>` first only where the desktop asks.
import { Children, createContext, Fragment, type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";
import { Button as UIButton, Host, Picker, Text as UIText } from "@expo/ui/swift-ui";
import { buttonBorderShape, buttonStyle, controlSize, disabled as off, labelStyle, labelsHidden, pickerStyle, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { DialogButton } from "../Button";
import { Switch } from "../kit";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { ChevronRight } from "../../../app/ui/src/icons";
import type { Frame } from "../../../app/shared/client";
import { type Limit, usageTone } from "../../../app/shared/accounts";
import { signed } from "../act/act";
import { Confirm } from "../act/Confirm";
import type { Power } from "../powers/powers";
import { refusal } from "../powers/powers";
import { color, mono, space, text } from "../theme";
import { ErrorLine } from "../thread/rows/parts";
import { DeskLabel } from "../desk";

// iOS's own sheet buttons, not the nav bar's [D85].
const ROUND = [labelStyle("iconOnly"), buttonStyle("glass"), buttonBorderShape("circle"), controlSize("regular")];

/** iOS 26's bar over a sheet: a round glass Back (when there is one) and Close, the title centred between, floating over
 * the page, whose rows scroll on under it and fade out [phone-polish D31]. */
export function SheetBar({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
  return (
    <View style={st.bar}>
      <View style={st.barSide}>
        {onBack && (
          <Host matchContents>
            <UIButton onPress={onBack} modifiers={ROUND}><DeskLabel title="Back" icon="ChevronLeft" /></UIButton>
          </Host>
        )}
      </View>
      <Text accessibilityRole="header" style={st.barTitle} numberOfLines={1}>{title}</Text>
      <View style={[st.barSide, { alignItems: "flex-end" }]}>
        <Host matchContents>
          <UIButton onPress={onClose} modifiers={ROUND}><DeskLabel title="Close" icon="X" /></UIButton>
        </Host>
      </View>
    </View>
  );
}

/** Where a page puts its title: the sheet's bar, centred, as iOS's Settings has it. */
export const PageTitle = createContext<(title: string) => void>(() => {});
/** A page pushed under the stack's own bar (Settings), not in a sheet under `SheetBar` [phone-polish D44]. */
export const Pushed = createContext(false);

export function Page({ title, line, actions, children }: { title: string; line?: string; actions?: ReactNode; children: ReactNode }) {
  const top = useSafeAreaInsets().top;
  const setTitle = useContext(PageTitle);
  const pushed = useContext(Pushed);
  useLayoutEffect(() => setTitle(title), [setTitle, title]);
  // Rows scrolled past the foot fade out there, as if going off the sheet [phone-polish D29]; at the top they scroll on
  // under the floating bar, which they start just under, with no band [D52 D77].
  const [below, setBelow] = useState(false);
  const size = useRef({ y: 0, box: 0, content: 0 });
  const measure = (part: Partial<typeof size.current>) => {
    const m = Object.assign(size.current, part);
    setBelow(m.y + m.box < m.content - 1);
  };
  return (
    <View style={st.page}>
    <ScrollView style={st.page} contentInsetAdjustmentBehavior="never" contentContainerStyle={[st.column, pushed && { paddingTop: top + 52 }]} keyboardShouldPersistTaps="handled" scrollEventThrottle={32} onScroll={(e) => measure({ y: e.nativeEvent.contentOffset.y })} onLayout={(e) => measure({ box: e.nativeEvent.layout.height })} onContentSizeChange={(_, content) => measure({ content })}>
      {line || actions ? (
        <View style={st.header}>
          <Text style={st.pageLine}>{line}</Text>
          {actions}
        </View>
      ) : null}
      {children}
    </ScrollView>
    {below ? <Fade at="bottom" /> : null}
    </View>
  );
}

/** The sheet's colour fading to clear over the rows at one edge. */
const Fade = ({ at, size = 32 }: { at: "top" | "bottom"; size?: number }) => (
  <Svg pointerEvents="none" width="100%" height={size} style={[StyleSheet.absoluteFill, at === "top" ? { bottom: undefined } : { top: undefined }]}>
    <Defs>
      <LinearGradient id={at} x1="0" y1={at === "top" ? "0" : "1"} x2="0" y2={at === "top" ? "1" : "0"}>
        <Stop offset="0" stopColor={color.background} stopOpacity={1} />
        {/* Near solid behind the floating bar, then clear. */}
        <Stop offset="0.6" stopColor={color.background} stopOpacity={0.95} />
        <Stop offset="1" stopColor={color.background} stopOpacity={0} />
      </LinearGradient>
    </Defs>
    <Rect width="100%" height="100%" fill={`url(#${at})`} />
  </Svg>
);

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
export const Chevron = () => <ChevronRight width={14} height={14} color={color.faintForeground} />;

/** One row: its label over its line (and what its last change failed with), its control at the end. */
/** `icon`: iOS Settings' tile before the words, the desktop's icon on a colour [D52]. */
export function Row({ label, line, error, icon, children, below }: { label: string; line?: string | null; error?: string | null; icon?: ReactNode; children?: ReactNode; below?: ReactNode }) {
  // The words' share grows with the text size, so a large one puts the control under them.
  const words = { minWidth: `${Math.min(100, 45 * useWindowDimensions().fontScale)}%` } as const;
  return (
    <View style={st.rowBox}>
      <View style={st.row}>
        {icon}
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

/** The desktop's Switch (the kit's): its value is the Mac's until a change of it lands. */
export const Toggle = Switch;

/** The desktop's Select as iOS's own menu picker: the value and its ⌃⌄, the choices in the system menu, the picked one checked; `segmented`, iOS's segments [D77]. */
export function Choice<V extends string>({ label, value, options, disabled, segmented, onChange }: { label: string; value: V; options: readonly { value: V; label: string; hint?: string }[]; disabled?: boolean; segmented?: boolean; onChange: (value: V) => void }) {
  return (
    <Host matchContents={!segmented} style={segmented ? { height: 32 } : undefined}>
      <Picker<string> label={label} selection={value} onSelectionChange={(picked) => picked !== value && onChange(picked as V)} modifiers={[pickerStyle(segmented ? "segmented" : "menu"), labelsHidden(), tint(color.mutedForeground), off(Boolean(disabled))]}>
        {options.map((each) => <UIText key={each.value} modifiers={[tag(each.value)]}>{each.label}</UIText>)}
      </Picker>
    </Host>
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

/** The floating bar's height: the page's rows start under it. */
const BAR = 72;

export const st = StyleSheet.create({
  // iOS 26's inset-grouped sheet: groups rounded 26 and 16 in, bold headings over them, 17 pt rows at least 52 tall.
  page: { flex: 1, backgroundColor: color.background },
  bar: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 1, flexDirection: "row", alignItems: "center", height: BAR, paddingHorizontal: 16, paddingTop: 8 },
  barSide: { width: 56 },
  barTitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600", color: color.foreground },
  column: { paddingHorizontal: 16, paddingTop: BAR + 16, paddingBottom: space(12), gap: space(8) },
  header: { flexDirection: "row", alignItems: "center", gap: space(4), paddingHorizontal: 20 },
  pageLine: { flex: 1, fontSize: 15, color: color.mutedForeground },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "700", color: color.foreground, paddingHorizontal: 4, marginBottom: -12 },
  tile: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  bigTile: { width: 52, height: 52, borderRadius: 26 },
  // iOS 26's inset-grouped list: groups rounded 26 and 16 in, no border, bold headings over them, 17 pt rows at least 52 tall [D52 D77].
  section: { gap: 8 },
  sectionTitle: { fontSize: 17, fontWeight: "700", color: color.foreground, paddingHorizontal: 16 },
  footer: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16 },
  card: { borderRadius: 26, backgroundColor: color.card, overflow: "hidden" },
  hair: { marginLeft: 16, height: StyleSheet.hairlineWidth, backgroundColor: color.divider },
  rowBox: { minHeight: 52, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 11, gap: space(2) },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space(3) },
  rowText: { flexGrow: 1, flexShrink: 1, flexBasis: "40%", gap: 2 },
  rowTitle: { fontSize: 17, color: color.foreground },
  rowLine: { fontSize: 13, color: color.mutedForeground },
  pressed: { backgroundColor: color.fill },
  mono: { ...text.xs, color: color.mutedForeground, fontFamily: mono },
  link: { fontSize: 17, color: color.link },
});

/** A saved text value, kept locally while editing; Save sends only the user's explicit change. */
export function TextSetting({ label, value, line, error, multiline, draft, secure, onSave }: { label: string; value: string; line?: string; error?: string; multiline?: boolean; draft?: boolean; secure?: boolean; onSave: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <Row label={label} line={line} error={error} below={<View style={{ gap: space(2) }}>
    <TextInput accessibilityLabel={label} value={draft ? value : typed ?? value} onChangeText={draft ? onSave : setTyped} multiline={multiline} secureTextEntry={secure} autoCapitalize="none" autoCorrect={false} style={{ color: color.foreground, fontSize: 17, paddingVertical: 8, minHeight: multiline ? 100 : 44, textAlignVertical: "top" }} />
    {!draft && typed !== null && typed !== value ? <DialogButton title="Save" size="sm" onPress={() => { onSave(typed); setTyped(null); }} /> : null}
  </View>} />;
}
