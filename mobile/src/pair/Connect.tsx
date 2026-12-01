import { Text, View } from "react-native";
import { REACH_WORDS } from "../../../app/shared/away";
import { CONNECTION_WORDS } from "../../../app/shared/words";
import { DialogButton } from "../Button";
import { Legal, Screen, st } from "../Notice";

/** The first screen: pairing starts on the Mac, in Settings › Connections, the first time on its Wi-Fi [D2]; Enter code manually last, as the Mac's QR step has it. */
export function Connect({ onScan, onCode, onBack }: { onScan?: () => void; onCode?: () => void; onBack?: () => void }) {
  return (
    <Screen title="Connect your Mac">
      <View style={st.head}>
        {REACH_WORDS.phoneSteps().map((line, at) => (
          <Text key={line} style={st.line}>{`${at + 1}. ${line}`}</Text>
        ))}
        <Text style={st.line}>{REACH_WORDS.firstWifi()}</Text>
      </View>
      <View style={st.actions}>
        {onBack && <DialogButton title="Back" variant="secondary" onPress={onBack} />}
        <DialogButton title="Scan QR code" onPress={onScan} />
      </View>
      <View style={st.actions}>
        <DialogButton title={CONNECTION_WORDS.enterCode} variant="link-blue" size="inline" onPress={onCode} />
      </View>
      <Legal />
    </Screen>
  );
}
