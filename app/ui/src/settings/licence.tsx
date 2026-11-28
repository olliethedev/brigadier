import { useEffect, useState } from "react";

import { LICENCE_WORDS, type Licence, licenceError } from "../../../shared/licence";
import { Button } from "../components/button";
import { cx } from "../components/cx";
import { Input } from "../components/input";
import { SettingsRow } from "../components/settings-row";
import { run } from "../onboarding/api";
import { MAC } from "../onboarding/parts";
import { useSave } from "./general";

const STATUS_MS = 2000;

/** Away from home's licence rows, on the computer only: the key entered here, its state, and Remove. `offline`: the daemon can't be read now. */
export function LicenceRows({ offline }: { offline: boolean }) {
  const [licence, setLicence] = useState<Licence | null>(null);
  const [key, setKey] = useState("");
  const save = useSave();
  const load = () => run(["remote", "status"]).then((status) => setLicence((status.relay?.licence as Licence | undefined) ?? null));
  useEffect(() => {
    void load().catch(() => {});
    const timer = window.setInterval(() => void load().catch(() => {}), STATUS_MS);
    return () => clearInterval(timer);
  }, []);
  const send = (...args: string[]) => save.run(() => run(["remote", "licence", ...args]).then(load));
  const state = licence?.state ?? "none";
  const error = save.error ?? (licence && licenceError(licence));
  if (state === "none") {
    const enter = () => {
      send("set", key.trim());
      setKey("");
    };
    return (
      <SettingsRow label={LICENCE_WORDS.label} description={LICENCE_WORDS.none} error={error}>
        <Input aria-label={LICENCE_WORDS.field} value={key} placeholder={LICENCE_WORDS.field} disabled={offline} onChange={(event) => setKey(event.target.value)} onKeyDown={(event) => event.key === "Enter" && key.trim() && enter()} className="h-8 w-48 font-mono text-xs" />
        <Button variant="soft" size="sm" disabled={offline || !key.trim()} onClick={enter}>
          {LICENCE_WORDS.enter}
        </Button>
      </SettingsRow>
    );
  }
  const description = state === "expired" ? LICENCE_WORDS.expired : `${LICENCE_WORDS[state]} · ${LICENCE_WORDS.used(licence!, MAC)}`;
  return (
    <SettingsRow label={LICENCE_WORDS.label} description={<span className={cx(state !== "active" && "text-warning")}>{description}</span>} error={error}>
      <Button variant="soft" size="sm" disabled={offline} onClick={() => send("remove")}>
        {LICENCE_WORDS.remove}
      </Button>
    </SettingsRow>
  );
}
