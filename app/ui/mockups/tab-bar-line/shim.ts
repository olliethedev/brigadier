// Mockup only, loaded first: a stand-in for Electron's preload on real.html, drawn for Windows (?platform=linux for
// Linux). No native caption strip paints over a page in a browser, so it reads as a Mac's navigator, as a fake-platform
// dev run on a Mac does, for the app's own stand-in (FakeCaption) to draw it.
const platform = new URLSearchParams(location.search).get("platform") === "linux" ? "linux" : "win32";
Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
document.documentElement.dataset.platform = platform;
const bridge = { platform, onScroll: () => () => {} };
// Anything else answers nothing, ever: callable as an unsubscribe, awaitable as a reply that never comes.
const nothing = Object.assign(() => {}, { then: () => new Promise(() => {}) });
(window as unknown as { brigadier: unknown }).brigadier = new Proxy(bridge, { get: (target, key) => (key in target ? target[key as keyof typeof bridge] : key === "then" ? undefined : () => nothing) });
