type WidgetResult = {
  structuredContent?: unknown;
  content?: unknown[];
};

type WidgetApp = {
  ontoolresult?: (result: WidgetResult) => void;
  onerror?: (error: unknown) => void;
  connect(): Promise<void>;
  sendMessage?(message: { role: "user"; content: Array<{ type: "text"; text: string }> }): Promise<unknown> | unknown;
};

type ExtAppsRuntime = typeof globalThis & {
  ExtApps?: {
    App: new (
      info: { name: string; version: string },
      capabilities: Record<string, never>,
    ) => WidgetApp;
  };
};

export function connectWidget(
  name: string,
  onResult: (result: WidgetResult) => void,
  onError: (message: string) => void,
): WidgetApp | undefined {
  const App = (globalThis as ExtAppsRuntime).ExtApps?.App;
  if (!App) {
    onError("The MCP Apps host bridge is unavailable.");
    return undefined;
  }
  const app = new App({ name, version: "1.0.0" }, {});
  app.ontoolresult = onResult;
  app.onerror = (error) => onError(error instanceof Error ? error.message : "The MCP Apps connection failed.");
  void app.connect().catch((error: unknown) => {
    onError(error instanceof Error ? error.message : "The MCP Apps connection failed.");
  });
  return app;
}
