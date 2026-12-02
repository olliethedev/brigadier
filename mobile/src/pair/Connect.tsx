import { Text, View } from "react-native";
import { REACH_WORDS } from "../../../app/shared/away";
import { Phone } from "../../../app/ui/src/icons";
import { CONNECTION_WORDS } from "../../../app/shared/words";
import { DialogButton } from "../Button";
import { Legal, Screen, st } from "../Notice";
import { color } from "../theme";

/** The first screen: pairing starts on the Mac, in Settings › Connections, the first time on its Wi-Fi [D2]; Enter code manually last, as the Mac's QR step has it. */
export function Connect({ onScan, onCode, onBack }: { onScan?: () => void; onCode?: () => void; onBack?: () => void }) {
  return (
    <Screen icon={<Phone width={56} height={56} color={color.foreground} />} title="Connect your computer">
      <View style={st.head}>
        {REACH_WORDS.phoneSteps(false).map((line, at) => (
          <Text key={line} style={st.line}>{`${at + 1}. ${line}`}</Text>
        ))}
        <Text style={st.line}>{REACH_WORDS.firstWifi(false)}</Text>
      </View>
      <View style={st.actions}>
        {onBack && <DialogButton title="Back" variant="secondary" size="lg" onPress={onBack} />}
        <DialogButton title="Scan QR code" size="lg" onPress={onScan} />
      </View>
      <View style={st.actions}>
        <DialogButton title={CONNECTION_WORDS.enterCode} variant="link-blue" size="lg" onPress={onCode} />
      </View>
      <Legal />
    </Screen>
  );
}
