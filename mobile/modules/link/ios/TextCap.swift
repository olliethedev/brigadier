import ExpoModulesCore
import UIKit

// The phone's text grows with Dynamic Type up to its largest normal step; the accessibility steps read as that one
// [D159]. React Native's text reads the app's size, UIKit's and SwiftUI's their window's traits: both are capped.
public class TextCap: ExpoAppDelegateSubscriber {
  static func capped(_ size: UIContentSizeCategory) -> UIContentSizeCategory {
    size.isAccessibilityCategory ? .extraExtraExtraLarge : size
  }

  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    if let system = class_getInstanceMethod(UIApplication.self, #selector(getter: UIApplication.preferredContentSizeCategory)),
       let ours = class_getInstanceMethod(UIApplication.self, #selector(getter: UIApplication.cappedContentSizeCategory)) {
      method_exchangeImplementations(system, ours)
    }
    for name in [UIContentSizeCategory.didChangeNotification, UIWindow.didBecomeKeyNotification, UIWindow.didBecomeVisibleNotification] {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in Self.capWindows() }
    }
    return true
  }

  static func capWindows() {
    guard #available(iOS 17.0, *) else { return }
    let size = UIApplication.shared.preferredContentSizeCategory
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      // Set, never read: reading one not set yet throws.
      for window in scene.windows { window.traitOverrides.preferredContentSizeCategory = size }
    }
  }
}

extension UIApplication {
  // Swapped with the system's getter: calling it here calls the system's.
  @objc var cappedContentSizeCategory: UIContentSizeCategory { TextCap.capped(cappedContentSizeCategory) }
}
