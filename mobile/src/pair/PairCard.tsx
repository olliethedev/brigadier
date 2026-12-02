import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { checkWords } from "../../../app/shared/words";
import { Globe, Warning, X } from "../../../app/ui/src/icons";
import type { Mac } from "../../modules/link";
import { DialogButton } from "../Button";
import { Glass } from "../Glass";
import { PROBLEMS } from "../Notice";
import { color, mono } from "../theme";
import { Art, useEdges } from "./art";
import type { Problem } from "./pair";

/** What a pairing card shows: setting up, the 6 digits till the computer's Allow, paired, or what went wrong. */
export type Card = { at: "finishing"; check?: string } | { at: "connected"; mac: Mac } | { at: "problem"; problem: Problem };

/** Each problem's one way on [D105]: again as it was, a new scan, the code again, iOS Settings, or just OK. */
export type Fix = "again" | "scan" | "code" | "settings" | "ok";
const FIX: Record<Problem, Fix> = {
  unreachable: "again", lost: "again", expired: "scan", reused: "scan", denied: "scan", noOffer: "scan", badQr: "scan",
  wrongCode: "code", localNetwork: "settings", updatePhone: "ok", updateMac: "ok", notPaired: "ok", keychain: "ok",
};
const FIX_WORDS: Record<Fix, string> = { again: "Try again", scan: "Scan again", code: "Try again", settings: "Open Settings", ok: "OK" };

/**
 * Pairing's card at the bottom, over the scanner or the code, as iOS's own pairing cards (AirPods, Apple TV): the steps
 * after a code was read, each in the same glass card [D105 D112]. `onFix`: a problem's way on; `onChat`: Connected's.
 */
export function PairCard({ card, onClose, onFix, onHelp, onChat }: { card: Card; onClose: () => void; onFix: (fix: Fix) => void; onHelp: () => void; onChat: () => void }) {
  const { bottom } = useEdges();
  const fix = card.at === "problem" ? FIX[card.problem] : null;
  return (
    // The step under it takes no touches: its Back can't leave a pairing that is still under way.
    <View style={[s.wrap, { paddingBottom: Math.max(bottom - 8, 8) }]}>
      <Glass style={s.card}>
        <Pressable accessibilityRole="button" accessibilityLabel={card.at === "finishing" ? "Cancel" : "Close"} hitSlop={8} onPress={onClose} style={s.x}>
          <X width={14} height={14} color={color.mutedForeground} />
        </Pressable>
        {card.at === "finishing" && !card.check && (
          <View style={s.busy}><ActivityIndicator color={color.foreground} /><Text style={s.line}>Connecting securely…</Text></View>
        )}
        {card.at === "finishing" && card.check && (
          <>
            <View style={s.art}><Art width={200} /></View>
            <Text accessibilityRole="header" style={s.title}>Allow it on your computer</Text>
            <Text style={s.line}>Your computer asks if this iPhone may connect. Check it shows the same code.</Text>
            <Text style={s.digits} accessibilityLabel={card.check.split("").join(" ")}>{checkWords(card.check)}</Text>
            <View style={s.waiting}><ActivityIndicator size="small" color={color.mutedForeground} /><Text style={s.line}>Waiting for Allow…</Text></View>
          </>
        )}
        {card.at === "connected" && (
          <>
            <View style={s.art}><Art mode="ok" width={200} /></View>
            <Text accessibilityRole="header" style={s.title}>Connected</Text>
            <Text style={s.line}>{`${card.mac.name} is on this iPhone. From now on Brigadier finds it by itself.`}</Text>
            {/* No relay on that computer yet: it's reached at home only till Away from home is on there. */}
            {!card.mac.relay && (
              <View style={s.note}>
                <Globe width={20} height={20} color={color.foreground} />
                <View style={{ flex: 1 }}>
                  <Text style={s.noteTitle}>Only at home for now</Text>
                  <Text style={s.noteLine}>To use it anywhere, click Turn on away from home on your computer.</Text>
                </View>
              </View>
            )}
            <View style={s.actions}><DialogButton title="Start a chat" size="lg" onPress={onChat} /></View>
          </>
        )}
        {card.at === "problem" && fix && (
          <>
            <View style={s.art}><Warning width={44} height={44} color={color.warning} /></View>
            <Text accessibilityRole="header" style={s.title}>{PROBLEMS[card.problem].title}</Text>
            <Text style={s.line}>{PROBLEMS[card.problem].body}</Text>
            <View style={s.actions}>
              <DialogButton title={FIX_WORDS[fix]} size="lg" onPress={() => (fix === "settings" ? void Linking.openSettings() : onFix(fix))} />
              <DialogButton title="What else can I check?" variant="link-blue" size="lg" onPress={onHelp} />
            </View>
          </>
        )}
      </Glass>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end", paddingHorizontal: 8, zIndex: 3 },
  card: { borderRadius: 40, paddingHorizontal: 22, paddingTop: 26, paddingBottom: 22, alignItems: "center", gap: 8, overflow: "hidden" },
  x: { position: "absolute", right: 16, top: 16, width: 34, height: 34, borderRadius: 17, backgroundColor: color.fillHover, alignItems: "center", justifyContent: "center", zIndex: 1 },
  art: { marginTop: 4, marginBottom: 4 },
  busy: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 20 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "700", color: color.foreground, textAlign: "center", paddingHorizontal: 28 },
  line: { fontSize: 16, lineHeight: 21, color: color.mutedForeground, textAlign: "center" },
  digits: { fontFamily: mono, fontSize: 40, fontWeight: "600", letterSpacing: 6, color: color.foreground, marginTop: 8 },
  waiting: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  note: { flexDirection: "row", gap: 12, alignSelf: "stretch", padding: 16, marginTop: 12, borderRadius: 22, backgroundColor: color.fillSubtle },
  noteTitle: { fontSize: 16, lineHeight: 21, color: color.foreground },
  noteLine: { fontSize: 14, lineHeight: 19, color: color.mutedForeground, marginTop: 2 },
  actions: { alignSelf: "stretch", gap: 4, marginTop: 10 },
});
