import type { HistoryUpdateInput } from "./asset-history-types";

export type CanvasHistorySuccessWriteEntry<CreatePayload> = {
  updateExistingPrimary: boolean;
  patch: HistoryUpdateInput;
  createPayload: CreatePayload;
};

export type CanvasHistorySuccessWriteRequest<CreatePayload> =
  | {
      kind: "update";
      historyId: string;
      patch: HistoryUpdateInput;
    }
  | {
      kind: "create";
      payload: CreatePayload;
    };

export function createHistorySuccessWriteRequest<CreatePayload>(
  entry: CanvasHistorySuccessWriteEntry<CreatePayload>,
  primaryHistoryId: string | null
): CanvasHistorySuccessWriteRequest<CreatePayload> {
  if (entry.updateExistingPrimary && primaryHistoryId) {
    return {
      kind: "update",
      historyId: primaryHistoryId,
      patch: entry.patch,
    };
  }

  return {
    kind: "create",
    payload: entry.createPayload,
  };
}
