import SwiftUI
import os

let log = Logger(subsystem: "sh.brigadier.demo", category: "checkout")

@main
struct DemoApp: App {
  var body: some Scene { WindowGroup { Flow() } }
}

struct Flow: View {
  @State private var name = ""
  @State private var step = 0
  @State private var gift = false
  var body: some View {
    NavigationStack {
      VStack(spacing: 20) {
        switch step {
        case 0:
          Text("Welcome").font(.largeTitle)
          TextField("Your name", text: $name).textFieldStyle(.roundedBorder).padding(.horizontal)
          Button("Continue") { step = 1 }.buttonStyle(.borderedProminent).disabled(name.isEmpty)
        case 1:
          Text("Basket for \(name)").font(.title)
          Toggle("Gift wrap", isOn: $gift).padding(.horizontal)
          Button("Pay now") {
            log.error("Payment failed: card declined for \(name, privacy: .public)")
            step = 2
          }.buttonStyle(.borderedProminent)
        default:
          Text("Something went wrong").font(.title).foregroundStyle(.red)
          Button("Start again") { step = 0; name = "" }
        }
      }
      .navigationTitle("Demo Shop")
    }
  }
}
