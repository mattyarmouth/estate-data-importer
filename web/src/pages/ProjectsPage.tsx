import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError, ProjectSummary } from "../api/client";
import { Alert, Button, Card, Spinner } from "../components/ui";
import { Icon, StatTile } from "../components/charts";

const LIGHT: Record<string, { cls: string; text: string }> = {
  green: { cls: "bg-emerald-500", text: "All done" },
  amber: { cls: "bg-amber-400", text: "Needs you" },
  red: { cls: "bg-red-600", text: "Problem" },
  grey: { cls: "bg-slate-300", text: "Not started" },
};

export function Light({ light }: { light: string }) {
  const l = LIGHT[light] || LIGHT.grey;
  return (
    <span className="inline-flex items-center gap-2 text-sm text-slate-700">
      <span aria-hidden className={`h-3 w-3 rounded-full ${l.cls}`} />
      {l.text}
    </span>
  );
}

export default function ProjectsPage() {
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectSummary[]>("/projects") });
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const r = await api<{ id: number }>("/projects", { method: "POST", body: { name, source_system: source || null } });
      navigate(`/projects/${r.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  };
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Customer onboardings</h1>
        <p className="mt-1 text-slate-600">Each customer gets a project. Upload their old system's export and we'll tidy it into our import format.</p>
      </div>
      {projects.data && projects.data.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label="Onboardings" value={projects.data.length} icon={Icon.folder} />
          <StatTile label="Need you" value={projects.data.filter((p) => p.light === "amber" && !p.completed).length} icon={Icon.wait}
            tone={projects.data.some((p) => p.light === "amber" && !p.completed) ? "warning" : undefined} sub="Waiting for review or matching" />
          <StatTile label="Files uploaded" value={projects.data.reduce((a, p) => a + p.files, 0)} icon={Icon.file}
            sub={`${projects.data.reduce((a, p) => a + p.files_done, 0).toLocaleString("en-GB")} with import files ready`} />
          <StatTile label="Contacts checked" value={projects.data.reduce((a, p) => a + p.contacts, 0)} icon={Icon.people} />
        </div>
      )}
      <Card>
        <h2 className="mb-4 text-lg font-semibold">Start a new onboarding</h2>
        <form onSubmit={create} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label htmlFor="pname" className="mb-1 block text-sm font-medium">Customer name</label>
            <input id="pname" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. Harbour View Lettings" />
          </div>
          <div>
            <label htmlFor="psource" className="mb-1 block text-sm font-medium">Their old system <span className="font-normal text-slate-500">(optional)</span></label>
            <input id="psource" value={source} onChange={(e) => setSource(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="e.g. Reapit" />
          </div>
          <Button type="submit">Create project</Button>
        </form>
        {error && <div className="mt-4"><Alert kind="error">{error}</Alert></div>}
      </Card>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Projects</h2>
        {projects.isLoading && <Spinner />}
        {projects.isError && <Alert kind="error">We couldn't load the projects. Please refresh the page.</Alert>}
        {projects.data && projects.data.length === 0 && <p className="text-slate-600">No projects yet. Start one above.</p>}
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {projects.data?.map((p) => (
            <li key={p.id}>
              <Link to={`/projects/${p.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50">
                <div>
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <p className="text-sm text-slate-600">{p.source_system ? `${p.source_system} · ` : ""}{p.files} {p.files === 1 ? "file" : "files"}{p.contacts ? ` · ${p.contacts.toLocaleString("en-GB")} contacts` : ""}</p>
                </div>
                {p.completed ? <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">Finished</span> : <Light light={p.light} />}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-center text-sm text-slate-600">
        Working on the go? <Link to="/phone-app" className="font-semibold text-brand-700 underline underline-offset-2">Get the phone app</Link>
      </p>
    </div>
  );
}
