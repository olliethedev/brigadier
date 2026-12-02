// The phone's loader [phone-polish D39]: the Brigadier mark on black where the launch screen leaves off, moving gently
// until the list has something to show; small beside "Connecting…" while a computer comes back. Two looks: Breathe
// (the mark swells and fades a little) and Ring (a thin arc turns around it). In a debug build a tap on the big one
// switches them. With Reduce Motion on, it stays still.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { store } from "../../app/shared/store";
import { BrigadierMark } from "../../app/ui/src/onboarding/mark";
import { color } from "./theme";

export const loaderLook = store<"breathe" | "ring">("breathe");

function useStill() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const changed = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => changed.remove();
  }, []);
  return still;
}

/** The mark, moving in the picked look; `size` its side. */
export function Mark({ size }: { size: number }) {
  const look = useSyncExternalStore(loaderLook.subscribe, loaderLook.get);
  const still = useStill();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    t.setValue(0);
    const loop = look === "ring"
      ? Animated.loop(Animated.timing(t, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }))
      : Animated.loop(Animated.sequence([Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), Animated.timing(t, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [look, still]);
  const ring = size * 1.6;
  const mark = <BrigadierMark width={size} height={size} color={color.foreground} />;
  if (look === "breathe")
    return <Animated.View style={{ opacity: still ? 1 : t.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }), transform: [{ scale: still ? 1 : t.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.04] }) }] }}>{mark}</Animated.View>;
  return (
    <View style={{ width: ring, height: ring, alignItems: "center", justifyContent: "center" }}>
      {mark}
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}>
        <Svg width={ring} height={ring}>
          {/* A quarter of a thin circle, faint, as iOS's own spinners are calm. */}
          <Circle cx={ring / 2} cy={ring / 2} r={ring / 2 - 2} stroke={color.mutedForeground} strokeWidth={2} strokeLinecap="round" fill="none" strokeDasharray={`${(Math.PI * (ring - 4)) / 4} ${Math.PI * (ring - 4)}`} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** The big loader, filling what it is in: the mark, and what it waits for under it. */
export function Loader({ words }: { words?: string }) {
  const shown = useRef(new Animated.Value(0)).current;
  useEffect(() => Animated.timing(shown, { toValue: 1, duration: 250, useNativeDriver: true }).start(), []);
  return (
    <Animated.View accessibilityRole="progressbar" accessibilityLabel={words ?? "Loading"} style={[st.fill, { opacity: shown }]}>
      <Pressable disabled={!__DEV__} onPress={() => loaderLook.set(loaderLook.get() === "breathe" ? "ring" : "breathe")} style={st.markBox}>
        <Mark size={56} />
      </Pressable>
      <Text style={st.words}>{words ?? " "}</Text>
    </Animated.View>
  );
}

/** The small one, beside its words, while a computer comes back. */
export const Connecting = ({ words }: { words: string }) => (
  <View style={st.small}>
    <Mark size={14} />
    <Text style={st.smallWords}>{words}</Text>
  </View>
);

const st = StyleSheet.create({
  // No fill of its own: the black the launch screen and the list share shows through.
  fill: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20 },
  markBox: { height: 100, alignItems: "center", justifyContent: "center" },
  words: { fontSize: 15, color: color.mutedForeground },
  small: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 6 },
  smallWords: { fontSize: 13, color: color.mutedForeground },
});
