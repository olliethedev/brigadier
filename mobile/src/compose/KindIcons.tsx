// The composer's kind icons, as the desktop's composer/kind-icons.tsx, tools.tsx and model-picker.tsx ProviderMark draw
// them, from the desktop's own icon files [D98, D99].
import { SvgXml } from "react-native-svg";
import { SymbolView } from "expo-symbols";
import type { SFSymbol } from "sf-symbols-typescript";
import { Chat, CodeSquareSlash, Desktop, File, Folder, Globe, Mcp, StickyNote, ToolsSkills } from "../../../app/ui/src/icons";
import { Plugin } from "../../../app/ui/src/icons/settings";
import { Grid, ImageSquare, Search } from "../../../app/ui/src/icons/tab";
import { Terminal } from "../../../app/ui/src/icons/thread";
import { TeamGlyph, WorkerGlyph } from "../../../app/ui/src/icons/worker-glyphs";
import { color, colorOf, spacing } from "../theme";
import type { Command, Mention } from "./Menus";

/** A command's colour by kind, for its icon and its chip's name (kind-icons.tsx COMMAND_TONES). */
export const COMMAND_TONES = { command: color.link, tool: color.success, skill: color.ansiMagenta, mcp: color.ansiCyan, prompt: color.ansiCyan };

/** An agent's mark, from its adapter (an SVG, trusted, built in), drawn as the desktop's innerHTML does; without one, a terminal. */
export function ProviderMark({ mark, size = spacing.iconMd }: { mark: string | null | undefined; size?: number }) {
  if (!mark) return <Terminal width={size} height={size} color={color.foreground} />;
  // A mark may fill with a desktop colour (var(--color-brand-…)), which SvgXml can't resolve: the theme's value instead.
  return <SvgXml xml={mark.replace(/var\(--color-([a-z0-9-]+)\)/g, (_, name: string) => colorOf(name))} width={size} height={size} color={color.foreground} />;
}

const TOOL_ICONS: Record<string, typeof Desktop> = { computer: Desktop, browser: Globe, mockup: Grid, image: ImageSquare, research: Search, workers: TeamGlyph };

/**
 * A `/` row's icon: a tool's own, Rust's SVG mark, else its kind's in its colour (an image URL is the Mac's, so its kind's);
 * `sm`, a chip's in the text.
 */
export function CommandIcon({ command, sm = false }: { command: Command; sm?: boolean }) {
  const size = sm ? "size-icon-sm" : "size-icon-md";
  if (command.kind === "tool") {
    const Icon = TOOL_ICONS[command.id];
    return Icon ? <Icon className={size} color={COMMAND_TONES.tool} /> : null;
  }
  if (command.icon?.startsWith("<svg")) return <ProviderMark mark={command.icon} size={sm ? spacing.iconSm : spacing.iconMd} />;
  const Icon = command.kind === "skill" ? ToolsSkills : command.kind === "mcp" || command.kind === "prompt" ? Mcp : CodeSquareSlash;
  return <Icon className={size} color={COMMAND_TONES[command.kind]} />;
}

/** A mention's icon: a chat, a worker's glyph, a tab, a note, a plugin, a folder or a file. */
export function MentionIcon({ item }: { item: Mention }) {
  if (item.type === "worker" || item.type === "direct") return <WorkerGlyph id={item.id} />;
  if (item.type === "note") return <StickyNote className="size-icon-md text-warning" />;
  const icons: Partial<Record<Mention["type"], typeof File>> = { chat: Chat, tab: Globe, plugin: Plugin, folder: Folder };
  const Icon = icons[item.type] ?? File;
  return <Icon className="size-icon-md text-muted-foreground" />;
}

const TOOL_SYMBOLS: Record<string, SFSymbol> = { computer: "desktopcomputer", browser: "globe", mockup: "square.grid.2x2", image: "photo", research: "magnifyingglass", workers: "person.2" };
export const KIND_SYMBOLS: Record<Command["kind"], SFSymbol> = { command: "slash.circle", tool: "wrench.and.screwdriver", skill: "sparkles", mcp: "server.rack", prompt: "text.bubble" };
/** A `/` row's SF Symbol: a tool's own, else its kind's. */
export const commandSymbol = (command: Command) => (command.kind === "tool" ? (TOOL_SYMBOLS[command.id] ?? KIND_SYMBOLS.tool) : KIND_SYMBOLS[command.kind]);

/** A menu row's icon as iOS draws one: Rust's own SVG mark where it has one, else its SF Symbol in its kind's colour. */
export function CommandSymbol({ command }: { command: Command }) {
  if (command.icon?.startsWith("<svg")) return <ProviderMark mark={command.icon} size={20} />;
  return <SymbolView name={commandSymbol(command)} size={20} tintColor={COMMAND_TONES[command.kind]} />;
}

const MENTION_SYMBOLS: Partial<Record<Mention["type"], SFSymbol>> = { chat: "bubble.left", tab: "globe", plugin: "puzzlepiece.extension", folder: "folder", note: "note.text" };
/** A mention row's icon: a worker's own glyph, else an SF Symbol, a note's orange. */
export function MentionSymbol({ item }: { item: Mention }) {
  if (item.type === "worker" || item.type === "direct") return <WorkerGlyph id={item.id} />;
  return <SymbolView name={MENTION_SYMBOLS[item.type] ?? "doc"} size={20} tintColor={item.type === "note" ? color.warning : color.mutedForeground} />;
}
