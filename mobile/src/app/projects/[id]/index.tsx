import { useState, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText, Project } from "@/lib/api";
import { failed } from "@/lib/telemetry";
import { BUSY, longDate, n, STATUS_TEXT } from "@/shared/format";
import { pickContactsFile, uploadTo } from "@/lib/upload";
import { Alert, Button, C, Card, Confirm, Pill, ProgressBar, Row, Screen, Skeleton, T } from "@/components/ui";
import { ErrorView } from "@/components/ErrorView";
import { qk } from "@/lib/queryKeys";

const tone = (status: string) => (status === "failed" ? "red" : status === "done" ? "green" : ["review", "mapping", "questions"].includes(status) ? "amber" : "grey");

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const project = useQuery({
    queryKey: qk.project(id), queryFn: ({ signal }) => api<Project>(`/projects/${id}`, { signal }),
    refetchInterval: (q) => (q.state.data?.files.some((f) => BUSY.includes(f.status)) ? 2000 : false),
  });
  const [uploading, setUploading] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const cancelUpload = useRef<AbortController | null>(null);

  const upload = async () => {
    setError(null); setUploadError(null);
    let picked: Awaited<ReturnType<typeof pickContactsFile>>;
    try { picked = await pickContactsFile(); } catch { setError("We couldn't open your files. Please try again."); return; }
    if (!picked) return;
    if ("error" in picked) { setError(picked.error); return; }
    setUploading(picked.name);
    setProgress(0);
    const ctl = new AbortController();
    cancelUpload.current = ctl;
    try {
      const r = await uploadTo(id, picked, { onProgress: setProgress, signal: ctl.signal });
      qc.invalidateQueries({ queryKey: qk.project(id) });
      router.push(`/files/${r.id}`);
    } catch (e) {
      if (!ctl.signal.aborted) { setUploadError(e); failed("upload", e); }
    } finally { setUploading(null); cancelUpload.current = null; }
  };
  const [saving, setSaving] = useState(false);
  const setFinished = async (completed: boolean) => {
    if (saving) return;
    setConfirmFinish(false); setError(null); setSaving(true);
    try {
      await api(`/projects/${id}`, { method: "PATCH", body: { completed } });
      await Promise.all([project.refetch(), qc.invalidateQueries({ queryKey: qk.projects() })]);
    } catch (e) { setError(errorText(e)); } finally { setSaving(false); }
  };

  if (project.isLoading) return <Screen><Skeleton rows={3} label="Loading the project" /></Screen>;
  if (!project.data) return <Screen><ErrorView error={project.error} fallback="We couldn't find that project." onRetry={() => project.refetch()} /></Screen>;
  const p = project.data;
  return (
    <Screen onRefresh={() => project.refetch()} refreshing={project.isRefetching}
      footer={!p.completed ? (
        <View style={{ gap: 8 }}>
          {uploading && progress > 0 && <ProgressBar done={Math.round(progress * 100)} total={100} label={`Uploading ${uploading}`} />}
          {uploading
            ? <Button title="Cancel upload" variant="secondary" onPress={() => cancelUpload.current?.abort()} full
                accessibilityLabel={`Cancel uploading ${uploading}${progress > 0 ? `, ${Math.round(progress * 100)}% sent` : ""}`} />
            : <Button title="Upload a contacts file" onPress={upload} full />}
        </View>
      ) : undefined}>
      <Stack.Screen options={{ title: p.name }} />
      {p.source_system && <Text style={T.body}>Old system: {p.source_system}</Text>}
      <Row>
        <Button title="Find a record" variant="secondary" small onPress={() => router.push(`/projects/${p.id}/find`)} />
        {!p.completed && <Button title="Mark as finished" variant="secondary" small onPress={() => setConfirmFinish(true)} />}
      </Row>
      {p.completed && (
        <Alert kind={p.files_deleted_at ? "info" : "success"} title={p.files_deleted_at ? "Finished – files deleted" : "This project is finished"}>
          <Text style={[T.body, { color: C.greenText }]}>
            {p.files_deleted_at
              ? `The customer's files and import files were deleted on ${longDate(p.files_deleted_at)}, as planned. The project history is kept.`
              : `Finished on ${longDate(p.completed_at!)}. The customer's files and import files will be deleted on ${longDate(p.deletes_on!)}. Download anything you still need before then.`}
          </Text>
          {!p.files_deleted_at && <Button title="Reopen this project" variant="secondary" small style={{ marginTop: 10, alignSelf: "flex-start" }} onPress={() => setFinished(false)} />}
        </Alert>
      )}
      {!p.completed && p.files.length === 0 && (
        <Card>
          <Text style={T.h3}>Upload a contacts file</Text>
          <Text style={T.body}>CSV or Excel (.xlsx), from Files, iCloud Drive, Google Drive or an email attachment. Ask the customer for an export straight from their old system – files opened and saved in Excel can lose phone numbers.</Text>
        </Card>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      {uploadError != null && <ErrorView error={uploadError} title="The file wasn't uploaded" fallback="The upload failed. Please try again." onRetry={upload} />}
      {p.files.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={T.h2} accessibilityRole="header">Files</Text>
          <View style={{ backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
            {p.files.map((f, i) => {
              const waiting = f.run ? (f.run.waiting ?? f.run.summary?.review ?? 0) : 0;
              const total = f.run?.summary?.total ?? 0;
              return (
                <Pressable key={f.id} onPress={() => router.push(`/files/${f.id}`)} accessibilityRole="link"
                  style={({ pressed }) => [{ padding: 16, gap: 8 }, i > 0 && { borderTopWidth: 1, borderTopColor: C.lineSoft }, pressed && { backgroundColor: C.lineSoft }]}>
                  <Text style={T.h3} numberOfLines={2}>{f.name}</Text>
                  <Text style={T.small}>{f.rows != null ? `${n(f.rows)} rows · ` : ""}uploaded {new Date(f.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</Text>
                  {total > 0 && (
                    <View style={{ gap: 4 }}>
                      <View style={{ flexDirection: "row", height: 6, borderRadius: 3, overflow: "hidden", gap: 2 }}>
                        <View style={{ flex: total - waiting, backgroundColor: C.good, borderRadius: 3 }} />
                        {waiting > 0 && <View style={{ flex: waiting, backgroundColor: C.warning, borderRadius: 3 }} />}
                      </View>
                      <Text style={T.tiny}>{n(total - waiting)} ready · {n(waiting)} need a decision</Text>
                    </View>
                  )}
                  <Pill tone={tone(f.status)} text={`${STATUS_TEXT[f.status] ?? f.status}${f.status === "review" && waiting ? ` · ${n(waiting)} waiting` : ""}`} />
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      <Confirm open={confirmFinish} title="Mark this project as finished?" confirmLabel="Mark as finished" cancelLabel="Not yet"
        onConfirm={() => setFinished(true)} onCancel={() => setConfirmFinish(false)}
        message={
          <View style={{ gap: 8 }}>
            <Text style={T.body}>Do this once the customer's contacts are in our software.</Text>
            <Text style={T.body}>• No more files can be added (you can reopen it if you need to).</Text>
            <Text style={T.body}>• The customer's uploaded files and import files will be deleted after {p.retention_days} days, to protect their data.</Text>
            <Text style={T.body}>• The project, its numbers and the decision history are kept.</Text>
          </View>
        } />
    </Screen>
  );
}
