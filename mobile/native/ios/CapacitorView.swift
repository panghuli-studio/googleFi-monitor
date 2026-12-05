import SwiftUI
import WebKit
import Network
import Capacitor

final class PageLoadState: ObservableObject {
    @Published var loading = true
    @Published var failed = false
    var recovery = NavigationRecovery()
    weak var webView: WKWebView?
    var initialURL: URL?

    func reload() {
        guard let webView else { return }
        failed = false
        loading = true
        recovery.reset()
        if webView.url == nil, let initialURL {
            webView.load(URLRequest(url: initialURL))
        } else {
            webView.reload()
        }
    }
}

public struct CapacitorView: View {
    @StateObject private var state = PageLoadState()

    public var body: some View {
        ZStack {
            HostedPage(state: state)
            if state.loading || state.failed {
                VStack(spacing: 16) {
                    if state.failed {
                        Text("无法连接托管服务器").font(.headline)
                        Text("请允许应用使用网络，并检查网络连接。").foregroundStyle(.secondary)
                        Button("重新连接") { state.reload() }.buttonStyle(.borderedProminent)
                    } else {
                        ProgressView("正在连接托管服务器…")
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(uiColor: .systemBackground))
            }
        }
    }
}

private struct HostedPage: UIViewControllerRepresentable {
    let state: PageLoadState

    func makeCoordinator() -> Coordinator { Coordinator(state: state) }

    func makeUIViewController(context: Context) -> CAPBridgeViewController {
        let controller = CAPBridgeViewController()
        controller.loadViewIfNeeded()
        state.initialURL = controller.bridge?.config.appStartServerURL
        if let webView = controller.webView {
            state.webView = webView
            context.coordinator.original = webView.navigationDelegate
            webView.navigationDelegate = context.coordinator
        }
        return controller
    }

    func updateUIViewController(_ controller: CAPBridgeViewController, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        let state: PageLoadState
        var original: WKNavigationDelegate?
        let monitor = NWPathMonitor()
        var activation: NSObjectProtocol?

        init(state: PageLoadState) {
            self.state = state
            super.init()
            monitor.pathUpdateHandler = { [weak self] path in
                guard path.status == .satisfied else { return }
                DispatchQueue.main.async { self?.resumeAfterNetworkAccess() }
            }
            monitor.start(queue: DispatchQueue(label: "fi-preview-network"))
            activation = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
                self?.resumeAfterNetworkAccess()
            }
        }

        deinit {
            monitor.cancel()
            if let activation { NotificationCenter.default.removeObserver(activation) }
        }

        private func resumeAfterNetworkAccess() {
            guard state.recovery.resumeForAccessChange() else { return }
            print("[FiPreview] resuming navigation after network/app activation")
            state.reload()
        }

        override func responds(to selector: Selector!) -> Bool {
            super.responds(to: selector) || original?.responds(to: selector) == true
        }

        override func forwardingTarget(for selector: Selector!) -> Any? { original }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            original?.webView?(webView, didFinish: navigation)
            state.loading = false
            state.failed = false
            state.recovery.reset()
            print("[FiPreview] navigation complete")
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            original?.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
            fail(error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            original?.webView?(webView, didFail: navigation, withError: error)
            fail(error)
        }

        private func fail(_ error: Error) {
            let error = error as NSError
            guard state.recovery.failed(error) else { return }
            state.loading = false
            state.failed = true
            print("[FiPreview] navigation failed code=\(error.code), awaitingNetwork=\(state.recovery.waitingForNetwork)")
        }
    }
}
