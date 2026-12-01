// The session's terminal tabs, as the desktop's terminal/terminal.tsx shows one, on power (a) (D57,
// crates/daemon/src/remote/terminal.rs): its list and New terminal, then one signature to type into a tab, which lasts
// until the phone leaves it. The Mac streams the shell's raw bytes; the desktop's own emulator (xterm, headless here)
// draws them into the screen shown as monospace lines, with a key row for what a phone keyboard lacks.
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import type { Frame } from "../../../app/shared/client";
import { ANSI, bytesOf, TERMINAL_WORDS } from "../../../app/shared/terminal";
import { ChevronRight, Dock } from "../../../app/ui/src/icons";
import { DialogButton } from "../Button";
import { forMac, newId } from "../compose/state";
import { ask, holdStream, request, send } from "../link";
import { termHandlers } from "../mac/mac";
import { refusal } from "../powers/powers";
import { color, colorOf, fontWeight, mono, radius, space, spacing, text } from "../theme";
import { ErrorLine } from "../thread/rows/parts";
import { Line, Sheet, st as sheet } from "./Sheet";
import type { IBufferCell, Terminal as Term } from "@xterm/headless";
import { isMac } from "../pair/pair";
import { macWord } from "../../../app/shared/files";

// xterm reads the browser's name as it loads; React Native has none.
const nav = globalThis.navigator as { userAgent?: string; platform?: string };
nav.userAgent ??= "";
nav.platform ??= "";
const { Terminal } = require("@xterm/headless") as typeof import("@xterm/headless");

const FONT = text.xs.fontSize;
const LINE = Math.round(FONT * 1.2);
// Menlo's advance is 0.6 of its size.
const CELL = FONT * 0.6;

/** The terminal size the sheet shows whole at this window's size. */
export function phoneSize({ width, height }: { width: number; height: number }) {
  return { cols: Math.max(20, Math.floor((width - space(18)) / CELL)), rows: Math.max(8, Math.floor((height * 0.45) / LINE)) };
}

/** A terminal tab; `fresh`: a new one, not yet made on the Mac. */
type Tab = { id: string; name: string; fresh?: boolean };

/** The session's terminal tabs, in the Mac's order, named as its tab bar does; New terminal is one more, made once signed for. */
export function Terminals({ id, onOpen, onClose }: { id: string; onOpen: (tab: Tab) => void; onClose: () => void }) {
  const { run } = forMac();
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const named = (n: number, of: number) => (of > 1 ? `${TERMINAL_WORDS.name} ${n + 1}` : TERMINAL_WORDS.name);
  useEffect(() => {
    void run(["tabs", id]).then((reply) => {
      if (!reply.ok) return setError(refusal(reply));
      const ids = (reply.tabs as { id: string; kind: string }[]).filter((tab) => tab.kind === "terminal").map((tab) => tab.id);
      setTabs(ids.map((tab, n) => ({ id: tab, name: named(n, ids.length) })));
    });
  }, [id]);
  const add = () => onOpen({ id: `t-${newId()}`, name: named((tabs ?? []).length, (tabs ?? []).length + 1), fresh: true });
  return (
    <Sheet title={TERMINAL_WORDS.name} onClose={onClose} footer={error ? undefined : <DialogButton title={TERMINAL_WORDS.new} variant="soft" disabled={!tabs} onPress={add} />}>
      {tabs?.length === 0 ? <Text style={sheet.muted}>{TERMINAL_WORDS.none}</Text> : null}
      {tabs?.map((tab) => (
        <Line key={tab.id} icon={<Dock className="size-icon-sm text-muted-foreground" />} end={<ChevronRight className="size-icon-sm text-muted-foreground" />} onPress={() => onOpen(tab)} label={tab.name}>
          <Text style={sheet.lineText}>{tab.name}</Text>
        </Line>
      ))}
      <ErrorLine error={error} />
    </Sheet>
  );
}

type Run = { text: string; color?: string; background?: string; bold: boolean };

// The theme's 16, then xterm's 256-colour palette beyond them, as the desktop's xterm gets from its theme.
const PALETTE = [...ANSI.map((name) => colorOf(name)), ...ANSI.map((name) => colorOf(name.replace("ansi-", "ansi-bright-")))];
function paint(cell: IBufferCell, fg: boolean): string | undefined {
  if (fg ? cell.isFgDefault() : cell.isBgDefault()) return undefined;
  const value = fg ? cell.getFgColor() : cell.getBgColor();
  if (fg ? cell.isFgRGB() : cell.isBgRGB()) return `#${value.toString(16).padStart(6, "0")}`;
  // shortcut: the 256-colour cube and greys show in the default colour, until a tool on the phone needs them.
  return PALETTE[value];
}

