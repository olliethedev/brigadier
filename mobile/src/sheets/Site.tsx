// A session's site, live on the phone [D5, D9, D12, D16]: its Local servers as the desktop's New tab lists them, and
// the one picked in a web view whose traffic rides the link (src/site/site.ts). No Face ID: the computer's Site
// preview switch decides [D19, D20]. In iOS's look: an inset-grouped list, then a bar of the desktop's icons in glass [D4].
import { type ComponentType, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, Globe, type IconProps, Reload, X } from "../../../app/ui/src/icons";
import Site, { HOST, type Page, SiteView, type SiteViewHandle } from "../../modules/site";
import { forMac } from "../compose/state";
import { send, streamNow } from "../link";
import { lists } from "../mac/mac";
import { refusal } from "../powers/powers";
import { type Way, wayWords } from "../site/site";
import { Glass } from "../Glass";
import { color, fontWeight, space, touch } from "../theme";
import { ErrorLine } from "../thread/rows/parts";
import { chevron, group, icon } from "./group";
import { Line, Sheet } from "./Sheet";

/** The session's Local servers; picking one opens it. */
export function Sites({ id, onClose, onPick }: { id: string; onClose: () => void; onPick: (url: string) => void }) {
  const { run } = forMac();
  const [servers, setServers] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = Site.supported();
  useEffect(() => {
    if (supported) void run(["jobs", id, "servers"]).then((reply) => (reply.ok ? setServers(reply.servers as string[]) : setError(refusal(reply))));
  }, [id]);
  const shown = (servers ?? []).filter((url) => url.startsWith("http://"));
  return (
    <Sheet title="Site preview" description="The site this session runs, live: tap through it as on the computer." onClose={onClose}>
      {!supported && <Text style={group.empty}>Needs iOS 17 or later.</Text>}
      {supported && !servers && !error && <Text style={group.empty}>Looking for its sites…</Text>}
      {servers && shown.length === 0 && <Text style={group.empty}>No site is running in this session now. Ask the agent to start its dev server.</Text>}
      {shown.length > 0 && (
        <View style={group.card}>
          {shown.map((url) => (
            <Line key={url} icon={icon(Globe)} end={chevron} onPress={() => onPick(url)} label={`Open ${url}`}>
              <Text style={styles.server} numberOfLines={1}>{url.replace(/^http:\/\//, "")}</Text>
            </Line>
          ))}
        </View>
      )}
      <ErrorLine error={error} />
    </Sheet>
  );
}

/** One site, full screen: back, reload, close, and how the phone reaches it. */
export function SitePreview({ id, url, onClose }: { id: string; url: string; onClose: () => void }) {
  const { run } = forMac();
  const view = useRef<SiteViewHandle>(null);
  const at = new URL(url);
  const [way, setWay] = useState<Way | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  // A new stream holds no grant: ask again on each one, and reload the page once it's back.
  const conn = useSyncExternalStore(lists.subscribe, () => (lists.get().ready ? streamNow() : -1));
  const opened = useRef(false);
  useEffect(() => {
    if (conn < 0) return;
    setError(null);
    void run(["site", id, at.port || "80"]).then((reply) => {
      if (!reply.ok) return setError(refusal(reply));
      setWay(reply as unknown as Way);
      if (opened.current) void view.current?.reload();
      opened.current = true;
    });
    return () => {
      try {
        send({ op: "site_stop" });
      } catch {}
    };
  }, [id, url, conn]);
  const shownUrl = (page?.url || "").replace(`//${HOST}`, "//localhost") || url;
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.page} edges={["top", "bottom"]}>
        <View style={styles.bar}>
          <Round icon={X} label="Close" onPress={onClose} />
          <Round icon={ArrowLeft} label="Back" disabled={!page?.back} onPress={() => void view.current?.back()} />
          <View style={styles.title}>
            <Text style={styles.name} numberOfLines={1}>{page?.title || at.host}</Text>
            <Text style={styles.url} numberOfLines={1}>{shownUrl.replace(/^http:\/\//, "")}</Text>
          </View>
          <Round icon={Reload} label="Reload" disabled={!way} onPress={() => void view.current?.reload()} />
        </View>
        <View style={styles.web}>
          {way && <SiteView ref={view} style={StyleSheet.absoluteFill} session={id} url={`http://${HOST}:${at.port || "80"}${at.pathname}${at.search}`} onPage={(e) => setPage(e.nativeEvent)} />}
          {!error && (!way || conn < 0) && <Text style={styles.over}>{way ? "Reconnecting…" : "Opening…"}</Text>}
          {(error || page?.error) && (
            <View style={styles.over}>
              <ErrorLine error={error ?? page?.error ?? null} />
            </View>
          )}
        </View>
        {way && <Text style={styles.way}>{wayWords(way)}</Text>}
      </SafeAreaView>
    </Modal>
  );
}

/** A round glass button with a desktop icon, as Safari's bar has. */
function Round({ icon: Icon, label, disabled, onPress }: { icon: ComponentType<IconProps>; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}>
      <Glass interactive style={styles.button}>
        <Icon width={17} height={17} color={disabled ? color.placeholder : color.foreground} />
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.background },
  bar: { flexDirection: "row", alignItems: "center", gap: space(2), paddingHorizontal: space(4), paddingBottom: space(2) },
  button: { width: touch, height: touch, borderRadius: touch / 2, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, alignItems: "center" },
  name: { fontSize: 15, fontWeight: fontWeight.semibold, color: color.foreground },
  url: { fontSize: 12, color: color.mutedForeground },
  server: { fontSize: 17, color: color.foreground, flexShrink: 1 },
  web: { flex: 1, backgroundColor: color.background },
  over: { position: "absolute", top: space(6), left: space(4), right: space(4), alignItems: "center", fontSize: 15, color: color.mutedForeground },
  way: { fontSize: 12, color: color.mutedForeground, textAlign: "center", paddingTop: space(1) },
});
