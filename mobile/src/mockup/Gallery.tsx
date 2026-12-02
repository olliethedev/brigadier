// A mockup's Gallery on the phone (desktop mockup/gallery.tsx): every round, newest first, each a row of cards swiped
// across; earlier rounds are reached here, not by a menu [mockup-rebuild D82]. A card is Brigadier's picture of the
// variant, or what it waits on, with its letter, name, state and one-line difference; a tap opens it in Single.
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { count, drawn, type Mockup, type MockupNote, over, pictureOf, roundLabel, shown, stateWord, type Variant } from "../../../app/shared/mockup";
import { Spinner, X } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { Spin } from "../compose/motion";
import { color, fontWeight, radius, space, text } from "../theme";
import { ASPECT, Picture } from "./Frame";

type Round = Mockup["rounds"][number];

/** What a card, or its round, may do now; the sheet decides it as Rust allows (desktop CardRules). */
export type Rules = {
  picked: (round: number) => { letter: string; built: boolean } | null;
  stopped: boolean;
  /** Its ✕: the newest round's, before a pick. */
  closable: (round: number, v: Variant) => boolean;
  pins: (round: number) => readonly MockupNote[];
  /** Its worker can be asked about this round's variants: Ask again, Ask for. */
  asks: (round: number) => boolean;
  fixing: (round: number) => boolean;
  onAgain: (round: number, letter: string) => void;
  onAsk?: ((round: number, letter: string) => void) | undefined;
  onClose: (round: number, v: Variant) => void;
};

function Card({ v, round, rules, width, onOpen }: { v: Variant; round: number; rules: Rules; width: number; onOpen: () => void }) {
  const picture = pictureOf(v);
  const picked = rules.picked(round);
  const word = stateWord(v, picked, rules.stopped);
  const pins = rules.pins(round).filter((pin) => pin.variant === v.letter).length;
  const face = { width, height: width * ASPECT };
  let inner;
  if (v.state === "failed") {
    inner = (
      <View style={[face, st.wait, { backgroundColor: color.destructiveWash }]}>
        <Text style={[st.small, { color: color.destructive, fontWeight: fontWeight.semibold }]}>{v.letter} failed Brigadier’s check</Text>
        {v.checked?.errors[0] ? <Text style={st.code} numberOfLines={3}>{v.checked.errors[0]}</Text> : null}
        {rules.fixing(round) && !over(v) ? <Text style={st.small}>Its worker is fixing it…</Text> : rules.asks(round) ? <DialogButton title="Ask again" variant="secondary" size="sm" onPress={() => rules.onAgain(round, v.letter)} /> : null}
      </View>
    );
  } else if (picture && (drawn(v) || v.dismissed || picked)) {
    inner = <View style={[face, { opacity: word === "Dismissed" ? 0.5 : 1 }]} pointerEvents="none"><Picture shot={picture} label={`${v.letter}, Brigadier’s picture`} style={face} /></View>;
  } else {
    const ask = !drawn(v) && !v.pending && v.state !== "drawing" && rules.asks(round) && rules.onAsk;
    inner = (
      <View style={[face, st.wait]}>
        {v.state === "drawing" ? <Spin><Spinner width={16} height={16} color={color.mutedForeground} /></Spin> : null}
        <Text style={st.small}>{v.pending ? `Checking ${v.letter}…` : v.state === "drawing" ? `Drawing ${v.letter}…` : ask ? `${v.letter} wasn’t drawn` : rules.stopped ? "Stopped" : "Waits its turn"}</Text>
        {ask ? <DialogButton title={`Ask for ${v.letter}`} variant="secondary" size="sm" onPress={() => rules.onAsk?.(round, v.letter)} /> : null}
      </View>
    );
  }
  const opens = drawn(v) || (v.dismissed && Boolean(picture));
  return (
    <View style={{ width, gap: space(2) }}>
      <View style={st.face}>
        {opens ? <Pressable accessibilityRole="button" accessibilityLabel={`Open ${v.letter} in Single`} onPress={onOpen}>{inner}</Pressable> : inner}
        {rules.closable(round, v) ? (
          <Pressable accessibilityRole="button" accessibilityLabel={drawn(v) || v.state === "failed" ? `Dismiss ${v.letter}` : `Stop drawing ${v.letter}`} hitSlop={space(2)} onPress={() => rules.onClose(round, v)} style={st.close}>
            <X width={14} height={14} color={color.foreground} />
          </Pressable>
        ) : null}
      </View>
      <View style={st.line}>
        <Text style={st.letter}>{v.letter}</Text>
        <Text style={st.name} numberOfLines={1}>{v.name}</Text>
        <Text style={[st.small, { color: word === "Failed" ? color.destructive : word.startsWith("Picked") ? color.success : color.mutedForeground }]}>{pins ? `${word} · ${count(pins)}` : word}</Text>
      </View>
      {v.why ? <Text style={st.small} numberOfLines={1}>{v.why}</Text> : null}
    </View>
  );
}

export function Gallery({ rounds, rules, onOpen }: { rounds: readonly Round[]; rules: Rules; onOpen: (round: number, letter: string) => void }) {
  const { width } = useWindowDimensions();
  const card = Math.min(width * 0.72, 340);
  return (
    <View style={{ gap: space(6) }}>
      {rounds.map((round, at) => ({ round, at })).reverse().map(({ round, at }) => (
        <View key={at} style={{ gap: space(2.5) }}>
          <Text accessibilityRole="header" style={st.heading}>{roundLabel(rounds, at)}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.row} snapToInterval={card + space(3)} decelerationRate="fast">
            {round.variants.filter(shown).map((v) => <Card key={v.letter} v={v} round={at} rules={rules} width={card} onOpen={() => onOpen(at, v.letter)} />)}
          </ScrollView>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  heading: { ...text.sm, fontWeight: fontWeight.semibold, color: color.foreground, paddingHorizontal: space(4) },
  row: { gap: space(3), paddingHorizontal: space(4) },
  face: { borderRadius: radius.control, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: color.border },
  wait: { alignItems: "center", justifyContent: "center", gap: space(2), padding: space(3), backgroundColor: color.fillSubtle },
  close: { position: "absolute", top: space(1.5), right: space(1.5), width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: color.popover },
  line: { flexDirection: "row", alignItems: "center", gap: space(1.5) },
  letter: { ...text.sm, fontWeight: fontWeight.semibold, color: color.foreground },
  name: { ...text.sm, flex: 1, color: color.foreground },
  small: { ...text.xs, color: color.mutedForeground, textAlign: "center" },
  code: { ...text.xs, fontFamily: "Menlo", color: color.mutedForeground, textAlign: "center" },
});
