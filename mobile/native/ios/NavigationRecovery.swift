import Foundation

struct NavigationRecovery {
    private(set) var waitingForNetwork = false

    mutating func failed(_ error: NSError) -> Bool {
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return false }
        waitingForNetwork = error.domain == NSURLErrorDomain && error.code == NSURLErrorNotConnectedToInternet
        return true
    }

    mutating func reset() { waitingForNetwork = false }

    mutating func resumeForAccessChange() -> Bool {
        guard waitingForNetwork else { return false }
        waitingForNetwork = false
        return true
    }
}
