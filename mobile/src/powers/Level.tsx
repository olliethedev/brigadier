// The session's permission pill, as the desktop's session/level.tsx and composer/pickers.tsx: its icon and label,
// orange on Full access; its menu from the bottom asking how the agent's actions should be approved, each level with
// its icon and line and a check on the one in use, Ask alone where the folder isn't trusted. Each change is signed with
// no prompt (power `level`); Full access asks first, in the desktop's confirm words.
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { FULL_ACCESS_WORDS, LEVEL_MENU, LEVEL_WORDS, type LevelRow, type PermissionLevel as Level } from "../../../app/shared/session/composer";
import type { Frame } from "../../../app/shared/client";
import { signed } from "../act/act";
import { Confirm } from "../act/Confirm";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import type { SFSymbol } from "sf-symbols-typescript";
import { Pill } from "../compose/Pill";
import { forMac, newId } from "../compose/state";
import { MenuSheet } from "../sheets/Sheet";
import { group as g } from "../sheets/group";
import { color, opacity, touch } from "../theme";
import { refusal } from "./powers";

/** The desktop's Full Access confirm words. */
export const FULL_ACCESS = { title: FULL_ACCESS_WORDS.title, body: FULL_ACCESS_WORDS.body, shown: FULL_ACCESS_WORDS.reaches.join(" · "), confirm: FULL_ACCESS_WORDS.confirm };

/** The desktop's levels (composer/pickers.tsx), each with its SF Symbol. */
const LEVEL_ICONS: Record<Level, SFSymbol> = { ask: "hand.raised", auto: "checkmark.shield", full: "exclamationmark.shield" };
const LEVELS = LEVEL_WORDS.map((each) => ({ ...each, icon: LEVEL_ICONS[each.level] }));

export function LevelPill({ id, row, connected }: { id: string; row: LevelRow | undefined; connected: boolean }) {
  const { models } = forMac();
  const [pending, setPending] = useState<{ op: string; level: Level } | null>(null);
  const [asking, setAsking] = useState<{ op: string; level: Level } | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (pending && row?.level_op === pending.op) setPending(null);
  const levels = models.levelsOf(row?.levels ?? [], row?.backend, row?.model);
  const held = row?.held === true;
  const value = held ? "ask" : (pending?.level ?? row?.level ?? levels[0] ?? "ask");
  const shown = LEVELS.find((each) => each.level === value)!;
  const offered = LEVELS.filter((each) => levels.includes(each.level));
  const orange = value === "full" ? color.fullAccess : color.mutedForeground;
  const took = (asked: { op: string; level: Level }, reply: Frame) => {
    setOpen(false);
    if (reply.ok) setPending(asked);
    else setError(refusal(reply));
  };
  const pick = (level: Level) => {
    void Haptics.selectionAsync();
    if (level === value) return setOpen(false);
    setError(null);
    const asked = { op: newId(), level };
    if (level === "full") setAsking(asked);
    else void signed(["level", id, level, "--op", asked.op]).then((reply) => took(asked, reply));
  };
  // Full access asks first, as on the desktop: over the levels' sheet while it's open, else on its own.
  const confirm = asking ? (
    <Confirm
      {...FULL_ACCESS}
      args={["level", id, asking.level, "--op", asking.op]}
      onDone={(reply) => {
        setAsking(null);
        if (reply) took(asking, reply);
      }}
    />
  ) : null;
  return (
    <>
      {/* An agent with no levels runs as its CLI always has: no pill, though a sheet already open stays. */}
      {levels.length > 0 ? (
        <Pill label={`Permission level: ${shown.label}`} open={open} disabled={!connected} onPress={() => setOpen(true)} style={{ maxWidth: 160 }}>
          <SymbolView name={shown.icon} size={17} tintColor={orange} />
          {/* Its name only once it isn't the usual one: the icon says the rest, VoiceOver reads it all. */}
          {value === "full" ? <Text style={[st.pillText, { color: orange }]} numberOfLines={1}>{shown.label}</Text> : null}
        </Pill>
      ) : null}
      {(error ?? row?.level_refused) ? <Text style={st.error} numberOfLines={2}>{error ?? row?.level_refused}</Text> : null}
      {open ? (
        <MenuSheet onClose={() => setOpen(false)}>
          <Text style={st.question}>{LEVEL_MENU.question}</Text>
          {held ? <Text style={st.untrusted}>{LEVEL_MENU.untrusted}</Text> : null}
          <View style={g.card}>
            {offered.map((each) => {
              const on = each.level === value;
              const disabled = held && each.level !== "ask";
              const tone = each.level === "full" ? color.fullAccess : undefined;
              return (
                <Pressable key={each.level} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={() => pick(each.level)} style={({ pressed }) => [st.row, pressed && { backgroundColor: color.fillHover }, disabled && { opacity: opacity.disabled }]}>
                  <SymbolView name={each.icon} size={20} tintColor={tone ?? color.mutedForeground} style={st.icon} />
                  <View style={st.words}>
                    <Text style={[st.name, tone && { color: tone }]}>{each.label}</Text>
                    <Text style={[g.detail, tone && { color: tone }]}>{each.detail}</Text>
                  </View>
                  {on ? <SymbolView name="checkmark" size={17} weight="semibold" tintColor={color.link} /> : null}
                </Pressable>
              );
            })}
          </View>
          {confirm}
        </MenuSheet>
      ) : (
        confirm
      )}
    </>
  );
}

// iOS's grouped list under a 13 pt grey question: each level a finger tall or more, its line grey, a blue check at its end.
const st = StyleSheet.create({
  pillText: { fontSize: 15, flexShrink: 1 },
  error: { fontSize: 13, color: color.destructive, flexShrink: 1 },
  question: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16, paddingBottom: 8 },
  untrusted: { fontSize: 13, color: color.mutedForeground, paddingHorizontal: 16, paddingBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: touch, paddingHorizontal: 16, paddingVertical: 10 },
  icon: { width: 24, height: 24 },
  words: { flex: 1, minWidth: 0 },
  name: { fontSize: 17, color: color.foreground },
});
