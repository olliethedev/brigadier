// S.6's looks for the owner to pick (simulator.md "Several device views at once", D54): each look's options side by
// side on fake devices, ?s=<look>; with none, a list of them. Not the app: nothing here reaches a daemon or a helper.
import { type ReactNode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import "./mockup.css";
import { Button } from "../../src/components/button";
import { cx } from "../../src/components/cx";
import { DeviceFrame, type Shape } from "../../src/device/frame";
import { EmptyState } from "../../src/components/empty-state";
import { TooltipIconButton } from "../../src/components/icon-button";
import { itemClasses, menuSurface, MenuRow, DropdownMenuLabel } from "../../src/components/menu";
import { TooltipProvider } from "../../src/components/tooltip";
import {
  ArrowLeft,
  ArrowRotateCw,
  Check,
  ChevronDown,
  ChevronRight,
  DotsHorizontal,
  ExternalLink,
  House,
  Minus,
  Phone,
  Plus,
  X,
} from "../../src/icons";
import { Camera } from "../../src/icons/browser";
import { MinimizeRight } from "../../src/icons/note";

type Platform = "ios" | "android";
type Fake = { name: string; os: string; platform: Platform; holder?: string };
const IPHONE: Fake = { name: "iPhone 17 Pro", os: "iOS 27.2", platform: "ios", holder: "Claude · Checkout flow" };
const SE: Fake = { name: "iPhone SE (3rd generation)", os: "iOS 27.2", platform: "ios" };
const PIXEL: Fake = { name: "Medium Phone", os: "Android 16", platform: "android", holder: "Codex · Login bug" };

/** A drawn app screen where the live canvas goes, in the theme's tokens. */
function Screen({ platform, title = platform === "ios" ? "Settings" : "Inbox" }: { platform: Platform; title?: string }) {
  const rows = platform === "ios" ? ["Wi-Fi", "Bluetooth", "Cellular", "Notifications", "Sounds", "Focus", "Screen Time", "General", "Display"] : ["Ada Lovelace", "Grace Hopper", "Alan Turing", "Katherine Johnson", "Linus T.", "Margaret H.", "Tim B-L"];
  return (
    <div className="flex size-full flex-col bg-background text-[9px]">
      <div className="flex justify-between px-4 pt-2 font-semibold">
        <span>9:41</span>
        <span>100%</span>
      </div>
      <p className={cx("px-3 pt-3 pb-2 font-semibold", platform === "ios" ? "text-base" : "text-sm")}>{title}</p>
      <ul className="flex flex-col">
        {rows.map((row) => (
          <li key={row} className="flex items-center gap-2 border-b border-divider px-3 py-2">
            {platform === "android" && <span className="size-4 shrink-0 rounded-full bg-muted" />}
            {row}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The phone's frame, as S.3's tab draws it; a state with no screen shows inside it (D5). */
function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("relative flex aspect-9/19 shrink-0 overflow-hidden rounded-alert border-4 border-muted bg-surface-under", className)}>{children}</div>;
}

/** Under the phone: Home, Rotate, Screenshot, Record; Back first on Android. */
function Pill({ platform, attached }: { platform: Platform; attached?: boolean }) {
  return (
    <div className={cx("flex items-center gap-0.5 p-0.5", attached ? "w-full justify-center border-t border-divider pt-1" : "rounded-capsule border border-border bg-menu shadow-overlay")}>
      {platform === "android" && (
        <TooltipIconButton tooltip="Back" size="icon-md" className="rounded-capsule">
          <ArrowLeft />
        </TooltipIconButton>
      )}
      <TooltipIconButton tooltip="Home" shortcut="⇧⌘H" size="icon-md" className="rounded-capsule">
        <House />
      </TooltipIconButton>
      <TooltipIconButton tooltip="Rotate right" shortcut="⌘→" size="icon-md" className="rounded-capsule">
        <ArrowRotateCw />
      </TooltipIconButton>
      <TooltipIconButton tooltip="Save screenshot" shortcut="⌘S" size="icon-md" className="rounded-capsule">
        <Camera />
      </TooltipIconButton>
      <TooltipIconButton tooltip="Record video" shortcut="⌘R" size="icon-md" className="rounded-capsule">
        <svg viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="5" className="fill-destructive" /></svg>
      </TooltipIconButton>
    </div>
  );
}

const icon = (tooltip: string, glyph: ReactNode, shortcut?: string) => (
  <TooltipIconButton tooltip={tooltip} shortcut={shortcut} size="icon-md">
    {glyph}
  </TooltipIconButton>
);
const HOLDER_DOT = <span className="size-1.5 shrink-0 rounded-full bg-success" />;

/** The device picker's trigger: its name and OS with a chevron. */
function PickerTrigger({ d, open }: { d: Fake; open?: boolean }) {
  return (
    <button type="button" className={cx("flex min-w-0 items-center gap-1 rounded-control px-1.5 py-1 text-label hover:bg-fill", open && "bg-fill")}>
      <span className="truncate font-medium">{d.name}</span>
      <span className="shrink-0 text-muted-foreground">{d.os}</span>
      <ChevronDown className="size-icon-sm shrink-0 text-muted-foreground" />
    </button>
  );
}

const MENUS = ["Edit", "Device", "View"];
/** A menu row like Claude's: Edit, Device, View, then the zoom buttons. */
function MenuBar({ open }: { open?: string }) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-0.5 px-1.5 text-label">
      {MENUS.map((m) => (
        <button key={m} type="button" className={cx("rounded-control px-2 py-1 hover:bg-fill", open === m && "bg-fill")}>
          {m}
        </button>
      ))}
      <div className="flex-1" />
      {icon("Zoom out", <Minus />, "⌘−")}
      <button type="button" className="rounded-control bg-fill px-1.5 py-1 text-xs">Fit</button>
      <button type="button" className="rounded-control px-1.5 py-1 text-xs text-muted-foreground">1×</button>
      {icon("Zoom in", <Plus />, "⌘+")}
    </div>
  );
}

/** One device card. "a": Claude's two rows (picker and icons; menus and zoom) with a floating pill. "b": one line
 * with the holder and a "…" menu, the pill on the card's foot. */
function Card({ d, look = "a", screen, menu, picker, className, phone = "w-[204px]", off }: { d: Fake; look?: "a" | "b"; screen?: ReactNode; menu?: string; picker?: boolean; className?: string; phone?: string; off?: boolean }) {
  const grey = off ? "opacity-disabled pointer-events-none" : undefined;
  return (
    <div className={cx("flex min-w-0 flex-col rounded-card border border-border bg-background", className)}>
      {look === "a" ? (
        <>
          <div className="flex h-9 shrink-0 items-center gap-1 border-b border-divider px-1.5">
            <span className="cursor-grab px-0.5 text-muted-foreground">⠿</span>
            <PickerTrigger d={d} open={picker} />
            <div className="flex-1" />
            {icon("Picture in picture", <MinimizeRight />, "⌥⌘P")}
            {icon("Close", <X />)}
          </div>
          {d.holder && (
            <div className="flex items-center gap-1.5 px-3 pt-1.5 text-xs text-muted-foreground">
              {HOLDER_DOT}
              <span className="truncate">{d.holder}</span>
            </div>
          )}
          <div className={grey}>
            <MenuBar open={menu} />
          </div>
        </>
      ) : (
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-divider px-1.5">
          <span className="cursor-grab px-0.5 text-muted-foreground">⠿</span>
          <PickerTrigger d={d} open={picker} />
          {d.holder && (
            <span className="flex min-w-0 items-center gap-1 rounded-capsule bg-fill px-2 py-0.5 text-xs text-muted-foreground">
              {HOLDER_DOT}
              <span className="truncate">{d.holder.split(" · ")[0]}</span>
            </span>
          )}
          <div className="flex-1" />
          <TooltipIconButton tooltip="More" size="icon-md" className={cx(menu && "bg-fill")}>
            <DotsHorizontal />
          </TooltipIconButton>
          {icon("Close", <X />)}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4">
        <Frame className={phone}>{screen ?? <Screen platform={d.platform} />}</Frame>
        {look === "a" && (
          <div className={grey}>
            <Pill platform={d.platform} />
          </div>
        )}
      </div>
      {look === "b" && <Pill platform={d.platform} attached />}
    </div>
  );
}

/** A menu drawn open, with the house menu's surface and rows. */
type Row = { title: string; hint?: string; sub?: boolean; check?: boolean; dot?: boolean; icon?: ReactNode; red?: boolean } | "-" | { label: string };
function StaticMenu({ rows, className, hot }: { rows: Row[]; className?: string; hot?: number }) {
  return (
    <div className={cx(menuSurface, "w-64", className)}>
      {rows.map((row, at) =>
        row === "-" ? (
          <div key={at} className="mx-1 my-1 h-px bg-border" />
        ) : "label" in row ? (
          <DropdownMenuLabel key={at}>{row.label}</DropdownMenuLabel>
        ) : (
          <div key={at} className={cx(itemClasses, at === hot && "bg-fill", row.red && "text-destructive")}>
            <MenuRow
              icon={row.icon ?? (row.check ? <Check /> : row.dot ? <span className="size-1.5 rounded-full bg-success" /> : null)}
              title={row.title}
              hint={row.sub ? <ChevronRight className="size-icon-sm" /> : row.hint}
            />
          </div>
        ),
      )}
    </div>
  );
}

/** Brigadier's window around a look: the title bar and tab strip, the sidebar, the chat, and what goes right of it. */
function Window({ children, right, w = 1080, h = 700, chat = true, className }: { children?: ReactNode; right?: ReactNode; w?: number; h?: number; chat?: boolean; className?: string }) {
  return (
    <div className={cx("relative flex shrink-0 flex-col overflow-hidden rounded-alert border border-border bg-background shadow-overlay", className)} style={{ width: w, height: h }}>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-divider bg-chrome px-3">
        <Lights />
        <span className="ms-24 rounded-control bg-fill px-3 py-1 text-xs">Checkout flow</span>
        <span className="px-3 py-1 text-xs text-muted-foreground">Login bug</span>
        <div className="flex-1" />
        <span className="flex size-7 items-center justify-center rounded-full bg-fill">
          <Phone className="size-icon-md" />
        </span>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-44 shrink-0 border-e border-divider bg-sidebar p-3 text-xs text-muted-foreground">
          {["Checkout flow", "Login bug", "Onboarding sound", "Release notes"].map((s, at) => (
            <p key={s} className={cx("rounded-control px-2 py-1.5", at === 0 && "bg-fill text-foreground")}>
              {s}
            </p>
          ))}
        </div>
        {chat && <Chat />}
        {right}
      </div>
      {children}
    </div>
  );
}
const Lights = () => (
  <span className="flex gap-2">
    {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
      <span key={c} className="size-3 rounded-full" style={{ background: c }} />
    ))}
  </span>
);
function Chat() {
  return (
    <div className="flex min-w-60 flex-1 flex-col gap-3 p-5 text-sm">
      <p className="self-end rounded-card bg-bubble px-3 py-2">Fix the checkout total on both phones</p>
      <p className="text-chat-foreground">Booting iPhone 17 Pro and Medium Phone, then I'll tap through the cart and compare the totals.</p>
      <p className="text-muted-foreground">✳ sim tap e12 · sim snapshot</p>
      <div className="flex-1" />
      <div className="h-20 rounded-card border border-border bg-composer" />
    </div>
  );
}

/** A look's option, labelled, with a line on what it is. */
function Option({ letter, title, line, pick, children }: { letter: string; title: string; line: string; pick?: boolean; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <header>
        <h2 className="text-base font-semibold">
          {letter} · {title}
          {pick && <span className="ms-2 rounded-capsule bg-fill px-2 py-0.5 text-xs font-medium">Recommended</span>}
        </h2>
        <p className="text-sm text-muted-foreground">{line}</p>
      </header>
      {children}
    </section>
  );
}
const Side = ({ children }: { children: ReactNode }) => <div className="flex items-start gap-10 bg-mockup-stage p-8">{children}</div>;

const PANEL = "flex min-h-0 shrink-0 flex-col border-s border-divider bg-background";
function PanelHead({ children }: { children?: ReactNode }) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-divider px-2">
      <span className="px-1 text-label font-medium">Devices</span>
      {children}
      <div className="flex-1" />
      {icon("Expand", <ExternalLink className="rotate-0" />)}
    </div>
  );
}

