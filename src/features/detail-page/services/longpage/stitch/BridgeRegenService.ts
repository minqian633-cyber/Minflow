import type { JoinPlan } from "../../../types/longpage";

export interface BridgeRegenRequest {
  previousImageUrl: string;
  nextImageUrl: string;
  joinPlan: JoinPlan;
}

export interface BridgeRegenResult {
  status: "planned_not_executed";
  bridgeHeightPx: number;
  reason: string[];
}

export function planBridgeRegenFallback(input: BridgeRegenRequest): BridgeRegenResult {
  return {
    status: "planned_not_executed",
    bridgeHeightPx: Math.max(64, Math.min(180, input.joinPlan.overlapPx || 96)),
    reason: [
      "Bridge regen is reserved for a later image-model masked repair pass.",
      "MVP records the fallback and uses seam-search blend or designed separator for deterministic local joining.",
    ],
  };
}
