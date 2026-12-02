// What the session drew on, as the desktop's panel/card-sources.tsx lists it, read only: the links it fetched, found
// and cited (each opens in Brigadier's browser on the phone, D69), then the plugins it called. Using a plugin or attaching is the composer's.
import { useMemo, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { shownLink, sourcesOf } from "../../../app/shared/session/sources";
import { openLink } from "../browser/links";
import { thread } from "../mac/mac";
import { Link, Mcp, ToolsSkills } from "../../../app/ui/src/icons";
import { group, icon } from "./group";
import { Line, Sheet, st } from "./Sheet";

export function Sources({ id, onClose }: { id: string; onClose: () => void }) {
  const items = useSyncExternalStore(thread.subscribe, () => (thread.get()?.id === id ? thread.get()?.session?.items : undefined));
  const sources = useMemo(() => sourcesOf(items ?? []), [items]);
  return (
    <Sheet title="Sources" description={sources.length === 0 ? "Nothing yet: links the agent reads and plugins it calls show here." : undefined} onClose={onClose}>
      {sources.length > 0 && <View style={group.card}>{sources.map((source) =>
        source.kind === "link" ? (
          <Line key={source.url} icon={icon(Link)} label={source.url} onPress={() => openLink(source.url, id)}>
            <Text style={st.lineText} numberOfLines={1}>{shownLink(source.url)}</Text>
          </Line>
        ) : (
          <Line key={source.name} icon={icon(source.kind === "server" ? Mcp : ToolsSkills)}>
            <Text style={st.lineText} numberOfLines={1}>{source.name}</Text>
          </Line>
        ),
      )}</View>}
    </Sheet>
  );
}