/** Look 8's devices, each with the shape `sim_shape` read for it (D70); shapes.json is made by a script, not kept. */
function Frames() {
  const [shapes, setShapes] = useState<Record<string, Shape>>();
  useEffect(() => void fetch("./shapes.json").then((r) => r.json()).then(setShapes), []);
  if (!shapes) return <p className="p-8 text-sm text-muted-foreground">No shapes.json beside the page.</p>;
  const each = (name: string, width: number, extra?: { landscape?: boolean; dark?: boolean; off?: boolean }) => {
    const shape = shapes[name];
    const ios = !name.startsWith("Medium");
    return (
      <figure className="flex flex-col items-center gap-3">
        <DeviceFrame shape={shape} ios={ios} landscape={extra?.landscape} width={width}>
          {extra?.off ? (
            <InFrame title="Shut down" detail={`${name} isn't running.`} action="Boot" />
          ) : (
            <div className={cx("size-full", !extra?.dark && "theme-light")}>
              <Screen platform={ios ? "ios" : "android"} />
            </div>
          )}
        </DeviceFrame>
        <figcaption className="text-center text-xs text-muted-foreground">
          {name}
          <br />
          {shape.island ? "Dynamic Island" : shape.mask && !shape.home && shape.kind === "phone" && ios ? "notch, from its mask" : shape.home ? "home button" : shape.cutout ? "cut-out as the device reports it" : "no cut-out"}
        </figcaption>
      </figure>
    );
  };
  return (
    <div className="flex flex-col gap-10">
      <div className="flex items-end gap-10">
        {each("iPhone 17", 200)}
        {each("iPhone 17e", 194)}
        {each("iPhone SE (3rd generation)", 187)}
        {each("Medium Phone", 190)}
        {each("Medium Phone, punch-hole", 190)}
        {each("iPad Pro 11-inch (M5)", 330)}
        {each("iPad (9th generation)", 320)}
      </div>
      <div className="flex items-end gap-10">
        {each("iPhone 17e", 380, { landscape: true, dark: true })}
        {each("iPhone 17", 200, { off: true })}
        {each("Medium Phone, punch-hole", 380, { landscape: true, dark: true })}
      </div>
    </div>
  );
}

