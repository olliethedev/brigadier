import ExpoModulesCore
import Network
import WebKit

/// The site preview's native side [D16]: the loopback proxy's connections as events for JS to carry,
/// and the web view that goes through it (iOS 17: WKWebsiteDataStore.proxyConfigurations).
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
            Events("onPage")
            Prop("session") { (view: SiteView, session: String) in view.session = session }
            Prop("url") { (view: SiteView, url: String) in view.url = url }
            AsyncFunction("reload") { (view: SiteView) in view.web?.reload() }
            AsyncFunction("back") { (view: SiteView) in view.web?.goBack() }
        }
    }
}

/// One in-memory store per session, kept while the app runs: two sessions' sites on the same port
/// never share cookies, cache or service workers. In memory, as T3 Code found a disk store kept an
/// old launch's proxy port on devices. Main thread only.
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

class SiteView: ExpoView, WKNavigationDelegate {
    let onPage = EventDispatcher()
    var session = "" { didSet { load() } }
    var url = "" { didSet { load() } }
    private(set) var web: WKWebView?
    private var loaded = ""

    private func load() {
        guard #available(iOS 17.0, *), !session.isEmpty, URL(string: url) != nil else { return }
        Proxy.shared.start { port in
            DispatchQueue.main.async {
                Stores.point(port)
                self.show()
            }
        }
    }

    @available(iOS 17.0, *)
    private func show() {
        if web == nil {
            let config = WKWebViewConfiguration()
            config.websiteDataStore = Stores.of(session)
            let web = WKWebView(frame: bounds, configuration: config)
            web.navigationDelegate = self
            web.allowsBackForwardNavigationGestures = true
            web.isInspectable = true
            addSubview(web)
            self.web = web
        }
        if loaded != url, let to = URL(string: url) {
            loaded = url
            web?.load(URLRequest(url: to))
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        web?.frame = bounds
    }

    private func report(_ error: Error?) {
        guard let web else { return }
        var page: [String: Any] = ["url": web.url?.absoluteString ?? "", "title": web.title ?? "", "back": web.canGoBack]
        if let error, (error as NSError).code != NSURLErrorCancelled { page["error"] = error.localizedDescription }
        onPage(page)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { report(nil) }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { report(nil) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { report(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { report(error) }
}