/** The screen as runs of one look a line, the cursor drawn inverse. */
function screenOf(t: Term, cursor: boolean): Run[][] {
  const buffer = t.buffer.active;
  const cell = buffer.getNullCell();
  const lines: Run[][] = [];
  for (let y = 0; y < t.rows; y++) {
    const line = buffer.getLine(buffer.baseY + y);
    const runs: Run[] = [];
    for (let x = 0; line && x < t.cols; x++) {
      if (!line.getCell(x, cell) || cell.getWidth() === 0) continue;
      let [fg, bg] = [paint(cell, true), paint(cell, false)];
      if (Boolean(cell.isInverse()) !== (cursor && x === buffer.cursorX && y === buffer.cursorY)) [fg, bg] = [bg ?? color.terminalBackground, fg ?? color.terminalForeground];
      const bold = Boolean(cell.isBold());
      const last = runs.at(-1);
      if (last && last.color === fg && last.background === bg && last.bold === bold) last.text += cell.getChars() || " ";
      else runs.push({ text: cell.getChars() || " ", color: fg, background: bg, bold });
    }
    lines.push(runs);
  }
  return lines;
}

const arrow = (t: Term, key: string) => (t.modes.applicationCursorKeysMode ? `\x1bO${key}` : `\x1b[${key}`);
const KEYS: [string, (t: Term) => string][] = [
  ["Esc", () => "\x1b"],
  ["Tab", () => "\t"],
  ["←", (t) => arrow(t, "D")],
  ["↑", (t) => arrow(t, "A")],
  ["↓", (t) => arrow(t, "B")],
  ["→", (t) => arrow(t, "C")],
];
/** A frame with no answer to wait for (an ack, a stop); not connected, there is no one to tell. */
function tell(frame: object) {
  try {
    send(frame);
  } catch {
    // The stream ended, and the grant with it.
  }
}

/** Ctrl and a letter (or @ [ \ ] ^ _): its control code; anything else as typed. */
const control = (typed: string) => (/^[@-_a-z]$/i.test(typed) ? String.fromCharCode(typed.toUpperCase().charCodeAt(0) & 0x1f) : typed);

/**
 * One terminal, live: the Mac's log replayed into the emulator, then followed, each drawn chunk acked so the Mac sends
 * no faster than it is drawn; offered the phone's size once it starts. Keys go only while the grant lasts: leaving
 * (this sheet closing, a new tab's start still out too) ends it on the Mac. Restart starts a new shell once this one ended, under the same grant.
 */