const LOOKS: Record<string, { title: string; page: ReactNode }> = {
  panel: {
    title: "1. The Devices panel with three devices",
    page: (
      <Side>
        <Option letter="A" title="Cards in a row" line="All three live side by side, each zoomed to fit; drag a card's ⠿ to reorder; + adds one." pick>
          <Window
            w={1240}
            right={
              <div className={cx(PANEL, "w-[800px]")}>
                <PanelHead>
                  <TooltipIconButton tooltip="Add a device" size="icon-md">
                    <Plus />
                  </TooltipIconButton>
                </PanelHead>
                <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2">
                  <Card d={IPHONE} className="w-[252px] shrink-0" phone="w-[189px]" />
                  <Card d={SE} className="w-[252px] shrink-0" phone="w-[189px]" />
                  <Card d={PIXEL} className="w-[252px] shrink-0" phone="w-[189px]" />
                </div>
              </div>
            }
          />
        </Option>
        <Option letter="B" title="Tabs with +" line="Claude's way: one device at a time, tabs to switch; side by side only through PiP or windows.">
          <Window
            w={900}
            right={
              <div className={cx(PANEL, "w-[420px]")}>
                <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-divider px-1.5 text-xs">
                  <span className="rounded-control bg-fill px-2.5 py-1.5 font-medium">iPhone 17 Pro</span>
                  <span className="px-2.5 py-1.5 text-muted-foreground">iPhone SE</span>
                  <span className="px-2.5 py-1.5 text-muted-foreground">Medium Phone</span>
                  {icon("Add a device", <Plus />)}
                </div>
                <Card d={IPHONE} className="m-2 flex-1 border-0" phone="w-[208px]" />
              </div>
            }
          />
        </Option>
      </Side>
    ),
  },
  card: {
    title: "2. The card: header and pill",
    page: (
      <Side>
        <Option letter="A" title="Claude's rows" line="Picker and icons; who holds it; Edit, Device, View and zoom; a floating pill under the phone." pick>
          <Card d={IPHONE} className="w-80" phone="w-[246px]" />
        </Option>
        <Option letter="B" title="One line" line="Name, OS and holder on one line; everything else in “…”; the pill on the card's foot.">
          <Card d={IPHONE} look="b" className="w-80" phone="w-[265px]" />
        </Option>
        <Option letter="A, Android" title="Same card" line="Back joins the pill; nothing else changes (D53).">
          <Card d={PIXEL} className="w-80" phone="w-[246px]" />
        </Option>
      </Side>
    ),
  },
  menus: {
    title: "3. The menus",
    page: (
      <Side>
        <Option letter="A" title="A menu row like Claude's" line="Edit, Device, View always in sight; Device open." pick>
          <div className="relative h-[640px] w-[600px]">
            <Card d={IPHONE} menu="Device" className="w-80" phone="w-[237px]" />
            <StaticMenu
              className="absolute top-[88px] left-[60px]"
              hot={0}
              rows={[
                { title: "Appearance", sub: true },
                { title: "Keyboard", sub: true },
                { title: "Add photos, videos or files…" },
                { title: "Slow animations" },
                { title: "Status bar", sub: true },
                "-",
                { title: "Picture in picture", hint: "⌥⌘P" },
                { title: "Open in new window", hint: "⌥⌘N" },
              ]}
            />
            <StaticMenu
              className="absolute top-[92px] left-[324px] w-56"
              rows={[{ title: "Light" }, { title: "Dark", check: true }, "-", { title: "Toggle", hint: "⇧⌘A" }]}
            />
          </div>
        </Option>
        <Option letter="B" title="One “…” menu" line="A quieter card; the three menus become submenus, with the moves beside them.">
          <div className="relative h-[640px] w-[600px]">
            <Card d={IPHONE} look="b" menu="…" className="w-80" phone="w-[256px]" />
            <StaticMenu
              className="absolute top-[40px] left-[100px]"
              hot={1}
              rows={[
                { title: "Edit", sub: true },
                { title: "Device", sub: true },
                { title: "View", sub: true },
                "-",
                { title: "Picture in picture", hint: "⌥⌘P" },
                { title: "Open in new window", hint: "⌥⌘N" },
                "-",
                { title: "Close" },
              ]}
            />
            <StaticMenu
              className="absolute top-[66px] left-[364px] w-60"
              rows={[{ title: "Appearance", sub: true }, { title: "Keyboard", sub: true }, { title: "Add photos, videos or files…" }, { title: "Slow animations" }, { title: "Status bar", sub: true }]}
            />
          </div>
        </Option>
      </Side>
    ),
  },
  picker: {
    title: "4. The device picker",
    page: (
      <Side>
        <Option letter="A" title="By state, like Claude's" line="Booted first with its dot, then what will boot; Add, Open in new window and Shut down last." pick>
          <div className="relative h-[600px] w-[420px]">
            <Card d={IPHONE} picker className="w-80" phone="w-[208px]" />
            <StaticMenu
              className="absolute top-[38px] left-[24px] w-80"
              rows={[
                { label: "Booted" },
                { title: "iPhone 17 Pro", hint: "iOS 27.2", check: true },
                { title: "Medium Phone", hint: "Android 16", dot: true },
                { label: "Available (will boot)" },
                { title: "iPhone SE (3rd generation)", hint: "iOS 27.2" },
                { title: "iPad Air 13-inch", hint: "iOS 27.2" },
                { title: "Pixel 9", hint: "Android 16" },
                "-",
                { title: "Add simulator…", icon: <Plus /> },
                { title: "Add emulator…", icon: <Plus /> },
                "-",
                { title: "Open in new window", hint: "⌥⌘N" },
                { title: "Shut down iPhone 17 Pro" },
              ]}
            />
          </div>
        </Option>
        <Option letter="B" title="By platform" line="iOS, then Android, each with its booted ones dotted; the same items at the end.">
          <div className="relative h-[600px] w-[420px]">
            <Card d={IPHONE} picker className="w-80" phone="w-[208px]" />
            <StaticMenu
              className="absolute top-[38px] left-[24px] w-80"
              rows={[
                { label: "iOS" },
                { title: "iPhone 17 Pro", hint: "27.2 · booted", check: true },
                { title: "iPhone SE (3rd generation)", hint: "27.2" },
                { title: "iPad Air 13-inch", hint: "27.2" },
                { label: "Android" },
                { title: "Medium Phone", hint: "16 · booted", dot: true },
                { title: "Pixel 9", hint: "16" },
                "-",
                { title: "Add simulator…", icon: <Plus /> },
                { title: "Add emulator…", icon: <Plus /> },
                "-",
                { title: "Open in new window", hint: "⌥⌘N" },
                { title: "Shut down iPhone 17 Pro" },
              ]}
            />
          </div>
        </Option>
      </Side>
    ),
  },
  pip: {
    title: "5. Picture in picture",
    page: (
      <Side>
        <Option letter="At rest" title="Floating over the chat" line="Just the phone, snapped to a corner; the chat takes the full width.">
          <Window w={900} h={640}>
            <Pip />
          </Window>
        </Option>
        <Option letter="Hover, resizing" title="Header on hover; an edge drags" line="Name, Expand (back to the panel), Open in new window, ✕; the edge being dragged lights up.">
          <Window w={900} h={640}>
            <Pip hover />
          </Window>
        </Option>
      </Side>
    ),
  },
  window: {
    title: "6. The detached window",
    page: (
      <Side>
        <Option letter="A" title="Our own header" line="The traffic lights sit in our header, as Brigadier's main window does; drag the header to move it." pick>
          <Detached own />
        </Option>
        <Option letter="B" title="The system's title bar" line="The system's bar with the device's name; our card header under it.">
          <Detached />
        </Option>
      </Side>
    ),
  },
  states: {
    title: "7. In-frame states",
    page: (
      <Side>
        <Option letter="Shut down" title="Boot inside the frame" line="The card stays where it was; menus and zoom go grey (D5).">
          <Card d={{ ...SE, holder: undefined }} off className="w-80" phone="w-[246px]" screen={<InFrame title="Shut down" detail="iPhone SE (3rd generation) isn't running. Agents can boot it too." action="Boot" />} />
        </Option>
        <Option letter="Shown elsewhere" title="Show here" line="The device is in its own window; this view rests until Show here brings it back.">
          <Card d={IPHONE} off className="w-80" phone="w-[246px]" screen={<InFrame title="Shown in its own window" detail="iPhone 17 Pro is open in a window of its own." action="Show here" glyph={ExternalLink} />} />
        </Option>
      </Side>
    ),
  },
  frames: {
    title: "8. The phone's frame from each device's data (D69, D70)",
    page: (
      <Side>
        <Option letter="A" title="Side buttons drawn" line="Each screen's own size, corners and cut-out from Xcode's device type or the running emulator; bezels and buttons by family. Second row: landscape, and Shut down in the frame." pick>
          <Frames />
        </Option>
      </Side>
    ),
  },
};

