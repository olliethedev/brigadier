import ExpoModulesCore
import Network
import WebKit

/// The site preview's native side [D16]: the loopback proxy's connections as events for JS to carry,
/// and the phone's browser page, whose local pages go through it (iOS 17: WKWebsiteDataStore.proxyConfigurations).
public class SiteModule: Module {
    public func definition() -> ModuleDefinition {
        Name("Site")
        Events("open", "data", "close")

        OnCreate {
            Proxy.shared.emit = { [weak self] name, body in self?.sendEvent(name, body) }
            Proxy.shared.onPort = { port in
                DispatchQueue.main.async { if #available(iOS 17.0, *) { Stores.point(port) } }
            }
        }

        Function("supported") { () -> Bool in
            if #available(iOS 17.0, *) { return true }
            return false
        }
        Function("deliver") { (cid: Int, b64: String, packed: Bool) in Proxy.shared.deliver(cid, b64, packed) }
        Function("end") { (cid: Int) in Proxy.shared.end(cid) }

        View(SiteView.self) {
            Events("onPage", "onLocal")
            Prop("session") { (view: SiteView, session: String) in view.session = session }
            Prop("url") { (view: SiteView, url: String) in view.url = url }
            AsyncFunction("reload") { (view: SiteView) in view.web?.reload() }
            AsyncFunction("back") { (view: SiteView) in view.web?.goBack() }
            AsyncFunction("forward") { (view: SiteView) in view.web?.goForward() }
            AsyncFunction("stop") { (view: SiteView) in view.web?.stopLoading() }
            AsyncFunction("go") { (view: SiteView, url: String) in
                guard let to = URL(string: url) else { return }
                view.allow(to)
                view.web?.load(URLRequest(url: to))
            }
        }
    }
}

/// One in-memory store per session, kept while the app runs: two sessions' sites on the same port
/// never share cookies, cache or service workers. In memory, since a disk store kept an old
/// launch's proxy port on devices. Main thread only.
@available(iOS 17.0, *)
enum Stores {
    private static var all: [String: WKWebsiteDataStore] = [:]
    private static var port: UInt16 = 0

    static func of(_ session: String) -> WKWebsiteDataStore {
        if let store = all[session] { return store }
        let store = WKWebsiteDataStore.nonPersistent()
        all[session] = store
        aim(store)
        return store
    }

    /// The listener's port, again after iOS took its socket: each store goes through it.
    static func point(_ to: UInt16) {
        port = to
        all.values.forEach(aim)
    }

    private static func aim(_ store: WKWebsiteDataStore) {
        guard let at = NWEndpoint.Port(rawValue: port), port != 0 else { return }
        var proxy = ProxyConfiguration(socksv5Proxy: .hostPort(host: "127.0.0.1", port: at))
        proxy.matchDomains = [Proxy.host]
        proxy.allowFailover = false
        proxy.applyCredential(username: Proxy.shared.user, password: Proxy.shared.password)
        store.proxyConfigurations = [proxy]
    }
}

/// A page of the phone's browser [phone D67, D69]: any web address loads straight from the internet; one
/// on the computer goes through the proxy as the stand-in host, on a port JS loaded once the computer
/// granted it (`url`, `go`). Every other way to a local host is stopped and told to JS (`onLocal`), which
/// asks for its grant, then loads it. The computer still checks each connection's port: this only routes
/// the asking. Before iOS 17 there is no proxy: web addresses only.
class SiteView: ExpoView, WKNavigationDelegate, WKUIDelegate {
    let onPage = EventDispatcher()
    let onLocal = EventDispatcher()
    var session = "" { didSet { load() } }
    var url = "" { didSet { load() } }
    private var granted = Set<Int>()
    private(set) var web: WKWebView?
    private var loaded = ""

    private func load() {
        guard !session.isEmpty, URL(string: url) != nil else { return }
        guard #available(iOS 17.0, *) else { return show() }
        Proxy.shared.start { port in
            DispatchQueue.main.async {
                Stores.point(port)
                self.show()
            }
        }
    }

    private func show() {
        if web == nil {
            let config = WKWebViewConfiguration()
            if #available(iOS 17.0, *) { config.websiteDataStore = Stores.of(session) } else { config.websiteDataStore = .nonPersistent() }
            let web = WKWebView(frame: bounds, configuration: config)
            web.navigationDelegate = self
            web.uiDelegate = self
            web.allowsBackForwardNavigationGestures = true
            web.isInspectable = true
            addSubview(web)
            self.web = web
        }
        if loaded != url, let to = URL(string: url) {
            loaded = url
            allow(to)
            web?.load(URLRequest(url: to))
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        web?.frame = bounds
    }

    private func report(_ error: Error?) {
        guard let web else { return }
        var page: [String: Any] = ["url": web.url?.absoluteString ?? "", "title": web.title ?? "", "back": web.canGoBack, "forward": web.canGoForward, "loading": web.isLoading]
        if let error, (error as NSError).code != NSURLErrorCancelled { page["error"] = error.localizedDescription }
        onPage(page)
    }

    /// A page on the stand-in host JS loads: the computer granted its port.
    func allow(_ to: URL) {
        if to.host?.lowercased() == Proxy.host { granted.insert(to.port ?? 80) }
    }

    /// Loopback names, as the desktop's `localUrl` (app/ui/src/browser/links.ts) has them.
    static func local(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        let v4 = parts.count == 4 && parts[0] == "127" && parts.allSatisfy { UInt8($0) != nil }
        return v4 || host == "localhost" || host.hasSuffix(".localhost") || host == "::1" || host == "[::1]" || host == "0.0.0.0"
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let to = action.request.url, let scheme = to.scheme?.lowercased() else { return decisionHandler(.allow) }
        let main = action.targetFrame?.isMainFrame ?? true
        // mailto:, tel: and an app's own links go to iOS, as Safari sends them.
        guard ["http", "https", "about", "blob", "data"].contains(scheme) else {
            decisionHandler(.cancel)
            if main { UIApplication.shared.open(to) }
            return
        }
        let host = to.host?.lowercased() ?? ""
        let port = to.port ?? (scheme == "https" ? 443 : 80)
        let stand = host == Proxy.host
        guard stand || Self.local(host) else { return decisionHandler(.allow) }
        if stand && scheme == "http" && granted.contains(port) { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        guard main else { return }
        var named = URLComponents(url: to, resolvingAgainstBaseURL: false)
        if stand { named?.host = "localhost" }
        onLocal(["url": named?.url?.absoluteString ?? to.absoluteString, "port": port])
    }

    /// A link that opens a new window (`target=_blank`) opens here, as the phone has one page.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil { webView.load(action.request) }
        return nil
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { report(nil) }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { report(nil) }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { report(nil) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { report(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { report(error) }
}
