// The phone's PR controls use the same card, field and button kit as its other sheets.
import { type ComponentProps, useState } from "react";
import { View } from "react-native";
import { Input } from "../kit";
import type { Frame } from "../../../app/shared/client";
import { DialogButton } from "../Button";
import { space } from "../theme";

export type Act = (verb: string, ...rest: string[]) => Promise<boolean>;
export type Read = (args: string[]) => Promise<Frame>;

export function Action({ title, disabled, Icon, onPress }: { title: string; disabled?: boolean; Icon?: ComponentProps<typeof DialogButton>["Icon"]; onPress: () => void }) {
  return <View style={{ alignSelf: "flex-start" }}><DialogButton title={title} variant="soft" size="sm" disabled={disabled} Icon={Icon} onPress={onPress} /></View>;
}

export function Field({ label, value, onChange, multiline = false, disabled }: { label: string; value: string; onChange: (text: string) => void; multiline?: boolean; disabled?: boolean }) {
  return <Input label={label} value={value} onChange={onChange} multiline={multiline} editable={!disabled} autoCapitalize="none" autoCorrect={false} />;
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
