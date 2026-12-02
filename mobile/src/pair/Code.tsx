import { useState } from "react";
import { StyleSheet, TextInput } from "react-native";
import { codeWords, CONNECTION_WORDS } from "../../../app/shared/words";
import { DialogButton } from "../Button";
import { Screen } from "../Notice";
import { group } from "../sheets/group";
import { color, mono, tracking } from "../theme";
import { readCode } from "./pair";

/** Enter code manually: the 16 characters the Mac shows, in the desktop's Input, typed as the Mac shows them (font-mono tracking-wider). */
export function Code({ onCode, onBack }: { onCode: (code: string) => void; onBack: () => void }) {
  const [typed, setTyped] = useState("");
  const code = readCode(typed);
  return (
    <Screen
      title={CONNECTION_WORDS.enterCode}
      line="Type the 16 characters your computer shows. Dashes and spaces don't matter."
      actions={
        <>
          <DialogButton title="Back" variant="secondary" size="lg" onPress={onBack} />
          <DialogButton title="Connect" size="lg" onPress={() => code && onCode(code)} disabled={!code} />
        </>
      }
    >
      <TextInput
        style={styles.input}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        placeholder={codeWords("XXXXXXXXXXXXXXXX")}
        placeholderTextColor={color.mutedForeground}
        onSubmitEditing={() => code && onCode(code)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  // iOS's rounded grey field, 17 pt (sheets/group.ts field). Its size alone: a line height moves a one-line field's
  // words off centre on iOS.
  input: { ...group.field, textAlign: "center", fontFamily: mono, letterSpacing: tracking.wider * 17 },
});
