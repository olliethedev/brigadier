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

/** What the web view shows now: its address (on the stand-in host), title, whether it can go back, and a load's error. */
export type Page = { url: string; title: string; back: boolean; error?: string };
export type SiteViewHandle = { reload(): Promise<void>; back(): Promise<void> };
/** The page's host as the web view names it: as long as "localhost", which the proxy swaps it for both ways. */
export const HOST = "brig.test";

export const SiteView = requireNativeViewManager("Site") as ComponentType<
  ViewProps & { session: string; url: string; onPage?: (e: { nativeEvent: Page }) => void; ref?: Ref<SiteViewHandle> }
>;
