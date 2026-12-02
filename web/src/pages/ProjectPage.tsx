import { DragEvent, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError, Project } from "../api/client";
import { Alert, Button, Card, Spinner } from "../components/ui";
import { COLORS, ThinBar } from "../components/charts";

export const STATUS_TEXT: Record<string, string> = {
  checking: "Checking the file",
  mapping: "Needs columns matching",
  questions: "Ready to confirm",
  processing: "Processing",
  review: "Ready for review",
  exporting: "Creating import files",
  done: "Import files ready",
  failed: "Problem with this file",
};

export default function ProjectPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const project = useQuery({
    queryKey: ["project", projectId], queryFn: () => api<Project>(`/projects/${projectId}`),
    refetchInterval: (q) => (q.state.data?.files.some((f) => ["checking", "processing", "exporting"].includes(f.status)) ? 2000 : false),
  });
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setError(null);
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const r = await api<{ id: number }>(`/projects/${projectId}/files`, { method: "POST", form });
      navigate(`/files/${r.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) upload(f);
  };

  if (project.isLoading) return <Spinner />;
  if (project.isError || !project.data) return <Alert kind="error">We couldn't find that project.</Alert>;
  const p = project.data;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link to="/" className="-my-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline sm:my-0 sm:min-h-0">← All projects</Link>
          <h1 className="mt-1 text-2xl font-bold">{p.name}</h1>
          {p.source_system && <p className="text-slate-600">Old system: {p.source_system}</p>}
        </div>
        <Link to={`/projects/${p.id}/explain`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50 sm:min-h-0">Find a record</Link>
      </div>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">Upload a contacts file</h2>
        <p className="mb-4 text-sm text-slate-600">CSV or Excel (.xlsx). Ask the customer for an export straight from their old system – files opened and saved in Excel can lose phone numbers.</p>
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center sm:p-10 ${drag ? "border-brand-600 bg-brand-50" : "border-slate-300"}`}>
          <p className="text-slate-700 max-sm:hidden">Drag the file here, or</p>
          <input ref={input} id="file-input" type="file" accept=".csv,.tsv,.txt,.xlsx,.xlsm" className="sr-only"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <Button onClick={() => input.current?.click()} disabled={uploading} className="max-sm:w-full">{uploading ? "Uploading…" : "Choose a file"}</Button>
          <label htmlFor="file-input" className="sr-only">Choose a contacts file to upload</label>
        </div>
        {error && <div className="mt-4"><Alert kind="error">{error}</Alert></div>}
      </Card>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Files</h2>
        {p.files.length === 0 ? <p className="text-slate-600">No files uploaded yet.</p> : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {p.files.map((f) => (
              <li key={f.id}>
                <Link to={`/files/${f.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{f.name}</p>
                    <p className="text-sm text-slate-600">{f.rows != null ? `${f.rows.toLocaleString("en-GB")} rows · ` : ""}uploaded {new Date(f.created_at).toLocaleString("en-GB")}</p>
                    {f.run?.summary && (
                      <div className="mt-2 max-w-sm">
                        <ThinBar label={`${f.run.summary.clean.toLocaleString("en-GB")} ready, ${(f.run.waiting ?? f.run.summary.review).toLocaleString("en-GB")} need a decision`}
                          parts={[{ name: "ready", value: f.run.summary.total - (f.run.waiting ?? f.run.summary.review), color: COLORS.good },
                                  { name: "waiting", value: f.run.waiting ?? f.run.summary.review, color: COLORS.warning }]} />
                        <p className="mt-1 text-xs text-slate-600">{(f.run.summary.total - (f.run.waiting ?? f.run.summary.review)).toLocaleString("en-GB")} ready · {(f.run.waiting ?? f.run.summary.review).toLocaleString("en-GB")} need a decision</p>
                      </div>
                    )}
                  </div>
                  <span className={`rounded-full px-3 py-1 text-sm font-medium ${f.status === "failed" ? "bg-red-100 text-red-800" : f.status === "done" ? "bg-emerald-100 text-emerald-800" : ["review", "mapping", "questions"].includes(f.status) ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>
                    {STATUS_TEXT[f.status] || f.status}
                    {f.status === "review" && f.run?.waiting ? ` · ${f.run.waiting.toLocaleString("en-GB")} waiting` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
