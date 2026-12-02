import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../api/client";
import { Alert, Button, Card, Spinner } from "./ui";

type Question = { id: string; text: string; options: { id: string; label: string }[]; default: string; note: string | null };
type QData = { auto: string[]; questions: Question[]; answers: Record<string, string>; recipe_name: string | null };

export default function QuestionsStep({ fileId, onStarted, onChangeMapping }: { fileId: number; onStarted: () => void; onChangeMapping: () => void }) {
  const q = useQuery({ queryKey: ["questions", fileId], queryFn: () => api<QData>(`/files/${fileId}/questions`) });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) setAnswers(q.data.answers || {}); }, [q.data]);
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert kind="error">We couldn't load this step.</Alert>;
  const d = q.data;
  const allAnswered = d.questions.every((x) => answers[x.id]);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/files/${fileId}/questions`, { method: "PUT", body: { answers } });
      await api(`/files/${fileId}/runs`, { method: "POST" });
      onStarted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That didn't work.");
      setBusy(false);
    }
  };
  return (
    <div className="space-y-6">
      {d.recipe_name && (
        <Alert kind="success">We recognised this layout (<strong>{d.recipe_name}</strong>) and matched the columns for you.{" "}
          <button onClick={onChangeMapping} className="font-semibold underline">Check the column matching</button></Alert>
      )}
      <Card>
        <h2 className="text-lg font-semibold">What we worked out</h2>
        {d.auto.length === 0 ? <p className="mt-2 text-slate-600">Nothing special to note.</p> : (
          <ul className="mt-3 space-y-2">{d.auto.map((a) => <li key={a} className="flex gap-2"><span aria-hidden className="text-emerald-600">✓</span><span>{a}</span></li>)}</ul>
        )}
      </Card>
      {d.questions.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">{d.questions.length === 1 ? "One thing to confirm" : `${d.questions.length} things to confirm`}</h2>
          <div className="mt-4 space-y-6">
            {d.questions.map((qq) => (
              <fieldset key={qq.id}>
                <legend className="mb-2 font-medium">{qq.text}</legend>
                <div className="space-y-2">
                  {qq.options.map((o) => (
                    <label key={o.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                      <input type="radio" name={qq.id} value={o.id} checked={answers[qq.id] === o.id} onChange={() => setAnswers({ ...answers, [qq.id]: o.id })} className="h-4 w-4" />
                      {o.label}
                    </label>
                  ))}
                </div>
                {qq.note && <p className="mt-2 text-sm text-slate-600">{qq.note}</p>}
              </fieldset>
            ))}
          </div>
        </Card>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={start} disabled={!allAnswered || busy}>{busy ? "Starting…" : "Start processing"}</Button>
        {!d.recipe_name && <Button variant="secondary" onClick={onChangeMapping}>Change column matching</Button>}
      </div>
      {!allAnswered && <p className="text-sm text-slate-600">Answer the questions above to continue.</p>}
    </div>
  );
}
