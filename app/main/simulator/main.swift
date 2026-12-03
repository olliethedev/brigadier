// Brigadier Simulator: the daemon's iOS Simulator helper. One JSON request per line on stdin, one
// answer per line on stdout, matched by `id`. It only reaches devices; refs, diffs, settling and
// approval are the daemon's.
import Foundation

let out = NSLock()

func answer(_ id: Any, _ body: [String: Any]) {
  var line = body
  line["id"] = id
  guard let data = try? JSONSerialization.data(withJSONObject: line) else { return }
  out.lock()
  FileHandle.standardOutput.write(data + Data("\n".utf8))
  out.unlock()
}

struct Failure: Error { let words: String }

/// The CoreSimulator versions this helper was checked on; on any other it still tries, and says so.
let checked = ["1174.21"]

/// Per device, calls go one at a time; the element walk has one queue of its own, as its
/// translator is the process's.
var queues: [String: DispatchQueue] = [:]
let queuesLock = NSLock()
func queue(_ udid: String) -> DispatchQueue {
  queuesLock.lock()
  defer { queuesLock.unlock() }
  if let q = queues[udid] { return q }
  let q = DispatchQueue(label: "sim.\(udid)")
  queues[udid] = q
  return q
}

func handle(_ req: [String: Any]) throws -> [String: Any] {
  let op = req["op"] as? String ?? ""
  if op == "version" {
    let version = try Sim.coreSimulatorVersion()
    return ["coreSimulator": version, "checked": checked.contains(version)]
  }
  guard let udid = req["udid"] as? String else { throw Failure(words: "No device given.") }
  let device = try Sim.device(udid)
  switch op {
  case "elements":
    return try Elements.read(device)
  case "touch":
    guard let points = req["points"] as? [[Double]], !points.isEmpty, points.allSatisfy({ $0.count == 2 }) else {
      throw Failure(words: "No points to touch.")
    }
    try HID.connection(device).touch(points, ms: req["ms"] as? Double ?? 60, screen: Sim.screen(device))
    return [:]
  case "keys":
    let hid = try HID.connection(device)
    if let text = req["text"] as? String {
      try hid.keys(try Keyboard.strokes(text))
    } else if let combo = req["combo"] as? String {
      try hid.keys([try Keyboard.combo(combo)])
    } else {
      throw Failure(words: "No keys to send.")
    }
    return [:]
  case "button":
    try HID.connection(device).button(req["name"] as? String ?? "")
    return [:]
  default:
    throw Failure(words: "No helper op `\(op)`.")
  }
}

Thread.detachNewThread {
  while let line = readLine() {
    guard let data = line.data(using: .utf8),
      let req = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let id = req["id"]
    else { continue }
    let key = (req["op"] as? String) == "elements" ? "ax" : (req["udid"] as? String ?? "")
    queue(key).async {
      do {
        var body = try handle(req)
        body["ok"] = true
        answer(id, body)
      } catch let f as Failure {
        answer(id, ["ok": false, "error": f.words])
      } catch {
        answer(id, ["ok": false, "error": "\(error)"])
      }
    }
  }
  // The daemon closed the pipe: it's gone, and so is this.
  exit(0)
}
dispatchMain()
