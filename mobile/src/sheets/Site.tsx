// The session's browser on the phone [D5, D9, D12, D16, D67]: an address to open, its Local servers as the desktop's
// New tab lists them, and its browser tabs on the computer (the user's and its agents'), each opening in the phone's
// browser page (src/browser/Browser.tsx). No Face ID: the computer's Site preview switch decides [D19, D20, D40].
import { Skeleton } from "../Loader";
import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { browserAddress } from "../../../app/ui/src/browser/address";
import { Globe } from "../../../app/ui/src/icons";
import Site from "../../modules/site";
import { forMac } from "../compose/state";
import { Input } from "../kit";
import { refusal } from "../powers/powers";
import { color } from "../theme";
import { ErrorLine } from "../thread/rows/parts";
import { chevron, Card, group, icon } from "./group";
import { Line, Sheet, st as sheet } from "./Sheet";

/** The session's Local servers and browser tabs, and an address to open; picking one opens it. */
export function Sites({ id, onClose, onPick, onWatch }: { id: string; onClose: () => void; onPick: (url: string) => void; onWatch?: (tab: string) => void }) {
  const { run } = forMac();
  const [servers, setServers] = useState<string[] | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  // The live view and the browser are full-screen modals: iOS shows one only once this sheet has slid down [D86].
  const [then, setThen] = useState<() => void>();
  const after = (go: () => void) => setThen(() => go);
  const supported = Site.supported();
  useEffect(() => {
    if (!supported) return;
    void run(["jobs", id, "servers"]).then((reply) => (reply.ok ? setServers(reply.servers as string[]) : setError(refusal(reply))));
    // A computer from before phone D67 doesn't list them: no tabs, no error.
    void run(["site", id, "tabs"]).then((reply) => reply.ok && setTabs(reply.tabs as Tab[]));
  }, [id]);
  const shown = (servers ?? []).filter((url) => url.startsWith("http://"));
  const typedUrl = browserAddress(typed);
  return (
    <Sheet title="Browser" description="Pages open in Brigadier's browser; this chat's own sites come through your computer." shut={then !== undefined} onClose={then ?? onClose}>
      <Input
        label="Address"
        placeholder="Search or enter address"
        value={typed}
        onChange={setTyped}
        onSubmitEditing={() => typedUrl && after(() => onPick(typedUrl))}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
      />
      {!supported && <Text style={group.empty}>This chat's sites need iOS 17 or later.</Text>}
      {supported && !servers && !error && <Skeleton words="Looking for its sites…" />}
      {servers && shown.length === 0 && <Text style={group.empty}>No site is running in this session now. Ask the agent to start its dev server.</Text>}
      {shown.length > 0 && (
        <Card>
          {shown.map((url) => (
            <Line key={url} icon={icon(Globe)} end={chevron} onPress={() => after(() => onPick(url))} label={`Open ${url}`}>
              <Text style={styles.server} numberOfLines={1}>{url.replace(/^http:\/\//, "")}</Text>
            </Line>
          ))}
        </Card>
      )}
      {tabs.length > 0 && (
        <>
          <Text style={group.heading}>Browser tabs</Text>
          <Card>
            {tabs.map((tab) => (
              <Line key={tab.id} icon={icon(Globe)} end={chevron} onPress={() => after(() => (onWatch ? onWatch(tab.id) : onPick(tab.url)))} label={`Live view of ${tab.url}`}>
                {/* Its host as the row's words, the rest of the address grey after it, as Safari's tab list. */}
                <Text style={sheet.lineText} numberOfLines={1}>
                  {tab.url.replace(/^https?:\/\//, "").replace(/\/.*/, "")}
                  <Text style={group.detail}>{tab.url.replace(/^https?:\/\/[^/]*/, "").replace(/^\/$/, "")}</Text>
                </Text>
                {tab.driver ? <Text style={group.detail}>Agent</Text> : null}
              </Line>
            ))}
          </Card>
        </>
      )}
      <ErrorLine error={error} />
    </Sheet>
  );
}

/** A browser tab of the session on the computer: `driver`, the agent's session working it. */
type Tab = { id: string; url: string; driver?: string | null };

export { Browser as SitePreview } from "../browser/Browser";

const styles = StyleSheet.create({
  server: { fontSize: 17, color: color.foreground },
});