export function TerminalScreen({ id, tab, name, start, onClose, onClosed }: { id: string; tab: string; name: string; /** A new tab's shell to start first, under its grant. */ start?: string[]; onClose: () => void; onClosed: () => void }) {
  const term = `term-${tab}`;
  const size = phoneSize(useWindowDimensions());
  const xterm = useRef<Term>(null);
  xterm.current ??= new Terminal({ cols: size.cols, rows: size.rows, allowProposedApi: true, scrollback: 0 });
  const spawn = useRef<number>(undefined);
  const [screen, setScreen] = useState<Run[][]>([]);
  const [state, setState] = useState<"loading" | "closed" | "live" | "exited">("loading");
  const [error, setError] = useState<string | null>(null);
  const [ctrl, setCtrl] = useState(false);
  const [closing, setClosing] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Its grant and watch are the open stream's: the stream doesn't move to a better way while it shows [D11].
  useEffect(() => holdStream(), []);

  useEffect(() => {
    const t = xterm.current!;
    let mine = 0;
    let sized = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const draw = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setScreen(screenOf(t, spawn.current !== undefined)), 30);
    };
    // Sizes, starts and ends apply after the bytes before them are drawn: xterm writes later.
    const inOrder = (apply: () => void) => t.write("", () => (apply(), draw()));
    const handler = (frame: Frame) => {
      if (frame.watch !== mine) return;
      if (frame.reset) return void (mine = watch());
      if (frame.error) return setError(frame.error === "not_found" ? TERMINAL_WORDS.gone : refusal(frame));
      if (frame.start) {
        const { spawn: started, cols, rows } = frame.start;
        inOrder(() => {
          spawn.current = started;
          t.reset();
          t.resize(cols, rows);
          setState("live");
          // Once: the Mac's own pane may size it back, and the phone then shows it as the Mac has it.
          if (!sized && (cols !== size.cols || rows !== size.rows)) void ask({ op: "resize", session: term, spawn: started, cols: size.cols, rows: size.rows }).catch(() => {});
          sized = true;
        });
      } else if (frame.resize) inOrder(() => t.resize(frame.resize.cols, frame.resize.rows));
      else if (frame.exited) inOrder(() => ((spawn.current = undefined), setState("exited")));
      else if (frame.data) {
        const bytes = bytesOf(frame.data);
        t.write(bytes, () => {
          tell({ op: "term_ack", term, bytes: bytes.length });
          draw();
        });
      }
    };
    termHandlers.add(handler);
    const watch = () => {
      try {
        return request({ op: "terminal", session: term }, (reply) => {
          if (!reply.ok) setError(reply.error === "not_found" ? TERMINAL_WORDS.gone : refusal(reply));
          else if (!reply.found) setState("closed");
        });
      } catch {
        setError(refusal({ error: "closed" }));
        return 0;
      }
    };
    let gone = false;
    if (!start) mine = watch();
    else void forMac().run(start).then((reply) => gone || (reply.ok ? (mine = watch()) : setError(refusal(reply))));
    return () => {
      gone = true;
      clearTimeout(timer);
      termHandlers.delete(handler);
      // Leaving the terminal ends its grant on the Mac.
      tell({ op: "terminal", session: term, stop: true });
    };
  }, [term]);

  const type = (bytes: string) => {
    if (spawn.current === undefined || !bytes) return;
    void ask({ op: "keys", session: term, spawn: spawn.current, bytes }).then(
      (reply) => setError(reply.ok ? null : refusal(reply)),
      () => setError(refusal({ error: "closed" })),
    );
  };
  const typed = (words: string) => {
    if (!ctrl) return type(words);
    setCtrl(false);
    type(control(words[0] ?? "") + words.slice(1));
  };
  const close = () =>
    Alert.alert(`${TERMINAL_WORDS.close}?`, `Its shell stops on your ${macWord(isMac())}, with what is running in it.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Close",
        style: "destructive",
        onPress: () => {
          setClosing(true);
          void forMac()
            .run(["tabs", id, "close", tab])
            .then((reply) => (reply.ok ? onClosed() : (setClosing(false), setError(refusal(reply)))));
        },
      },
    ]);
  // The new shell's start comes down the same watch, and the screen starts over with it.
  const restart = () => void forMac().run(["terminal", id, "restart", tab, String(size.cols), String(size.rows)]).then((reply) => setError(reply.ok ? null : refusal(reply)));
  const live = state === "live";
  return (
    <Sheet
      title={name}
      onClose={onClose}
      footer={
        <>
          <DialogButton title={TERMINAL_WORDS.close} variant="ghost" disabled={closing} onPress={close} />
          {state === "exited" ? <DialogButton title={TERMINAL_WORDS.restart} onPress={restart} /> : null}
        </>
      }
    >
      <View style={st.screen}>
        <ScrollView horizontal bounces={false} contentContainerStyle={st.lines}>
          <View accessible accessibilityLabel={`${name}: ${screen.map((runs) => runs.map((run) => run.text).join("").trimEnd()).filter(Boolean).join("\n")}`}>
            {screen.map((runs, y) => (
              <Text key={y} style={st.line}>
                {runs.map((run, n) => (
                  <Text key={n} style={{ color: run.color, backgroundColor: run.background, fontWeight: run.bold ? fontWeight.semibold : undefined }}>{run.text}</Text>
                ))}
              </Text>
            ))}
          </View>
        </ScrollView>
        {state === "closed" || state === "loading" ? <Text style={st.over}>{TERMINAL_WORDS.starting}</Text> : null}
      </View>
      {state === "exited" ? <Text style={sheet.muted}>{TERMINAL_WORDS.ended}</Text> : null}
      <View style={st.keys}>
        <DialogButton title="Ctrl" size="sm" variant={ctrl ? "default" : "soft"} disabled={!live} onPress={() => setCtrl(!ctrl)} />
        {KEYS.map(([title, bytes]) => (
          <DialogButton key={title} title={title} size="sm" variant="soft" disabled={!live} onPress={() => type(ctrl ? (setCtrl(false), control(bytes(xterm.current!))) : bytes(xterm.current!))} />
        ))}
      </View>
      <TextInput
        ref={input}
        style={st.input}
        editable={live}
        // Each change goes at once, as a key does; the field is only where the keyboard types.
        onChangeText={(words) => (input.current?.clear(), typed(words))}
        onKeyPress={({ nativeEvent }) => nativeEvent.key === "Backspace" && type("\x7f")}
        onSubmitEditing={() => type("\r")}
        submitBehavior="submit"
        placeholder={`Type into ${name}`}
        accessibilityLabel={`Type into ${name}`}
        placeholderTextColor={color.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        keyboardType="ascii-capable"
        returnKeyType="send"
      />
      <ErrorLine error={error} />
    </Sheet>
  );
}

const st = StyleSheet.create({
  screen: { borderRadius: radius.control, backgroundColor: color.terminalBackground, borderWidth: 1, borderColor: color.border, overflow: "hidden" },
  lines: { padding: space(2) },
  line: { fontFamily: mono, fontSize: FONT, lineHeight: LINE, color: color.terminalForeground },
  over: { ...text.sm, position: "absolute", top: space(4), alignSelf: "center", color: color.mutedForeground },
  keys: { flexDirection: "row", flexWrap: "wrap", gap: space(1.5) },
  input: { ...text.sm, fontFamily: mono, minHeight: spacing.controlSm, borderRadius: radius.control, backgroundColor: color.fill, paddingHorizontal: space(2.5), color: color.foreground },
});
