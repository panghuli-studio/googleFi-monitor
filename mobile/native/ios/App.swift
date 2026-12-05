import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .ignoresSafeArea()
                .onAppear { updateIdleTimer(active: true) }
                .onChange(of: scenePhase) { phase in updateIdleTimer(active: phase == .active) }
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }

    private func updateIdleTimer(active: Bool) {
        #if DEBUG
        UIApplication.shared.isIdleTimerDisabled = active
        print("[FiPreview] idleTimerDisabled=\(UIApplication.shared.isIdleTimerDisabled)")
        #endif
    }
}
