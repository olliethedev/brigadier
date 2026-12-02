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
import * as Haptics from "expo-haptics";
import { Check, HandRaised, ShieldExclamation, ShieldTerminal } from "../../../app/ui/src/icons";
import { Pill } from "../compose/Pill";
import { forMac, newId } from "../compose/state";
import { MenuSheet } from "../sheets/Sheet";
import { group as g } from "../sheets/group";
import { color, opacity, touch } from "../theme";
import { refusal } from "./powers";

/** The desktop's Full Access confirm words. */
export const FULL_ACCESS = { title: FULL_ACCESS_WORDS.title, body: FULL_ACCESS_WORDS.body, shown: FULL_ACCESS_WORDS.reaches.join(" · "), confirm: FULL_ACCESS_WORDS.confirm };

/** The desktop's levels (composer/pickers.tsx), each with its icon. */
const LEVEL_ICONS = { ask: HandRaised, auto: ShieldTerminal, full: ShieldExclamation };
const LEVELS = LEVEL_WORDS.map((each) => ({ ...each, Icon: LEVEL_ICONS[each.level] }));

/** `chosen`: a new chat's pick, kept on its page and sent with its start, nothing signed meanwhile [D50]. */
export function LevelPill({ id, row, connected, chosen }: { id: string; row: LevelRow | undefined; connected: boolean; chosen?: { levels: readonly Level[]; level: Level; held: boolean; set: (level: Level) => void } }) {
  const { models } = forMac();
  const [pending, setPending] = useState<{ op: string; level: Level } | null>(null);
  const [asking, setAsking] = useState<{ op: string; level: Level } | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (pending && row?.level_op === pending.op) setPending(null);
  const levels = chosen?.levels ?? models.levelsOf(row?.levels ?? [], row?.backend, row?.model);
  const held = chosen ? chosen.held : row?.held === true;
  const value = held ? "ask" : (chosen?.level ?? pending?.level ?? row?.level ?? levels[0] ?? "ask");
  const shown = LEVELS.find((each) => each.level === value)!;
  const offered = LEVELS.filter((each) => levels.includes(each.level));
  const orange = value === "full" ? color.fullAccess : color.mutedForeground;
  const took = (asked: { op: string; level: Level }, reply: Frame) => {
    setOpen(false);
    if (reply.ok) chosen ? chosen.set(asked.level) : setPending(asked);
    else setError(refusal(reply));
  };
  const pick = (level: Level) => {
    void Haptics.selectionAsync();
    if (level === value) return setOpen(false);
    setError(null);
    const asked = { op: newId(), level };
    if (level === "full") setAsking(asked);
    else if (chosen) took(asked, { ok: true });
    else void signed(["level", id, level, "--op", asked.op]).then((reply) => took(asked, reply));
  };
  // Full access asks first, as on the desktop: over the levels' sheet while it's open, else on its own.
  const confirm = asking ? (
    <Confirm
      {...FULL_ACCESS}
      args={chosen ? [] : ["level", id, asking.level, "--op", asking.op]}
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
          <shown.Icon width={17} height={17} color={orange} />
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
                  <View style={st.icon}><each.Icon width={20} height={20} color={tone ?? color.mutedForeground} /></View>
                  <View style={st.words}>
                    <Text style={[st.name, tone && { color: tone }]}>{each.label}</Text>
                    <Text style={[g.detail, tone && { color: tone }]}>{each.detail}</Text>
                  </View>
                  {on ? <Check width={17} height={17} color={color.link} /> : null}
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
  icon: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0 },
  name: { fontSize: 17, color: color.foreground },
});
