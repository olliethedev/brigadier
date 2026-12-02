import { NativeModule, requireNativeModule, requireNativeViewManager } from "expo-modules-core";
import type { ComponentType, Ref } from "react";
import type { ViewProps } from "react-native";

/** The loopback proxy's connections, each carried over the link by JS (modules/site/ios/Proxy.swift) [D16]. */
declare class Site extends NativeModule<{
  /** The web view opened connection `cid` to the session's site on `port`. */
  open: (e: { cid: number; port: number }) => void;
  /** Bytes the web view sent on it, base64. */
  data: (e: { cid: number; b: string }) => void;
  /** The web view closed it. */
  close: (e: { cid: number }) => void;
}> {
  /** iOS 17 or later: the web view can go through the proxy. */
  supported(): boolean;
  /** The site's bytes for `cid`, base64; raw deflate when `packed`. */
  deliver(cid: number, b64: string, packed: boolean): void;
  /** The computer ended `cid`, or refused it. */
  end(cid: number): void;
}

export default requireNativeModule<Site>("Site");

/** What the web view shows now: its address (on the stand-in host), title, whether it can go back or forward, whether it's loading, and a load's error. */
export type Page = { url: string; title: string; back: boolean; forward?: boolean; loading?: boolean; error?: string };
/** `forward`, `stop` and `go` need the native build of phone D67: an older one rejects them. */
export type SiteViewHandle = { reload(): Promise<void>; back(): Promise<void>; forward(): Promise<void>; stop(): Promise<void>; go(url: string): Promise<void>; fit(): Promise<void> };
/** A way to a local host the view stopped (`url` named as localhost): its port isn't granted yet. */
export type Local = { url: string; port: number };
/** The page's host as the web view names it: as long as "localhost", which the proxy swaps it for both ways. */
export const HOST = "brig.test";

export const SiteView = requireNativeViewManager("Site") as ComponentType<
  ViewProps & {
    session: string;
    url: string;
    /** A mockup's page at the Mac's 1280 width, shrunk to fit; `desktop` and `html` need the native build of phone D139. */
    desktop?: boolean;
    /** A one-file page, sealed as the Mac's `mockup://`: no network. */
    html?: string;
    onPage?: (e: { nativeEvent: Page }) => void;
    onLocal?: (e: { nativeEvent: Local }) => void;
    ref?: Ref<SiteViewHandle>;
  }
>;
