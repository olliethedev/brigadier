export type A2uiAction = {
  id: string;
  name: string;
  source: string;
  context: Record<string, unknown>;
  dataModel?: Record<string, unknown>;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isA2uiAction(value: unknown): value is A2uiAction {
  return record(value)
    && typeof value.id === "string" && Boolean(value.id)
    && typeof value.name === "string" && Boolean(value.name)
    && typeof value.source === "string" && Boolean(value.source)
    && record(value.context)
    && (value.dataModel === undefined || record(value.dataModel));
}

export function a2uiActionArgs(session: string, surfaceId: string, action: A2uiAction): string[] {
  const message = {
    version: "1.0",
    action: {
      surfaceId,
      sourceComponentId: action.source,
      name: action.name,
      timestamp: new Date().toISOString(),
      context: action.context,
    },
    dataModel: action.dataModel,
  };
  return ["a2ui", "action", session, surfaceId, JSON.stringify(message), "--cid", action.id];
}
