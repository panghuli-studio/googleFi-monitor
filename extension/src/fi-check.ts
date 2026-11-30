import { useCallback, useEffect, useState } from "react";
import { api, type AppState } from "@/lib/api";

export const CHECKING_TEXT = "正在检查 Google Fi 登录状态…";
export type FiPhase = "checking" | "ok" | "signedOut" | "error";

/** Asks the background whether this browser is signed in to Google Fi; it reads the cards when it is. */
export function useFiCheck(refresh: () => Promise<unknown>) {
  const [result, setResult] = useState<{ phase: FiPhase; error: string | null }>({ phase: "checking", error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    // Local state is readable immediately; a slow Fi request must not hide cached cards.
    void (async () => {
      let next: { phase: FiPhase; error: string | null };
      try {
        const { connected } = await api<{ connected: boolean }>("/api/browser/detect", { method: "POST" });
        next = { phase: connected ? "ok" : "signedOut", error: null };
      } catch (error) {
        next = { phase: "error", error: error instanceof Error ? error.message : "无法更新 Google Fi 用量" };
      }
      // A failed check keeps what is on screen; refreshing would stack a second retry next to this one.
      if (active && next.phase !== "error") await refresh();
      if (active) setResult(next);
    })();
    return () => { active = false; };
  }, [attempt, refresh]);
  const retry = useCallback(() => {
    setResult({ phase: "checking", error: null });
    setAttempt((value) => value + 1);
  }, []);
  return { ...result, retry };
}

const expired = (state: AppState) => state.accounts.some((account) => account.loginOk === false);

/** Signing in is offered only once a check has confirmed that it is needed. */
export const needsLogin = (state: AppState, phase: FiPhase) => phase === "signedOut" || (phase === "ok" && expired(state));

/** A stored sign-out is only a memory until it has been re-checked, so its alerts wait for the result. */
export const confirmedState = (state: AppState, phase: FiPhase): AppState =>
  phase === "checking" || phase === "error" ? { ...state, incidents: state.incidents.filter((incident) => incident.type !== "login") } : state;

export const isRechecking = (state: AppState, phase: FiPhase) => phase === "checking" && expired(state);
