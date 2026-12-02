import { useEffect, useState } from "react";

import { Button } from "../components/button";
import { ConfirmDialog } from "../components/confirm-dialog";
import { SettingsRow } from "../components/settings-row";
import { errorText, run } from "../onboarding/api";
import { VOICE, VOICE_WORDS as W, type VoiceModel } from "../../../shared/session/voice";

/** The mic's speech model, while it's on this computer: its size, and Remove behind a confirm [D151]. */
export function VoiceModelRow() {
  const [model, setModel] = useState<VoiceModel | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void run([...VOICE.status]).then((m) => setModel(m as VoiceModel), (cause) => setError(errorText(cause))), []);
  if (model?.state !== "ready") return error ? <SettingsRow label={W.model} error={error} /> : null;
  const remove = () => {
    setBusy(true);
    run([...VOICE.remove]).then(
      (m) => (setModel(m as VoiceModel), setAsking(false), setBusy(false)),
      (cause) => (setError(errorText(cause)), setAsking(false), setBusy(false)),
    );
  };
  return (
    <SettingsRow label={W.model} description={`${W.modelLine} · ${Math.round(model.size / 1_000_000)} MB`} error={error}>
      <Button variant="soft-destructive" size="sm" onClick={() => setAsking(true)}>
        {W.remove}…
      </Button>
      <ConfirmDialog open={asking} onOpenChange={setAsking} title={W.removeTitle} description={W.removeBody} confirm={W.remove} destructive busy={busy} onConfirm={remove} />
    </SettingsRow>
  );
}