function InFrame({ title, detail, action, glyph = Phone }: { title: string; detail: string; action: string; glyph?: typeof Phone }) {
  return (
    <div className="m-auto flex w-full flex-col items-center px-5">
      <EmptyState variant="centered" icon={glyph} title={title} detail={detail} />
      <Button size="sm">{action}</Button>
    </div>
  );
}

function Pip({ hover }: { hover?: boolean }) {
  return (
    <div className={cx("group absolute end-4 top-14 flex flex-col overflow-hidden rounded-card bg-background shadow-overlay", hover ? "w-[220px] border-t-2 border-t-primary" : "w-[160px]")}>
      {hover && (
        <div className="flex h-8 cursor-grab items-center gap-0.5 border-b border-divider bg-menu px-1.5">
          <span className="min-w-0 flex-1 truncate text-xs font-medium">iPhone 17 Pro</span>
          {icon("Back to the panel", <MinimizeRight className="-scale-x-100" />, "⌥⌘P")}
          {icon("Open in new window", <ExternalLink />, "⌥⌘N")}
          {icon("Close", <X />)}
        </div>
      )}
      <Frame className="w-full border-0">
        <Screen platform="ios" />
      </Frame>
      {hover && <span className="absolute top-0 left-1/2 -translate-x-1/2 rounded-b-control bg-primary px-1.5 text-2xs text-primary-fg">↕</span>}
    </div>
  );
}

