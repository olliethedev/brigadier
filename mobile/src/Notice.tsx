import type { ReactNode } from "react";
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { DialogButton } from "./Button";
import { isMac, type Problem } from "./pair/pair";
import { macWord } from "../../app/shared/files";
import { color, fontWeight, space, text } from "./theme";

/** What went wrong, in words for the computer `mac` says it is: a Mac unless its `hello` said otherwise [D146]. */
export const problems = (mac = isMac()): Record<Problem, { title: string; body: string }> => {
  const M = macWord(mac);
  return {
    expired: { title: "This code can't be used", body: `It has expired or was already used. On your ${M}, choose Add again for a new one.` },
    reused: {
      title: "Pairing stopped",
      body: `This code was used again, so your ${M} stopped pairing to keep it safe. On your ${M}, choose Add again for a new one.`,
    },
    denied: { title: `Your ${M} didn't allow this iPhone`, body: `If that was a mistake, choose Add on your ${M} and pair again.` },
    unreachable: {
      title: `Can't reach your ${M}`,
      body: `Check that your ${M} is on with Brigadier open. On the same Wi-Fi, Brigadier needs the local network (Settings › Brigadier); away from it, your ${M} needs Away from home on (Settings › Connections).`,
    },
    noOffer: {
      title: `No ${M} is waiting for a code`,
      body: `On your ${M}, open Brigadier › Settings › Connections, choose Connect a phone, then Enter code manually. The first time, be on the same Wi-Fi as your ${M}.`,
    },
    wrongCode: { title: "That code didn't match", body: `Check the 16 characters your ${M} shows and try again.` },
    notPaired: {
      title: `Your ${M} doesn't know this iPhone any more`,
      body: `Its access may have been revoked. Forget this ${M} and pair again.`,
    },
    localNetwork: {
      title: "Brigadier can't use the local network",
      body: "Allow it in Settings › Privacy & Security › Local Network, then try again.",
    },
    updatePhone: { title: "Update Brigadier on this iPhone", body: `Your ${M} runs a newer Brigadier than this app. Install the latest build from TestFlight.` },
    updateMac: { title: `Update Brigadier on your ${M}`, body: `This app is newer than your ${M}'s Brigadier. Update Brigadier on your ${M}, then try again.` },
    lost: { title: "The connection was lost", body: "Try again in a moment." },
    keychain: { title: `Can't read your saved ${M}s`, body: "The iPhone's Keychain didn't answer. Try again; if it keeps happening, restart the iPhone." },
    badQr: { title: "That isn't a Brigadier code", body: `Scan the code in Brigadier › Settings › Connections on your ${M}.` },
  };
};
// The screens read the computer signed in to.
export const PROBLEMS = new Proxy({} as Record<Problem, { title: string; body: string }>, { get: (_, problem) => problems()[problem as Problem] });

/**
 * A pairing step as the whole screen: the desktop's Add dialog (settings/connections.tsx) without its card, as the
 * screen is the dialog: an icon, its Head, what the step shows, then its buttons, centred and 20 apart (gap-5 p-6
 * text-center). A field in it stays above the keyboard; at a Larger Text size it scrolls, clear of the status bar, and its
 * buttons wrap.
 */
export function Screen({ icon, title, line, children, actions }: { icon?: ReactNode; title: string; line?: string; children?: ReactNode; /** The dialog's buttons, secondary first. */ actions?: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={st.fill}>
      <ScrollView contentContainerStyle={st.page} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
        {icon ? <View style={st.icon}>{icon}</View> : null}
        <View style={st.head}>
          <Text accessibilityRole="header" style={st.title}>{title}</Text>
          {line ? <Text style={st.line}>{line}</Text> : null}
        </View>
        {children}
        {actions ? <View style={st.actions}>{actions}</View> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The site's Privacy policy and Terms, opened in Safari (App Review 5.1.1(i) asks for the first inside the app). */
export function Legal() {
  return (
    <View style={st.legal}>
      {[["Privacy policy", "https://brigadier.sh/privacy"], ["Terms", "https://brigadier.sh/terms"]].map(([words, url]) => (
        <Pressable key={url} accessibilityRole="link" hitSlop={space(3)} onPress={() => void Linking.openURL(url)}>
          <Text style={st.faint}>{words}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A whole-screen message with one way on. */
export function Notice({ icon, title, body, action, onPress }: { icon?: ReactNode; title: string; body: string; action: string; onPress: () => void }) {
  return <Screen icon={icon} title={title} line={body} actions={<DialogButton title={action} onPress={onPress} />} />;
}

export const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.background },
  page: { flexGrow: 1, justifyContent: "center", gap: space(5), padding: space(6), backgroundColor: color.background },
  icon: { alignSelf: "center" },
  // Head as iOS's own setup screens [D4]: a 28 pt bold title over 17 pt grey words, 8 apart.
  head: { gap: space(2) },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "700", color: color.foreground, textAlign: "center" },
  line: { fontSize: 17, lineHeight: 22, color: color.mutedForeground, textAlign: "center" },
  // A warning over what the step shows (text-label text-warning).
  warning: { ...text.label, color: color.warning, textAlign: "center" },
  // Faint as the chat list's Samples link, at the Enter code link's text-xs, side by side.
  legal: { flexDirection: "row", justifyContent: "center", gap: space(4) },
  faint: { ...text.xs, color: color.faintForeground },
  // Full-width capsules stacked, the main one (given last) on top, as iOS's setup screens have them.
  actions: { flexDirection: "column-reverse", alignSelf: "stretch", gap: space(3) },
});
