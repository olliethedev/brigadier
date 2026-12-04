// CoreSimulator, loaded at run time from the user's Xcode: no private headers, every call through
// the Objective-C runtime, as idb's Xcode 27 code and serve-sim reach it.
import Foundation

enum Sim {
  static let coreSimulator = "/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator"

  static func developerDir() -> String {
    if let dir = ProcessInfo.processInfo.environment["DEVELOPER_DIR"], !dir.isEmpty { return dir }
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/bin/xcode-select")
    p.arguments = ["-p"]
    let pipe = Pipe()
    p.standardOutput = pipe
    p.standardError = FileHandle.nullDevice
    guard (try? p.run()) != nil else { return "/Applications/Xcode.app/Contents/Developer" }
    p.waitUntilExit()
    let dir = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
      .trimmingCharacters(in: .whitespacesAndNewlines)
    return dir.isEmpty ? "/Applications/Xcode.app/Contents/Developer" : dir
  }

  static let set: Result<NSObject, Failure> = {
    guard dlopen(coreSimulator, RTLD_NOW) != nil,
      let contextClass = NSClassFromString("SimServiceContext") as? NSObject.Type
    else { return .failure(Failure(words: "CoreSimulator didn't load: is Xcode installed?")) }
    let dir = developerDir()
    guard
      let context = contextClass.perform(
        NSSelectorFromString("sharedServiceContextForDeveloperDir:error:"), with: dir, with: nil)?
        .takeUnretainedValue() as? NSObject,
      let set = context.perform(NSSelectorFromString("defaultDeviceSetWithError:"), with: nil)?
        .takeUnretainedValue() as? NSObject
    else { return .failure(Failure(words: "CoreSimulator gave no device set for \(dir).")) }
    return .success(set)
  }()

  /// SimulatorKit, for the display: in Xcode 27 under SharedFrameworks, before it under the developer folder.
  static let kit: Void = {
    let dev = developerDir()
    for path in [
      "\(dev)/../SharedFrameworks/SimulatorKit.framework/SimulatorKit",
      "\(dev)/Library/PrivateFrameworks/SimulatorKit.framework/SimulatorKit",
    ] where dlopen(path, RTLD_NOW) != nil { break }
  }()

  static func coreSimulatorVersion() throws -> String {
    _ = try set.get()
    guard let cls = NSClassFromString("SimDevice") else { throw Failure(words: "CoreSimulator has no SimDevice.") }
    return Bundle(for: cls).infoDictionary?["CFBundleVersion"] as? String ?? "unknown"
  }

  static func device(_ udid: String) throws -> NSObject {
    let devices = try set.get().value(forKey: "devices") as? [NSObject] ?? []
    guard let device = devices.first(where: { ($0.value(forKey: "UDID") as? NSUUID)?.uuidString == udid }) else {
      throw Failure(words: "No simulator \(udid).")
    }
    guard device.value(forKey: "stateString") as? String == "Booted" else {
      throw Failure(words: "The simulator isn't booted: brigadier sim boot first.")
    }
    return device
  }

  /// The screen in pixels and its scale: points times scale over pixels is the 0–1 unit input takes.
  static func screen(_ device: NSObject) -> (width: Double, height: Double, scale: Double) {
    let type = device.value(forKey: "deviceType") as? NSObject
    let size = (type?.value(forKey: "mainScreenSize") as? NSValue)?.sizeValue ?? .zero
    let scale = (type?.value(forKey: "mainScreenScale") as? NSNumber)?.doubleValue ?? 1
    return (Double(size.width), Double(size.height), scale)
  }
}

/// A SimDevice method this Xcode has, as a C function, or the words that it hasn't.
enum Private {
  static func imp<F>(_ device: NSObject, _ selector: String, as: F.Type) throws -> F {
    guard let m = class_getInstanceMethod(type(of: device), NSSelectorFromString(selector)) else {
      throw Failure(words: "This Xcode's simulator has no \(selector.split(separator: ":")[0]).")
    }
    return unsafeBitCast(method_getImplementation(m), to: F.self)
  }
}
