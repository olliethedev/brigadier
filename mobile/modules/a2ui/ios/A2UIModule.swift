import ExpoModulesCore
import WebKit

public class A2UIModule: Module {
    public func definition() -> ModuleDefinition {
        Name("BrigadierA2UI")

        View(A2UIView.self) {
            Events("onHeight", "onAction", "onDraft", "onLink", "onError")
            Prop("input") { (view: A2UIView, input: String) in view.show(input) }
        }
    }
}

/// A cell in the thread: one bundled document with a nonpersistent store and no in-page navigation.
final class A2UIView: ExpoView, WKNavigationDelegate {
    let onHeight = EventDispatcher()
    let onAction = EventDispatcher()
    let onDraft = EventDispatcher()
    let onLink = EventDispatcher()
    let onError = EventDispatcher()

    private static let page = Bundle.main.url(forResource: "BrigadierA2UI", withExtension: "bundle")
        .flatMap(Bundle.init(url:))?.url(forResource: "embed", withExtension: "html")
    private var web: WKWebView?
    private var initialLoad = true
    private var ready = false
    private var input = ""

    func show(_ input: String) {
        guard !input.isEmpty, input != self.input else { return }
        self.input = input
        if web != nil { return renderInput() }
        guard let page = Self.page else { return onError() }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.dataDetectorTypes = []
        config.userContentController.add(MessageHandler(view: self), name: "brigadierA2ui")
        config.userContentController.addUserScript(WKUserScript(
            source: "window.ReactNativeWebView = { postMessage: value => window.webkit.messageHandlers.brigadierA2ui.postMessage(value) };",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))

        let web = WKWebView(frame: bounds, configuration: config)
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        addSubview(web)
        self.web = web
        web.loadFileURL(page, allowingReadAccessTo: page)
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in
            if let self, !self.ready { self.onError() }
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        web?.frame = bounds
    }

    private func renderInput() {
        guard ready else { return }
        web?.callAsyncJavaScript("window.brigadierA2ui.update(JSON.parse(input))", arguments: ["input": input], in: nil, in: .page) { [weak self] result in
            if case .failure = result { self?.onError() }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard initialLoad, action.navigationType == .other, action.targetFrame?.isMainFrame == true,
              action.request.url == Self.page else { return decisionHandler(.cancel) }
        initialLoad = false
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { onError() }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { onError() }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { onError() }

    fileprivate func receive(_ message: WKScriptMessage) {
        guard message.webView === web, message.frameInfo.isMainFrame,
              message.frameInfo.request.url == Self.page,
              let body = message.body as? String, body.utf8.count <= 256 * 1024,
              let json = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
              let type = json["type"] as? String else { return }
        if type == "ready", !ready {
            ready = true
            return renderInput()
        }
        guard ready else { return }
        switch type {
        case "height":
            if let height = json["height"] as? Double, height.isFinite, height >= 0 {
                let limit = 6000.0
                web?.scrollView.isScrollEnabled = height > limit
                onHeight(["height": min(ceil(height), limit)])
            }
        case "action":
            if let action = json["action"] as? [String: Any] { onAction(["action": action]) }
        case "draft":
            if let draft = json["draft"], draft is NSNull || draft is [String: Any] { onDraft(["draft": draft]) }
        case "link":
            if let url = json["url"] as? String, let link = URL(string: url), link.scheme == "https", link.host != nil {
                onLink(["url": link.absoluteString])
            }
        case "error": onError()
        default: break
        }
    }
}

private final class MessageHandler: NSObject, WKScriptMessageHandler {
    // The web view retains its message handler.
    private weak var view: A2UIView?

    init(view: A2UIView) { self.view = view }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        view?.receive(message)
    }
}