function Detached({ own }: { own?: boolean }) {
  return (
    <div className="relative flex w-[380px] flex-col overflow-hidden rounded-alert border border-border bg-background shadow-overlay">
      {own ? (
        <div className="flex h-10 shrink-0 items-center gap-1 border-b border-divider bg-chrome px-3">
          <Lights />
          <span className="ms-2 min-w-0 flex-1 truncate text-label font-medium">iPhone 17 Pro</span>
          <span className="text-xs text-muted-foreground">iOS 27.2</span>
          {icon("Back to Brigadier", <MinimizeRight className="-scale-x-100" />, "⌥⌘B")}
        </div>
      ) : (
        <div className="flex h-7 shrink-0 items-center border-b border-divider bg-chrome px-2.5">
          <Lights />
          <span className="flex-1 text-center text-xs font-semibold text-muted-foreground">iPhone 17 Pro — iOS 27.2</span>
        </div>
      )}
      {!own && (
        <div className="flex h-9 items-center gap-1 border-b border-divider px-1.5">
          <PickerTrigger d={IPHONE} />
          <div className="flex-1" />
          {icon("Back to Brigadier", <MinimizeRight className="-scale-x-100" />, "⌥⌘B")}
        </div>
      )}
      <div className="flex items-center gap-1.5 px-3 pt-1.5 text-xs text-muted-foreground">
        {HOLDER_DOT}
        {IPHONE.holder}
      </div>
      <MenuBar />
      <div className="flex flex-col items-center gap-3 p-4">
        <Frame className="w-[256px]">
          <Screen platform="ios" />
        </Frame>
        <Pill platform="ios" />
      </div>
    </div>
  );
}

const shown = new URLSearchParams(location.search).get("s");
const look = shown ? LOOKS[shown] : undefined;
createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    {look ? (
      <div className="flex min-h-screen w-max flex-col">
        <h1 className="px-8 pt-6 text-lg font-semibold">{look.title}</h1>
        {look.page}
      </div>
    ) : (
      <ul className="flex flex-col gap-1 p-6 text-sm">
        {Object.entries(LOOKS).map(([name, each]) => (
          <li key={name}>
            <a className="text-link" href={`?s=${name}`}>
              {each.title}
            </a>
          </li>
        ))}
      </ul>
    )}
  </TooltipProvider>,
);
