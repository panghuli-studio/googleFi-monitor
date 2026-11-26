import { useSyncExternalStore } from "react"

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  addEventListener("hashchange", listener)
  return () => {
    listeners.delete(listener)
    removeEventListener("hashchange", listener)
  }
}

/** The selected tab lives in the URL hash like the extension options page; replaceState keeps tab switches out of the history. */
export function useHashTab() {
  const tab = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "")
  const select = (id: string) => {
    history.replaceState(null, "", `#${id}`)
    listeners.forEach((listener) => listener())
  }
  return [tab, select] as const
}
