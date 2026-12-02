// The computer’s plugin library, catalog and sign-ins, using the desktop’s commands.
import { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { chipOf, type Item, PLUGINS_LINE, PLUGINS_ROWS, removeLine, STATUS } from "../../../app/shared/plugins";
import { DotsHorizontal, Plugin } from "../../../app/ui/src/icons";
import { CopyButton, DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { Skeleton } from "../Loader";
import { macNow } from "../link";
import { refusal } from "../powers/powers";
import { MenuItem, MenuSheet, Sheet } from "../sheets/Sheet";
import { color, mono, radius, space, text } from "../theme";
import { Box, ErrorLine, s } from "../thread/rows/parts";
import { Page, Row, Section, shown, st, Toggle, useChanges } from "./parts";
import { PluginsAdd, type Catalog } from "./PluginsAdd";
import { change } from "./state";

type Library = { catalog?: Catalog; items: Item[]; projects: { id: string; name: string }[] };
type Signing = { item: Item; url: string; code: string | null; error?: string };

export function Plugins() {
  const { run } = forMac();
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<Item | null>(null);
  const [next, setNext] = useState<(() => void) | null>(null);
  const [viewing, setViewing] = useState<{ name: string; files: { name: string; text: string }[] } | null>(null);
  const [signing, setSigning] = useState<Signing | null>(null);
  const changes = useChanges();
  const { ask, failed, sheet } = changes;
  const took = (reply: Record<string, any>) => reply.ok && Array.isArray(reply.items) && setLibrary(reply as Library);
  useEffect(() => void run(["plugins"]).then((reply) => (reply.ok ? took(reply) : setError(refusal(reply)))), []);
  const pick = (then: () => void) => (setNext(() => then), setMenu(null));
  const signIn = (item: Item) =>
    ask(item.key, { title: `Sign in to ${item.name}?`, body: `Where the server gives a code, it shows here, to finish in any browser; else it finishes in a browser on your computer.`, shown: item.name, args: ["plugins", "signin", item.key] }, (reply) => {
      setSigning({ item, url: reply.url, code: typeof reply.code === "string" ? reply.code : null });
      // Answered once the sign-in ends, however it ends.
      void run(["plugins", "wait", item.key]).then((done) => (done.ok ? (took(done), setSigning(null)) : setSigning((now) => now && { ...now, error: refusal(done) })));
    });
  // A switch shows at once; refused, it's put back [D98].
  const showOn = (key: string, on: boolean) => setLibrary((now) => now && { ...now, items: now.items.map((each) => (each.key === key ? { ...each, on } : each)) });
  const list = (kind: Item["kind"]) => (library?.items ?? []).filter((item) => item.kind === kind);
  const rows = (kind: Item["kind"]) => {
    const items = list(kind);
    if (items.length === 0) return <Row label={kind === "server" ? "No MCP servers yet" : "No skills yet"} line="Browse below or add your own" />;
    return items.map((item) => {
      const status = item.on && item.status ? STATUS[item.status]?.label ?? item.status : null;
      return (
        <Row key={item.key} label={item.name} line={[status, chipOf(library!, item), item.description || item.detail].filter(Boolean).join(" · ")} error={failed[item.key]}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}, actions`} hitSlop={12} onPress={() => setMenu(item)}>
            <DotsHorizontal width={22} height={22} color={color.link} />
          </Pressable>
          <Toggle label={item.name} on={item.on} onChange={(on) => ask(item.key, { ...change(item.name, on ? "On" : "Off", ["plugins", "set", item.key, JSON.stringify({ on })]), ...(on && item.repo ? { title: `Switch on ${item.name}?`, body: `It comes from the project's own files, and runs as they say on your computer.`, confirm: "Switch on" } : {}) }, took, () => shown(macNow(), `plugin:${item.key}`, () => !on, (to) => showOn(item.key, to), on))} />
        </Row>
      );
    });
  };
  return (
    // Its icon over the page's words, in the pairing stills' card [D122].
    <Page title="Plugins" line={PLUGINS_LINE} hero={{ art: <Plugin width={44} height={44} color={color.foreground} /> }}>
      {error ? <Text style={[st.rowLine, { color: color.destructive }]}>{error}</Text> : null}
      {!library && !error ? <Skeleton words="Reading your computer's library…" /> : null}
      {library && (
        <>
          <PluginsAdd catalog={library.catalog} projects={library.projects} changes={changes} onDone={took} />
          <Section title={PLUGINS_ROWS.server.label} aside={PLUGINS_ROWS.server.description}>{rows("server")}</Section>
          <Section title={PLUGINS_ROWS.skill.label} aside={PLUGINS_ROWS.skill.description}>{rows("skill")}</Section>
        </>
      )}
      <MenuSheet visible={menu !== null} onClose={() => setMenu(null)} onDismiss={() => (next?.(), setNext(null))}>
        {menu ? <MenuItem title="View" onPress={() => pick(() => void run(["plugins", "show", menu.key]).then((reply) => reply.ok && setViewing({ name: menu.name, files: reply.files })))} /> : null}
        {menu?.sign_in === "brigadier" && !menu.signed_in ? <MenuItem title="Sign in" onPress={() => pick(() => signIn(menu))} /> : null}
        {menu?.sign_in === "brigadier" && menu.signed_in ? <MenuItem title="Sign out" onPress={() => pick(() => ask(menu.key, { title: `Sign out of ${menu.name}?`, body: "Brigadier lets go of its sign-in, at the server too where it can.", shown: menu.name, args: ["plugins", "signout", menu.key] }, took))} /> : null}
        {menu && !(menu.kind === "server" && menu.from) ? <MenuItem title="Remove" onPress={() => pick(() => ask(menu.key, { destructive: true, title: `Remove ${menu.name}?`, body: removeLine(menu), shown: menu.name, args: ["plugins", "remove", menu.key], confirm: "Remove" }, took))} /> : null}
      </MenuSheet>
      {viewing && (
        <Sheet title={viewing.name} description="Read only" onClose={() => setViewing(null)}>
          {viewing.files.map((file) => (
            <Box key={file.name} title={file.name}>
              <Text selectable style={s.code}>{file.text}</Text>
            </Box>
          ))}
        </Sheet>
      )}
      {signing && (
        <Sheet
          title={`Sign in to ${signing.item.name}`}
          description={signing.error ?? (signing.code ? "Enter this code on its page, in any browser." : `This server's sign-in finishes in a browser on your computer: sign in from Settings › Plugins there.`)}
          onClose={() => setSigning(null)}
          footer={<DialogButton title="Close" variant="ghost" onPress={() => setSigning(null)} />}
        >
          {signing.code && !signing.error ? (
            <View style={{ gap: space(3) }}>
              <View style={look.code}>
                <Text selectable style={look.digits}>{signing.code}</Text>
                <CopyButton text={signing.code} copied="Code copied" size="code" />
              </View>
              <View style={{ alignSelf: "flex-start" }}>
                <DialogButton title="Open its page" variant="soft" size="sm" onPress={() => void Linking.openURL(signing.url)} />
              </View>
            </View>
          ) : null}
          <ErrorLine error={failed[signing.item.key]} xs />
        </Sheet>
      )}
      {sheet}
    </Page>
  );
}

const look = {
  code: { flexDirection: "row", alignItems: "center", gap: space(2), alignSelf: "flex-start", paddingHorizontal: space(3), paddingVertical: space(1.5), borderRadius: radius.sm, backgroundColor: color.fillSubtle },
  digits: { ...text.base, fontFamily: mono, color: color.foreground, letterSpacing: 2 },
} as const;
