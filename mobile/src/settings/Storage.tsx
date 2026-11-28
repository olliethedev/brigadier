// Settings › Storage's Free up space, as the desktop's settings/storage.tsx: what Brigadier takes on the Mac, and each
// chat whose finished workers' build files or archived leftovers can go, with its size; Free, signed, frees one. Not
// here: the stacked bar of everything and the largest chats (the Mac's page draws them).
import { useEffect, useState } from "react";
import { type Chat, type Group, GROUPS, gb, type Holder, PER_CHAT, STORAGE_ROWS } from "../../../app/shared/storage";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { refusal } from "../powers/powers";
import { Page, Row, Section, useChanges } from "./parts";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

type Sizes = Record<string, Record<string, number>>;

export function Storage() {
  const { run } = forMac();
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [sizes, setSizes] = useState<Sizes>({});
  const [error, setError] = useState<string | null>(null);
  const { ask, failed, sheet } = useChanges();
  const count = () => {
    void run(["storage"]).then((reply) => (reply.ok ? setChats(reply.chats) : setError(refusal(reply))));
    for (const kind of PER_CHAT) void run(["storage", kind]).then((reply) => reply.ok && setSizes((all) => ({ ...all, [kind]: reply.sizes })));
  };
  useEffect(count, []);
  const holders = (chats ?? []).flatMap((chat): Holder[] => [chat, ...chat.workers]);
  const sizeOf = (holder: Holder, group: Group) => PER_CHAT.filter((kind) => holder.goes[kind] === group).reduce((total, kind) => total + (sizes[kind]?.[holder.id] ?? 0), 0);
  const total = Object.values(sizes).reduce((all, each) => all + Object.values(each).reduce((sum, size) => sum + size, 0), 0);
  return (
    <Page title="Storage" line={error ?? (chats ? `Brigadier's chats take ${gb(total)} on your ${macWord(isMac())}.` : "Counting…")} actions={<DialogButton title="Refresh" variant="soft" size="sm" onPress={count} />}>
      {GROUPS.map(({ group, label, line }) => {
        const going = holders.filter((holder) => sizeOf(holder, group) > 0);
        return (
          <Section key={group} title={label} aside={line}>
            {going.length === 0 ? <Row label="Nothing to free up" line={STORAGE_ROWS.free.description} /> : null}
            {going.map((holder) => (
              <Row key={holder.id} label={holder.title || "Untitled"} line={gb(sizeOf(holder, group))} error={failed[`${group}:${holder.id}`]}>
                <DialogButton title="Free" variant="soft" size="sm" onPress={() => ask(`${group}:${holder.id}`, { title: `Free this up on your ${macWord(isMac())}?`, body: line, shown: `${label}: ${holder.title || "Untitled"}, ${gb(sizeOf(holder, group))}`, args: ["storage", "free", group, holder.id] }, count)} />
              </Row>
            ))}
          </Section>
        );
      })}
      {sheet}
    </Page>
  );
}
