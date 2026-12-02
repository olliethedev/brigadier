// Images a reply names by their path on the Mac (`attach <id> view`, crates/daemon/src/remote/rows.rs): one in the session's
// checkout comes as asked; any other only as its own resolved path, signed with no prompt (power `paths`, D57). The
// Mac's copy then comes through `attachment`, drawn under the reply. What each tap came to is kept apart from the reply,
// so a reply folded away or scrolled off mid-signature loses neither.
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { signed } from "../act/act";
import { forMac } from "../compose/state";
import { macNow } from "../link";
import { thread } from "../mac/mac";
import { forgetImage, type Picture, ThreadImage, Viewer } from "../thread/Image";
import { ViewImage } from "../thread/view-image";
import { color } from "../theme";
import { refusal } from "./powers";
import { absolute } from "../../../app/shared/files";
import { store } from "../../../app/shared/store";

// Every ask's number, unique in the app.
let asks = 0;

/** A path asked (`n`, its newest ask): being read, to sign, shown (the Mac's copy's id), or refused in the Mac's words. */
type Viewed = { path: string; n: number; sign?: string; id?: string; error?: string };
const NONE: readonly Viewed[] = [];
/** Each reply's taps, by Mac, session and reply. */
const viewed = store<ReadonlyMap<string, readonly Viewed[]>>(new Map());

/** The reply's text with its images' paths to tap, and each one tapped under it; `keep`, the reply's id. */
export function ReplyImages({ keep, children }: { keep: string; children: ReactNode }) {
  const { run } = forMac();
  const owner = useSyncExternalStore(thread.subscribe, () => thread.get()?.id);
  const at = `${macNow()}\n${owner}\n${keep}`;
  const shown = useSyncExternalStore(viewed.subscribe, () => viewed.get().get(at) ?? NONE);
  const [whole, setWhole] = useState<Picture | null>(null);
  const setShown = (change: (now: readonly Viewed[]) => readonly Viewed[]) => viewed.set(new Map(viewed.get()).set(at, change(viewed.get().get(at) ?? NONE)));
  // An older ask's answer is dropped: only a path's newest counts.
  const set = (path: string, n: number, next: Omit<Viewed, "path" | "n">) => setShown((now) => now.map((each) => (each.path === path && each.n === n ? { path, n, ...next } : each)));
  /** The Mac's answer to `attach … view`: a path to sign comes back once; never one it turned down by its words. */
  const answered = (path: string, n: number, sent: string, again: boolean) => (reply: Record<string, any>) => {
    if (!(viewed.get().get(at) ?? NONE).some((each) => each.path === path && each.n === n)) return;
    if (reply.ok) {
      forgetImage(owner!, reply.id);
      // Opened whole as it comes, as the desktop's viewer opens on the tap; it stays under the reply after.
      setWhole({ attachment: reply.id, label: path });
      return set(path, n, { id: reply.id });
    }
    // To sign: the path the Mac resolved it to, or an absolute path already in that form.
    const sign = reply.error === "not_canonical" && typeof reply.path === "string" ? reply.path : !again && reply.error === "Needs Face ID" && absolute(sent) ? sent : null;
    if (sign === null) return set(path, n, { error: refusal(reply) });
    set(path, n, { sign });
    void signed(["attach", owner!, "view", sign]).then(answered(path, n, sign, true));
  };
  const view = (path: string) => {
    if (!owner) return;
    const n = ++asks;
    setShown((now) => [...now.filter((each) => each.path !== path), { path, n }]);
    void run(["attach", owner, "view", path]).then(answered(path, n, path, false));
  };
  return (
    <ViewImage.Provider value={owner ? view : null}>
      {children}
      {whole ? <Viewer images={[{ ...whole, owner }]} index={0} onClose={() => setWhole(null)} /> : null}
      {shown.map((each) => (
        <View key={each.path} style={st.viewed}>
          {each.id ? (
            <ThreadImage owner={owner} attachment={each.id} label={each.path} style={st.image} whole />
          ) : each.error ? (
            <Text style={st.error}>{each.error}</Text>
          ) : (
            <ActivityIndicator color={color.mutedForeground} style={{ alignSelf: "flex-start" }} />
          )}
          <Text style={st.name} numberOfLines={1}>{each.path.split("/").pop()}</Text>
        </View>
      ))}
    </ViewImage.Provider>
  );
}

const st = StyleSheet.create({
  viewed: { gap: 4 },
  image: { width: "100%", aspectRatio: 4 / 3, borderRadius: 10 },
  name: { fontSize: 13, color: color.mutedForeground },
  error: { fontSize: 15, color: color.destructive },
});
