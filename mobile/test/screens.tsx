// Renders a screen with the app's providers and a stand-in server that answers with real responses
// recorded from the server (shared/contract/responses.json, via src/shared/contract.check.ts).
import { ReactElement } from "react";
import { render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { recorded } from "../src/shared/contract.check";

export const R = recorded;
export type Reply = unknown | ((body: unknown) => unknown);

/** Default answers by path; a test can add or replace any with `answers`. */
export function server(answers: Record<string, Reply> = {}) {
  const runId = R.run.id, fileId = R.file.id, projectId = R.project.id;
  const routes: [RegExp, Reply][] = [
    ...Object.entries(answers).map(([k, v]) => [new RegExp(`^${k}$`), v] as [RegExp, Reply]),
    [/^\/projects$/, R.projects],
    [/^\/projects\/\d+$/, R.project],
    [/^\/projects\/\d+\/explain\?.*/, R.explain],
    [/^\/files\/\d+$/, R.file],
    [/^\/files\/\d+\/mapping$/, R.mapping],
    [/^\/files\/\d+\/questions$/, R.questions],
    [/^\/runs\/\d+\/issues$/, R.review],
    [/^\/runs\/\d+\/issues\/[A-Z_]+(\?.*)?$/, R.values],
    [/^\/runs\/\d+\/ai$/, R.ai],
    [/^\/runs\/\d+\/decision-groups$/, R.decision_groups],
    [/^\/runs\/\d+\/left-out$/, R.left_out],
    [/^\/runs\/\d+\/results$/, R.results],
    [/^\/runs\/\d+\/records\/\d+$/, R.record],
    [/^\/auth\/me$/, R.me],
  ];
  const calls: { path: string; method: string; body?: unknown }[] = [];
  const api = jest.fn(async (path: string, opts: { method?: string; body?: unknown } = {}) => {
    calls.push({ path, method: opts.method ?? "GET", body: opts.body });
    const hit = routes.find(([re]) => re.test(path));
    if (!hit) throw new Error(`No recorded answer for ${opts.method ?? "GET"} ${path}`);
    const v = hit[1];
    return typeof v === "function" ? (v as (b: unknown) => unknown)(opts.body) : v;
  });
  return { api, calls, ids: { runId, fileId, projectId } };
}

export function renderScreen(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });   // no clean-up timers left running
  const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
  return render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>);
}
