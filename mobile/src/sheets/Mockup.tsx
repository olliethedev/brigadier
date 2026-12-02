// A mockup's tab on the phone, read only (desktop mockup/live.tsx, mockup.tsx): its title and status, then each round,
// newest first, with each variant's name, what it tries and Brigadier's picture of it, and the notes sent on it, all
// from the record Rust pushes with the thread. The live pages are the Mac's dev server's, which a phone can't reach, so
// the picture stands in for each; notes, Send and Use stay the Mac's.
import { useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { type Mockup as Read, pictureOf, slots, statusOf, stopped } from "../../../app/shared/mockup";
import { thread } from "../mac/mac";
import { color, radius, space } from "../theme";
import { ThreadImage } from "../thread/Image";
import { Sheet, st } from "./Sheet";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

/** A picture's address, `/attachment/<worker>/<id>?v=…`, as the owner and attachment `attachment` reads. */
const shotOf = (shot: string) => /^\/attachment\/([^/]+)\/([^/?]+)/.exec(shot);

/** Worker `worker`'s mockup as Rust pushed it with the open thread; null till it's in. */
export const useMockupOf = (worker: string): Read | null =>
  useSyncExternalStore(thread.subscribe, () => thread.get()?.session?.mockups?.find((m) => m.worker === worker) ?? null);

export function Mockup({ worker, onClose }: { worker: string; onClose: () => void }) {
  const read = useMockupOf(worker);
  const rounds = read ? read.rounds.map((round, at) => ({ round, n: at + 1 })).reverse() : [];
  return (
    <Sheet title={read?.title ?? "Mockup"} description={read ? (statusOf(read) ?? undefined) : undefined} onClose={onClose}>
      {rounds.map(({ round, n }) => (
        <View key={n} style={css.round}>
          {read!.rounds.length > 1 ? <Text style={st.heading}>Round {n}</Text> : null}
          {/* As the desktop's: a dismissed one goes, but in the pick's round, where it's kept as Dismissed [flow 31]. */}
          {slots(read!, round).filter((variant) => !variant.dismissed || read!.pick?.round === n).map((variant) => {
            const shot = pictureOf(variant);
            const at = shot ? shotOf(shot) : null;
            const picked = read!.pick?.letter === variant.letter && read!.pick.round === n;
            return (
              <View key={variant.letter} style={css.variant}>
                <Text style={st.heading}>{`${variant.letter}${variant.name ? ` · ${variant.name}` : ""}${picked ? " · Picked" : variant.dismissed ? " · Dismissed" : ""}`}</Text>
                {variant.why ? <Text style={st.muted}>{variant.why}</Text> : null}
                {/* A failed one shows why, not its picture, as the desktop's frame. */}
                {at && variant.state !== "failed" ? <ThreadImage owner={at[1]} attachment={at[2]} rev={shot ?? ""} label={`${variant.letter} ${variant.name}`} style={css.shot} whole /> : null}
                {!at || variant.state === "failed" ? <Text style={st.note}>{variant.state === "failed" ? `Failed Brigadier’s check: ${variant.checked?.errors[0] ?? "it didn’t load"}` : variant.state === "ready" ? `No picture: it shows on your ${macWord(isMac())}.` : variant.pending ? "Checking…" : variant.state === "drawing" ? "Drawing…" : stopped(read) ? "Stopped" : "Waiting"}</Text> : null}
              </View>
            );
          })}
          {round.sent.map((note) => (
            <Text key={note.id} style={st.muted}>{`On ${note.variant}: ${note.text}`}</Text>
          ))}
        </View>
      ))}
    </Sheet>
  );
}

const css = StyleSheet.create({
  round: { gap: space(3) },
  variant: { gap: space(1.5) },
  shot: { width: "100%", aspectRatio: 4 / 3, borderRadius: radius.sm, backgroundColor: color.fill },
});
