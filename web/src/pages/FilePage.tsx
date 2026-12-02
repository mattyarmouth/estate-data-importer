import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, FileInfo } from "../api/client";
import { Alert, Button, Card, ProgressBar, Spinner, Steps, stepIndex } from "../components/ui";
import MappingStep from "../components/MappingStep";
import QuestionsStep from "../components/QuestionsStep";
import ReviewStep from "../components/ReviewStep";
import ResultsStep from "../components/ResultsStep";

const BUSY = ["checking", "processing", "exporting"];

export default function FilePage() {
  const { fileId } = useParams();
  const qc = useQueryClient();
  const [editMapping, setEditMapping] = useState(false);
  const [backToReview, setBackToReview] = useState(false);
  const file = useQuery({
    queryKey: ["file", fileId], queryFn: () => api<FileInfo>(`/files/${fileId}`),
    refetchInterval: (q) => (q.state.data && BUSY.includes(q.state.data.status) ? 1500 : false),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["file", fileId] });

  if (file.isLoading) return <Spinner />;
  if (file.isError || !file.data) return <Alert kind="error">We couldn't find that file.</Alert>;
  const f = file.data;
  let status = f.status;
  if (editMapping && ["questions", "failed"].includes(status)) status = "mapping";
  if (backToReview && status === "done") status = "review";

  return (
    <div>
      <Link to={`/projects/${f.project_id}`} className="text-sm font-semibold text-brand-700 hover:underline">← {f.project_name}</Link>
      <h1 className="mb-4 mt-1 text-2xl font-bold break-all">{f.name}</h1>
      {status !== "failed" && <Steps current={stepIndex(status)} />}
      {f.warnings.length > 0 && ["mapping", "questions"].includes(status) && (
        <div className="mb-6"><Alert kind="warning" title="Things we noticed about this file">
          <ul className="list-disc pl-5">{f.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </Alert></div>
      )}

      {status === "checking" && (
        <Card><h2 className="mb-4 text-lg font-semibold">Checking your file</h2>
          <p className="mb-4 text-slate-600">We're reading the whole file to understand its layout. Nothing is changed at this stage. You can leave this page – it will keep going.</p>
          <ProgressBar done={f.progress_done} total={0} label="Reading the file" />
        </Card>
      )}
      {status === "failed" && <FailedCard f={f} onRemap={() => setEditMapping(true)} refresh={refresh} />}
      {status === "mapping" && <MappingStep fileId={f.id} onDone={() => { setEditMapping(false); refresh(); }} onCancel={editMapping ? () => setEditMapping(false) : undefined} />}
      {status === "questions" && <QuestionsStep fileId={f.id} onStarted={refresh} onChangeMapping={() => setEditMapping(true)} />}
      {status === "processing" && f.run && (
        <Card><h2 className="mb-4 text-lg font-semibold">Tidying up the data</h2>
          <p className="mb-4 text-slate-600">We're checking every row. Anything we can't be sure about will be shown to you next. You can leave this page – it will keep going.</p>
          <ProgressBar done={f.run.progress_done} total={f.run.progress_total} label="Processing rows" />
        </Card>
      )}
      {status === "review" && f.run && <ReviewStep runId={f.run.id} onExportStarted={() => { setBackToReview(false); refresh(); }} />}
      {status === "exporting" && (
        <Card><h2 className="mb-4 text-lg font-semibold">Creating your import files</h2><Spinner label="Applying your decisions and running the final checks…" /></Card>
      )}
      {status === "done" && f.run && <ResultsStep runId={f.run.id} projectId={f.project_id} onBackToReview={() => setBackToReview(true)} />}
    </div>
  );
}

function FailedCard({ f, onRemap, refresh }: { f: FileInfo; onRemap: () => void; refresh: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const processingFailed = !!f.run;
  const retry = async () => {
    try {
      await api(`/files/${f.id}/runs`, { method: "POST" });
      refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work.");
    }
  };
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">We couldn't finish this file</h2>
      <Alert kind="error">{f.error || "Something went wrong."}</Alert>
      <p className="mt-4 text-slate-600">
        {processingFailed ? "You can check how the columns are matched and try again." : "The file itself has a problem. Ask the customer for a fresh export and upload it to the project."}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {processingFailed && <Button onClick={onRemap} variant="secondary">Check column matching</Button>}
        {processingFailed && <Button onClick={retry}>Try again</Button>}
        <Link to={`/projects/${f.project_id}`} className="rounded-lg px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">Back to the project</Link>
      </div>
      {error && <div className="mt-4"><Alert kind="error">{error}</Alert></div>}
    </Card>
  );
}
