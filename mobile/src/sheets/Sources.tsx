// What the session drew on, as the desktop's panel/card-sources.tsx lists it, read only: the links it fetched, found
// and cited (each opens in the phone's browser), then the plugins it called. Using a plugin or attaching is the composer's.
import { useMemo, useSyncExternalStore } from "react";
import { Linking, Text } from "react-native";
import { shownLink, sourcesOf } from "../../../app/shared/session/sources";
import { Link, Mcp, ToolsSkills } from "../../../app/ui/src/icons";
import { thread } from "../mac/mac";
import { Line, Sheet, st } from "./Sheet";

const ICON = "size-icon-sm text-muted-foreground";

export function Sources({ id, onClose }: { id: string; onClose: () => void }) {
  const items = useSyncExternalStore(thread.subscribe, () => (thread.get()?.id === id ? thread.get()?.session?.items : undefined));
  const sources = useMemo(() => sourcesOf(items ?? []), [items]);
  return (
    <Sheet title="Sources" description={sources.length === 0 ? "Nothing yet: links the agent reads and plugins it calls show here." : undefined} onClose={onClose}>
      {sources.map((source) =>
        source.kind === "link" ? (
          <Line key={source.url} icon={<Link className={ICON} />} label={source.url} onPress={() => void Linking.openURL(source.url)}>
            <Text style={st.lineText} numberOfLines={1}>{shownLink(source.url)}</Text>
          </Line>
        ) : (
          <Line key={source.name} icon={source.kind === "server" ? <Mcp className={ICON} /> : <ToolsSkills className={ICON} />}>
            <Text style={st.lineText} numberOfLines={1}>{source.name}</Text>
          </Line>
        ),
      )}
    </Sheet>
  );
}
