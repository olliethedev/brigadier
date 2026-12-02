// Browse and Add use the same catalog and install payloads as desktop Settings › Plugins.
import { useEffect, useState } from "react";
import { Linking } from "react-native";
import { DialogButton } from "../Button";
import { forMac } from "../compose/state";
import { Spinning } from "../Loader";
import { Folders } from "../lists/Folders";
import { Choice, Row, Section, TextSetting, Toggle } from "./parts";
import { change } from "./state";
import type { useChanges } from "./parts";

type Entry = {id: string; name: string; line: string; installed?: string | null; app?: {link: string; clientLabel: string}};
type Found = {key: string; name: string; description: string; in_library: boolean; why?: string; form: {source?: string; skill?: string; remote?: boolean; name?: string; command?: string; url?: string; values?: string[]} | null};
export type Catalog = {entries: Entry[]};
export function PluginsAdd({catalog, projects, changes, onDone}: {catalog?: Catalog; projects: {id: string; name: string}[]; changes: ReturnType<typeof useChanges>; onDone: (r: Record<string, any>) => void}) {
  const {run} = forMac();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("server");
  const [found, setFound] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [some, setSome] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [addKind, setAddKind] = useState("remote");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [args, setArgs] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [client, setClient] = useState("");
  const [install, setInstall] = useState<Entry | null>(null);
  const [folder, setFolder] = useState("");
  const [source, setSource] = useState<{source: string; skill: string} | null>(null);
  const [picking, setPicking] = useState(false);
  const scopeOf = some ? {projects: selected} : {all: true};
  useEffect(() => {
    if (!query.trim()) { setFound([]); setSearching(false); return; }
    let live = true;
    setSearching(true); setError("");
    const timer = setTimeout(() => void run(["plugins", "browse", kind, query]).then((r) => { if (!live) return; setSearching(false); if (r.ok) setFound(r.found ?? r.results ?? []); else setError(r.message ?? r.error); }), 250);
    return () => { live = false; clearTimeout(timer); };
  }, [query, kind]);
  const done = (r: Record<string, any>) => { onDone(r); setInstall(null); setAdding(false); setValues({}); };
  const pickFound = (f: Found) => {
    if (!f.form) return;
    const v = f.form;
    setSource(v.source ? {source: v.source, skill: v.skill!} : null);
    setAddKind(v.source ? "skill" : v.remote ? "remote" : "local");
    setName(v.name ?? ""); setAddress(v.url ?? v.command ?? "");
    setValues(Object.fromEntries((v.values ?? []).map((n) => [n, ""])));
    setAdding(true);
  };
  return <>
    <Section title="Browse and install">
      <Row label="Only some projects"><Toggle label="Only some projects" on={some} onChange={setSome} /></Row>
      {some ? projects.map((p) => <Row key={p.id} label={p.name}><Toggle label={p.name} on={selected.includes(p.id)} onChange={(on) => setSelected(on ? [...selected, p.id] : selected.filter((id) => id !== p.id))} /></Row>) : null}
      <TextSetting draft label="Search catalog and registry" value={query} onSave={setQuery} />
      <Row label="Search for"><Choice label="Search for" value={kind} options={[{value: "server", label: "MCP servers"}, {value: "skill", label: "Skills"}]} onChange={setKind} /></Row>
      {searching ? <Spinning words="Searching…" /> : null}
      {error ? <Row label="Couldn't search" error={error} /> : null}
      {catalog?.entries.filter((e) => !query || e.name.toLowerCase().includes(query.toLowerCase())).map((e) => <Row key={e.id} label={e.name} line={e.line} error={changes.failed[e.id]}><DialogButton title={e.installed ? "Installed" : "Install"} disabled={!!e.installed} size="sm" onPress={() => {setClient(""); setInstall(e);}} /></Row>)}
      {found.map((f) => <Row key={f.key} label={f.name} line={f.why || f.description}><DialogButton title={f.in_library ? "Installed" : "Add"} disabled={f.in_library || !f.form} size="sm" onPress={() => pickFound(f)} /></Row>)}
      {query && !searching && !found.length ? <Row label="No registry results" /> : null}
      <Row label="Add your own"><DialogButton title="Add" size="sm" onPress={() => {setAdding(true); setSource(null); setValues({}); setName(""); setAddress(""); setArgs(""); setClient(""); setFolder("");}} /></Row>
    </Section>
    {install ? <Section title={`Install ${install.name}`}>
      {install.app ? <><Row label="Create your app first" line="Create it in your browser, then paste its client ID here."><DialogButton title="Open" size="sm" onPress={() => void Linking.openURL(install.app!.link)} /></Row><TextSetting draft label={install.app.clientLabel || "Client ID"} value={client} onSave={setClient} /></> : null}
      <Row label={install.line} error={changes.failed[install.id]}><DialogButton title="Cancel" variant="soft" size="sm" onPress={() => setInstall(null)} /><DialogButton title="Install" size="sm" disabled={some && !selected.length || !!install.app && !client.trim()} onPress={() => changes.ask(install.id, change(install.name, some ? selected.join(", ") : "All projects", ["plugins", "install", install.id, JSON.stringify(scopeOf), ...(client ? [client] : [])]), done)} /></Row>
    </Section> : null}
    {adding ? <Section title="Add to your library">
      <Row label="Kind"><Choice label="Kind" value={addKind} options={[{value: "remote", label: "Remote MCP server"}, {value: "local", label: "Local MCP server"}, {value: "skill", label: "Skill"}]} onChange={(v) => {setAddKind(v); setSource(null);}} /></Row>
      {addKind === "skill" ? <Row label={source ? `${source.source} · ${source.skill}` : "Skill folder"} line={folder}><DialogButton title="Choose" size="sm" onPress={() => setPicking(true)} /></Row> : <>
        <TextSetting draft label="Name" value={name} onSave={setName} />
        <TextSetting draft label={addKind === "remote" ? "Server URL" : "Command"} value={address} onSave={setAddress} />
        {addKind === "local" ? <TextSetting draft label="Arguments" line="One argument per line" multiline value={args} onSave={setArgs} /> : null}
        <TextSetting draft label="Client ID (optional)" value={client} onSave={setClient} />
        {Object.entries(values).map(([key, value]) => <TextSetting draft secure key={key} label={key} value={value} onSave={(v) => setValues({...values, [key]: v})} />)}
        <TextSetting key={Object.keys(values).join("\n")} label={addKind === "remote" ? "Add header" : "Add environment variable"} value="" onSave={(key) => key.trim() && !Object.hasOwn(values, key.trim()) && setValues({...values, [key.trim()]: ""})} />
      </>}
      <Row label="Add plugin" error={changes.failed.add}><DialogButton title="Cancel" variant="soft" size="sm" onPress={() => setAdding(false)} /><DialogButton title="Add" size="sm" disabled={some && !selected.length || (addKind === "skill" ? !folder && !source : !name.trim() || !address.trim())} onPress={() => {
        // shortcut: inline command arguments split on spaces, use Arguments for a value containing spaces.
        const [command, ...inline] = address.trim().split(/\s+/);
        const form = addKind === "skill" ? {kind: "skill", ...(source ?? {folder})} : {kind: "server", name, ...(addKind === "remote" ? {url: address, headers: values} : {command, args: [...inline, ...args.split("\n").filter(Boolean)], env: values}), ...(client ? {client_id: client} : {})};
        changes.ask("add", {...change("Add plugin", addKind === "local" ? [address, args].join(" ") : name || folder || source?.skill || "Skill", ["plugins", "add", JSON.stringify({...form, scope: scopeOf, on: true})]), title: "Add this plugin?", body: "It runs on your computer in the projects you chose.", confirm: "Add"}, done);
      }} /></Row>
    </Section> : null}
    {picking ? <Folders title="Skill folder" onClose={() => setPicking(false)} onPick={(path) => {setFolder(path); setSource(null); setPicking(false);}} /> : null}
  </>;
}
