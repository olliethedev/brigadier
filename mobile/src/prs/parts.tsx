// The phone's PR controls use the same card, field and button kit as its other sheets.
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { Frame } from "../../../app/shared/client";
import { DialogButton } from "../Button";
import { color, space } from "../theme";
import { group } from "../sheets/group";
import { st } from "../sheets/Sheet";

export type Act = (verb: string, ...rest: string[]) => Promise<boolean>;
export type Read = (args: string[]) => Promise<Frame>;

export function Action({ title, disabled, onPress }: { title: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={{ minHeight: 44, justifyContent: "center", opacity: disabled ? 0.5 : 1 }}><Text style={st.link}>{title}</Text></Pressable>;
}

export function Field({ label, value, onChange, multiline = false, disabled }: { label: string; value: string; onChange: (text: string) => void; multiline?: boolean; disabled?: boolean }) {
  return <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={color.placeholder} style={[group.field, multiline && { minHeight: 100, borderRadius: 16, textAlignVertical: "top" }]} value={value} onChangeText={onChange} multiline={multiline} editable={!disabled} autoCapitalize="none" autoCorrect={false} />;
}

export function Writer({ label, initial = "", busy, optional, onSend, onCancel }: { label: string; initial?: string; busy: boolean; optional?: boolean; onSend: (text: string) => Promise<boolean>; onCancel?: () => void }) {
  const [text, setText] = useState(initial);
  return <View style={{ gap: space(2) }}>
    <Field label={label} value={text} onChange={setText} multiline disabled={busy} />
    <View style={{ flexDirection: "row", gap: space(2), flexWrap: "wrap" }}>
      {onCancel ? <DialogButton title="Cancel" variant="secondary" disabled={busy} onPress={onCancel} /> : null}
      <DialogButton title={label} busy={busy} disabled={!optional && !text.trim()} onPress={() => void onSend(text).then((ok) => ok && setText(""))} />
    </View>
  </View>;
}
