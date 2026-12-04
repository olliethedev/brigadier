// S.6's looks for the owner to pick (simulator.md "Several device views at once", D54): each look's options side by
// side on fake devices, ?s=<look>; with none, a list of them. Not the app: nothing here reaches a daemon or a helper.
import { type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import "./mockup.css";
import { cx } from "../../src/components/cx";
import { TooltipIconButton } from "../../src/components/icon-button";
import { TooltipProvider } from "../../src/components/tooltip";
import { ExternalLink, Plus } from "../../src/icons";
import { IPHONE, SE, PIXEL, icon, Card, StaticMenu, Window, Option, Side, PANEL, PanelHead, Frames, InFrame, Pip, Detached } from "./parts";

const LOOKS: Record<string, { title: string; page: ReactNode }> = {
  panel: {
    title: "1. The Devices panel with three devices",
    page: (
      <Side>
        <Option letter="A" title="Cards in a row" line="All three live side by side, each zoomed to fit; drag a card's ⠿ to reorder; + adds one." pick>
          <Window
            size="w-310 h-175"
            right={
              <div className={cx(PANEL, "w-200")}>
                <PanelHead>
                  <TooltipIconButton tooltip="Add a device" size="icon-md">
                    <Plus />
                  </TooltipIconButton>
                </PanelHead>
                <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2">
                  <Card d={IPHONE} className="w-63 shrink-0" phone="w-47.25" />
                  <Card d={SE} className="w-63 shrink-0" phone="w-47.25" />
                  <Card d={PIXEL} className="w-63 shrink-0" phone="w-47.25" />
                </div>
              </div>
            }
          />
        </Option>
        <Option letter="B" title="Tabs with +" line="Claude's way: one device at a time, tabs to switch; side by side only through PiP or windows.">
          <Window
            size="w-225 h-175"
            right={
              <div className={cx(PANEL, "w-105")}>
                <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-divider px-1.5 text-xs">
                  <span className="rounded-control bg-fill px-2.5 py-1.5 font-medium">iPhone 17 Pro</span>
                  <span className="px-2.5 py-1.5 text-muted-foreground">iPhone SE</span>
                  <span className="px-2.5 py-1.5 text-muted-foreground">Medium Phone</span>
                  {icon("Add a device", <Plus />)}
                </div>
                <Card d={IPHONE} className="m-2 flex-1 border-0" phone="w-52" />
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
          <Card d={IPHONE} className="w-80" phone="w-61.5" />
        </Option>
        <Option letter="B" title="One line" line="Name, OS and holder on one line; everything else in “…”; the pill on the card's foot.">
          <Card d={IPHONE} look="b" className="w-80" phone="w-66.25" />
        </Option>
        <Option letter="A, Android" title="Same card" line="Back joins the pill; nothing else changes (D53).">
          <Card d={PIXEL} className="w-80" phone="w-61.5" />
        </Option>
      </Side>
    ),
  },
  menus: {
    title: "3. The menus",
    page: (
      <Side>
        <Option letter="A" title="A menu row like Claude's" line="Edit, Device, View always in sight; Device open." pick>
          <div className="relative h-160 w-150">
            <Card d={IPHONE} menu="Device" className="w-80" phone="w-59.25" />
            <StaticMenu
              className="absolute top-22 left-15"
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
              className="absolute top-23 left-81 w-56"
              rows={[{ title: "Light" }, { title: "Dark", check: true }, "-", { title: "Toggle", hint: "⇧⌘A" }]}
            />
          </div>
        </Option>
        <Option letter="B" title="One “…” menu" line="A quieter card; the three menus become submenus, with the moves beside them.">
          <div className="relative h-160 w-150">
            <Card d={IPHONE} look="b" menu="…" className="w-80" phone="w-64" />
            <StaticMenu
              className="absolute top-10 left-25"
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
              className="absolute top-16.5 left-91 w-60"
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
          <div className="relative h-150 w-105">
            <Card d={IPHONE} picker className="w-80" phone="w-52" />
            <StaticMenu
              className="absolute top-9.5 left-6 w-80"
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
          <div className="relative h-150 w-105">
            <Card d={IPHONE} picker className="w-80" phone="w-52" />
            <StaticMenu
              className="absolute top-9.5 left-6 w-80"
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
          <Window size="w-225 h-160">
            <Pip />
          </Window>
        </Option>
        <Option letter="Hover, resizing" title="Header on hover; an edge drags" line="Name, Expand (back to the panel), Open in new window, ✕; the edge being dragged lights up.">
          <Window size="w-225 h-160">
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
          <Card d={{ ...SE, holder: undefined }} off className="w-80" phone="w-61.5" screen={<InFrame title="Shut down" detail="iPhone SE (3rd generation) isn't running. Agents can boot it too." action="Boot" />} />
        </Option>
        <Option letter="Shown elsewhere" title="Show here" line="The device is in its own window; this view rests until Show here brings it back.">
          <Card d={IPHONE} off className="w-80" phone="w-61.5" screen={<InFrame title="Shown in its own window" detail="iPhone 17 Pro is open in a window of its own." action="Show here" glyph={ExternalLink} />} />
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
