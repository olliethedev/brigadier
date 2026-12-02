import { useState } from "react";
import { codeWords, CONNECTION_WORDS } from "../../../app/shared/words";
import { DialogButton } from "../Button";
import { Input } from "../kit";
import { Screen } from "../Notice";
import { mono, tracking } from "../theme";
import { readCode } from "./pair";

/** Enter code manually: the 16 characters the Mac shows, in the kit's Input, centred. */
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
      <Input
        label="Code"
        value={typed}
        onChange={setTyped}
        textAlign="center"
        textStyle={{ fontFamily: mono, letterSpacing: tracking.wider * 17 }}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        placeholder={codeWords("XXXXXXXXXXXXXXXX")}
        onSubmitEditing={() => code && onCode(code)}
      />
    </Screen>
  );
}
