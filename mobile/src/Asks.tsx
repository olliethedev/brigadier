// What ask.ts asks (a prompt, a confirm), drawn in the sheet in front, as iOS shows a sheet only over the one in front:
// each Sheet and the app's root hold a host, the newest draws it [D144 D150].
import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { store } from "../../app/shared/store";
import { asking } from "./ask";
import { Confirm } from "./act/Confirm";
import { DialogButton } from "./Button";
import { Input } from "./kit";
import { asks, Sheet } from "./sheets/Sheet";

const hosts = store<readonly object[]>([]);
/** Inside what a host draws: its own Sheet holds no host. */
const Drawn = createContext(false);

export function Asks() {
  const drawn = useContext(Drawn);
  const [me] = useState(() => ({}));
  useLayoutEffect(() => {
    if (drawn) return;
    hosts.set([...hosts.get(), me]);
    return () => hosts.set(hosts.get().filter((host) => host !== me));
  }, [drawn]);
  const front = useSyncExternalStore(hosts.subscribe, () => hosts.get().at(-1) === me);
  const asked = useSyncExternalStore(asking.subscribe, asking.get);
  if (drawn || !front || !asked) return null;
  const end = () => asking.get()?.id === asked.id && asking.set(null);
  return (
    <Drawn.Provider value>
      {asked.kind === "text" ? (
        <Prompt key={asked.id} {...asked} onDone={(value) => (end(), asked.done(value))} />
      ) : (
        <Confirm key={asked.id} {...asked} args={[]} onDone={(reply) => (end(), asked.done(reply !== null))} />
      )}
    </Drawn.Provider>
  );
}
// Sheet draws this host; it can't import it, as this imports Sheet.
asks.Host = Asks;

/** A small sheet over the keyboard: its title, the field focused and selected, one button; the answer once it has gone. */
function Prompt({ title, initial = "", message, confirm = "Save", onDone }: { title: string; initial?: string; message?: string; confirm?: string; onDone: (value: string | null) => void }) {
  const [text, setText] = useState(initial);
  const [answer, setAnswer] = useState<string | null>(null);
  return (
    <Sheet fit title={title} description={message} shut={answer !== null} onClose={() => onDone(answer)} footer={<DialogButton title={confirm} size="lg" onPress={() => setAnswer(text)} />}>
      <Input label={title} value={text} onChange={setText} autoFocus selectTextOnFocus returnKeyType="done" onSubmitEditing={() => setAnswer(text)} />
    </Sheet>
  );
}
