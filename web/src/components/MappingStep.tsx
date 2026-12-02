import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../api/client";
import { Alert, Button, Card, Spinner } from "./ui";

type MappingData = {
  columns: { name: string; samples: string[]; filled: number }[];
  targets: { id: string; label: string; multi: boolean }[];
  mapping: Record<string, string>;
  recipe: { name: string } | null;
  preview: { headers: string[]; rows: string[][] };
  rows: number;
};

export default function MappingStep({ fileId, onDone, onCancel }: { fileId: number; onDone: () => void; onCancel?: () => void }) {
  const data = useQuery({ queryKey: ["mapping", fileId], queryFn: () => api<MappingData>(`/files/${fileId}/mapping`) });
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [save, setSave] = useState(false);
  const [recipeName, setRecipeName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data.data) setMapping(data.data.mapping); }, [data.data]);

  if (data.isLoading) return <Spinner />;
  if (data.isError || !data.data) return <Alert kind="error">We couldn't load the columns.</Alert>;
  const d = data.data;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/files/${fileId}/mapping`, { method: "PUT", body: { mapping, save_recipe_as: save ? recipeName : null } });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <h2 className="text-lg font-semibold">Match the columns</h2>
      <p className="mb-4 mt-1 text-slate-600">
        Tell us what each column in the customer's file contains. We've made suggestions from the column names and the data – check them, and change any that are wrong.
      </p>
      <div className="sm:overflow-x-auto">
        {/* On a phone each row becomes a card: column name, examples, then the choice full width. */}
        <table className="w-full text-left text-sm max-sm:block">
          <thead className="border-b border-slate-200 text-slate-600 max-sm:sr-only">
            <tr><th className="py-2 pr-4">Column in their file</th><th className="py-2 pr-4">Example values</th><th className="py-2">This column contains…</th></tr>
          </thead>
          <tbody className="max-sm:block max-sm:space-y-3">
            {d.columns.map((c) => (
              <tr key={c.name} className="border-b border-slate-100 align-top max-sm:block max-sm:rounded-lg max-sm:border max-sm:border-slate-200 max-sm:p-3">
                <td className="py-3 pr-4 font-medium max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:p-0">{c.name}
                  <div className="mt-1 flex shrink-0 max-sm:mt-0 items-center gap-2 text-xs font-normal text-slate-600">
                    <span className="block h-1.5 w-20 overflow-hidden rounded-full" style={{ background: "#cce3fd" }} aria-hidden>
                      <span className="block h-full rounded-full" style={{ width: `${d.rows ? (c.filled / d.rows) * 100 : 0}%`, background: "#257de0" }} />
                    </span>
                    {d.rows ? Math.round((c.filled / d.rows) * 100) : 0}% filled in
                  </div></td>
                <td className="py-3 pr-4 text-slate-700 max-sm:block max-sm:px-0 max-sm:py-2"><div className="max-w-xs space-y-0.5 max-sm:flex max-sm:max-w-none max-sm:flex-wrap max-sm:gap-x-3 max-sm:space-y-0 max-sm:text-slate-600">{c.samples.slice(0, 3).map((s, i) => <div key={i} className="truncate max-sm:max-w-[45%]">{s}</div>)}{c.samples.length === 0 && <span className="text-slate-400">(empty)</span>}</div></td>
                <td className="py-3 max-sm:block max-sm:p-0">
                  <label className="sr-only" htmlFor={`map-${c.name}`}>What the column {c.name} contains</label>
                  <select id={`map-${c.name}`} value={mapping[c.name] || "ignore"} onChange={(e) => setMapping({ ...mapping, [c.name]: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    {d.targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-6 space-y-3 rounded-lg bg-slate-50 p-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="h-4 w-4" />
          Remember this for other files from the same system
        </label>
        {save && (
          <div>
            <label htmlFor="recipe-name" className="mb-1 block text-sm">Name of the old system</label>
            <input id="recipe-name" value={recipeName} onChange={(e) => setRecipeName(e.target.value)} className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. Reapit contacts" />
          </div>
        )}
      </div>
      {error && <div className="mt-4"><Alert kind="error">{error}</Alert></div>}
      <div className="mt-6 flex gap-2">
        <Button onClick={submit} disabled={busy || (save && !recipeName.trim())}>{busy ? "Saving…" : "Continue"}</Button>
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
    </Card>
  );
}
