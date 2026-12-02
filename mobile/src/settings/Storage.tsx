// Settings › Storage's Free up space, as the desktop's settings/storage.tsx: what Brigadier takes on the Mac, and each
// chat whose finished workers' build files or archived leftovers can go, with its size; Free, signed, frees one. Not
// here: the stacked bar of everything and the largest chats (the Mac's page draws them).
import { confirm } from "../ask";
import { macNow } from "../link";
import { signed } from "../act/act";
import { useEffect, useState } from "react";
import { type Chat, type Group, GROUPS, gb, type Holder, PER_CHAT, STORAGE_ROWS } from "../../../app/shared/storage";
import { DialogButton } from "../Button";
import { Skeleton } from "../Loader";
import { forMac } from "../compose/state";
import { refusal } from "../powers/powers";
import { Page, Row, Section, useChanges } from "./parts";

type Sizes = Record<string, Record<string, number>>;

export function Storage() {
  const { run } = forMac();
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [sizes, setSizes] = useState<Sizes>({});
  const [error, setError] = useState<string | null>(null);
  const { ask, failed, sheet } = useChanges();
  const [freeing, setFreeing] = useState(false);
  const freeAll = () => { const computer = macNow(); void confirm({ title: "Free up space?", body: "Free finished build files and archived leftovers on this computer.", confirm: "Free all", destructive: true }).then(async (ok) => {
    if (!ok) return;
    setFreeing(true);
    const errors: string[] = [];
    free: for (const {group} of GROUPS) for (const h of holders.filter((h) => sizeOf(h, group) > 0)) {
      if (macNow() !== computer) { errors.push("Computer changed; remaining files were kept."); break free; }
      const reply = await signed(["storage", "free", group, h.id]);
      if (!reply.ok) errors.push(`${h.title}: ${refusal(reply)}`);
    }
    setFreeing(false); count();
    if (errors.length) setError(errors.join("\n"));
  }); };
  const count = () => {
    void run(["storage"]).then((reply) => (reply.ok ? setChats(reply.chats) : setError(refusal(reply))));
    for (const kind of PER_CHAT) void run(["storage", kind]).then((reply) => reply.ok && setSizes((all) => ({ ...all, [kind]: reply.sizes })));
  };
  useEffect(count, []);
  const holders = (chats ?? []).flatMap((chat): Holder[] => [chat, ...chat.workers]);
  const sizeOf = (holder: Holder, group: Group) => PER_CHAT.filter((kind) => holder.goes[kind] === group).reduce((total, kind) => total + (sizes[kind]?.[holder.id] ?? 0), 0);
  const total = Object.values(sizes).reduce((all, each) => all + Object.values(each).reduce((sum, size) => sum + size, 0), 0);
  return (
    // What it takes in the pairing stills' card, Free all and Refresh under it [D122].
    <Page
      title="Storage"
      line={error ?? (chats ? `Brigadier's chats take ${gb(total)} on your computer.` : undefined)}
      hero={{ title: chats ? gb(total) : undefined }}
      actions={<><DialogButton title="Free all" size="sm" busy={freeing} disabled={!chats || freeing} onPress={freeAll} /><DialogButton title="Refresh" variant="soft" size="sm" onPress={count} /></>}
    >
      {/* Soft bars till the first count, no empty groups yet [B10]. */}
      {!chats && !error ? <Skeleton words="Counting…" /> : GROUPS.map(({ group, label, line }) => {
        const going = holders.filter((holder) => sizeOf(holder, group) > 0);
        return (
          <Section key={group} title={label} aside={line}>
            {going.length === 0 ? <Row label="Nothing to free up" line={STORAGE_ROWS.free.description} /> : null}
            {going.map((holder) => (
              <Row key={holder.id} label={holder.title || "Untitled"} line={gb(sizeOf(holder, group))} error={failed[`${group}:${holder.id}`]}>
                <DialogButton title="Free" variant="soft" size="sm" onPress={() => ask(`${group}:${holder.id}`, { title: `Free this up on your computer?`, body: line, shown: `${label}: ${holder.title || "Untitled"}, ${gb(sizeOf(holder, group))}`, args: ["storage", "free", group, holder.id] }, count)} />
              </Row>
            ))}
          </Section>
        );
      })}
      {sheet}
    </Page>
  );
}
