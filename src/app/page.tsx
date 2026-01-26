"use client";

import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";
import clsx from "clsx";
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
} from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { supabase, supabaseEnabled } from "@/lib/supabase";

ChartJS.register(
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
);

type SentimentLabel = "positive" | "neutral" | "negative";

type AnalyzeResponse = {
  documents: Array<{
    id: string;
    text: string;
    sentiment: {
      score: number;
      comparative: number;
      label: SentimentLabel;
      confidence: number;
      topWords: string[];
    };
    keywords: string[];
    topicId: number | null;
  }>;
  topics: Array<{
    id: number;
    label: string;
    topTerms: string[];
    docCount: number;
  }>;
  summary: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
  };
};

type EvaluateResponse = {
  labels: SentimentLabel[];
  matrix: number[][];
  accuracy: number;
  total: number;
};

type SharePayload = {
  analysis: AnalyzeResponse;
  generatedAt: string;
  mode: "fast" | "accurate";
};

type Project = {
  id: string;
  name: string;
  created_at: string;
};

type RunRecord = {
  id: string;
  project_id: string;
  created_at: string;
  payload: SharePayload;
};

const sampleLines = [
  "The new dashboard loads fast and looks sharp.",
  "Response times are terrible after the last deploy.",
  "Support resolved my ticket quickly, solid experience.",
  "The pricing page is confusing and feels incomplete.",
  "Onboarding emails are helpful and well-timed.",
];

const sampleCsv = `text,label,date
The mobile checkout is delightful,positive,2024-06-01
The API docs are missing key details,negative,2024-06-02
Search relevance feels improved,positive,2024-06-03
I keep seeing crashes on login,negative,2024-06-03
The tutorial got me up to speed,positive,2024-06-04
`;

const sentimentColors = ["#1f7a8c", "#ffd166", "#ff6b3d"];

const toBase64 = (value: string) =>
  typeof window === "undefined"
    ? ""
    : window.btoa(unescape(encodeURIComponent(value)));

const downloadBlob = (content: string, filename: string, type: string) => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};

const highlightText = (text: string, keywords: string[]) => {
  if (keywords.length === 0) return text;
  const keywordSet = new Set(keywords.map((word) => word.toLowerCase()));
  const parts = text.split(/(\b[a-zA-Z0-9']+\b)/g);

  return parts.map((part, index) => {
    const lower = part.toLowerCase();
    if (keywordSet.has(lower)) {
      return (
        <mark
          key={`kw-${index}`}
          className="rounded bg-amber-200/60 px-1 text-slate-900"
        >
          {part}
        </mark>
      );
    }
    return <span key={`tx-${index}`}>{part}</span>;
  });
};

const normalizeTopicEdits = (analysis: AnalyzeResponse | null) => {
  if (!analysis) return {} as Record<number, { label: string; mergeInto?: number | null }>;
  return analysis.topics.reduce(
    (acc, topic) => {
      acc[topic.id] = { label: topic.label };
      return acc;
    },
    {} as Record<number, { label: string; mergeInto?: number | null }>,
  );
};

const applyTopicEdits = (
  analysis: AnalyzeResponse | null,
  topicEdits: Record<number, { label: string; mergeInto?: number | null }>,
) => {
  if (!analysis) return null;

  const mergeMap = new Map<number, number>();
  for (const [key, value] of Object.entries(topicEdits)) {
    const source = Number(key);
    if (value.mergeInto !== undefined && value.mergeInto !== null && value.mergeInto !== source) {
      mergeMap.set(source, value.mergeInto);
    }
  }

  const resolveId = (id: number) => {
    let current = id;
    const seen = new Set<number>();
    while (mergeMap.has(current) && !seen.has(current)) {
      seen.add(current);
      current = mergeMap.get(current) ?? current;
    }
    return current;
  };

  const topicsById = new Map<number, AnalyzeResponse["topics"][number]>();
  for (const topic of analysis.topics) {
    topicsById.set(topic.id, topic);
  }

  const documents = analysis.documents.map((doc) => {
    if (doc.topicId === null) return doc;
    const resolved = resolveId(doc.topicId);
    return { ...doc, topicId: resolved };
  });

  const topicCounts = documents.reduce((acc, doc) => {
    if (doc.topicId === null) return acc;
    acc.set(doc.topicId, (acc.get(doc.topicId) ?? 0) + 1);
    return acc;
  }, new Map<number, number>());

  const topics = Array.from(new Set(documents.map((doc) => doc.topicId).filter((id) => id !== null)))
    .map((id) => {
      const base = topicsById.get(id as number);
      const edit = topicEdits[id as number];
      return {
        id: id as number,
        label: edit?.label ?? base?.label ?? `Topic ${id}`,
        topTerms: base?.topTerms ?? [],
        docCount: topicCounts.get(id as number) ?? 0,
      };
    })
    .sort((a, b) => a.id - b.id);

  return { ...analysis, topics, documents } as AnalyzeResponse;
};

export default function Home() {
  const [mode, setMode] = useState<"paste" | "csv">("paste");
  const [rawText, setRawText] = useState(sampleLines.join("\n"));
  const [csvRows, setCsvRows] = useState<Array<Record<string, string>>>([]);
  const [textColumn, setTextColumn] = useState<string>("");
  const [labelColumn, setLabelColumn] = useState<string>("");
  const [dateColumn, setDateColumn] = useState<string>("");
  const [topics, setTopics] = useState<number>(4);
  const [sentimentMode, setSentimentMode] = useState<"fast" | "accurate">("fast");
  const [smoothTrend, setSmoothTrend] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluateResponse | null>(null);
  const [shareLink, setShareLink] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);
  const [shareMode, setShareMode] = useState<"hash" | "short">("hash");
  const [alertThreshold, setAlertThreshold] = useState<number>(0.4);
  const [alertPayload, setAlertPayload] = useState<string>("");
  const [topicEdits, setTopicEdits] = useState<
    Record<number, { label: string; mergeInto?: number | null }>
  >({});
  const [userEmail, setUserEmail] = useState<string>("");
  const [userId, setUserId] = useState<string>("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [newProjectName, setNewProjectName] = useState<string>("");
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [compareRunIds, setCompareRunIds] = useState<string[]>([]);

  const csvColumns = useMemo(() => {
    if (csvRows.length === 0) return [];
    return Object.keys(csvRows[0] ?? {});
  }, [csvRows]);

  const displayAnalysis = useMemo(
    () => applyTopicEdits(analysis, topicEdits),
    [analysis, topicEdits],
  );

  const sentimentData = useMemo(() => {
    if (!displayAnalysis) return null;
    return {
      labels: ["Positive", "Neutral", "Negative"],
      datasets: [
        {
          data: [
            displayAnalysis.summary.positive,
            displayAnalysis.summary.neutral,
            displayAnalysis.summary.negative,
          ],
          backgroundColor: sentimentColors,
          borderWidth: 0,
        },
      ],
    };
  }, [displayAnalysis]);

  const topicData = useMemo(() => {
    if (!displayAnalysis || displayAnalysis.topics.length === 0) return null;
    return {
      labels: displayAnalysis.topics.map((topic) => topic.label),
      datasets: [
        {
          data: displayAnalysis.topics.map((topic) => topic.docCount),
          backgroundColor: "rgba(31, 122, 140, 0.6)",
          borderRadius: 6,
        },
      ],
    };
  }, [displayAnalysis]);

  const trendData = useMemo(() => {
    if (!displayAnalysis || mode !== "csv" || !dateColumn || csvRows.length === 0) return null;

    const buckets = new Map<string, { sum: number; count: number }>();

    for (const doc of displayAnalysis.documents) {
      if (!doc.id.startsWith("row-")) continue;
      const index = Number(doc.id.replace("row-", "")) - 1;
      const row = csvRows[index];
      if (!row) continue;
      const dateRaw = (row[dateColumn] ?? "").trim();
      if (!dateRaw) continue;
      const parsed = new Date(dateRaw);
      if (Number.isNaN(parsed.getTime())) continue;
      const key = parsed.toISOString().slice(0, 10);
      const bucket = buckets.get(key) ?? { sum: 0, count: 0 };
      bucket.sum += doc.sentiment.score;
      bucket.count += 1;
      buckets.set(key, bucket);
    }

    const labels = Array.from(buckets.keys()).sort();
    if (labels.length === 0) return null;

    const rawValues = labels.map((label) => {
      const bucket = buckets.get(label);
      return bucket ? bucket.sum / bucket.count : 0;
    });

    const data = smoothTrend
      ? rawValues.map((value, index, array) => {
          const start = Math.max(0, index - 1);
          const end = Math.min(array.length - 1, index + 1);
          const slice = array.slice(start, end + 1);
          return slice.reduce((sum, current) => sum + current, 0) / slice.length;
        })
      : rawValues;

    return {
      labels,
      datasets: [
        {
          label: "Avg sentiment score",
          data,
          borderColor: "#ff6b3d",
          backgroundColor: "rgba(255, 107, 61, 0.25)",
          tension: 0.35,
          fill: true,
        },
      ],
    };
  }, [displayAnalysis, mode, dateColumn, csvRows, smoothTrend]);

  const highlights = useMemo(() => {
    if (!displayAnalysis) return null;
    const sortedByScore = [...displayAnalysis.documents].sort(
      (a, b) => b.sentiment.score - a.sentiment.score,
    );
    const positives = sortedByScore.filter((doc) => doc.sentiment.score > 0).slice(0, 3);
    const negatives = [...displayAnalysis.documents]
      .sort((a, b) => a.sentiment.score - b.sentiment.score)
      .filter((doc) => doc.sentiment.score < 0)
      .slice(0, 3);

    return {
      positives: positives.length ? positives : sortedByScore.slice(0, 3),
      negatives: negatives.length ? negatives : sortedByScore.slice(-3),
    };
  }, [displayAnalysis]);

  const compareRuns = useMemo(() => {
    if (compareRunIds.length !== 2) return null;
    const selected = runs.filter((run) => compareRunIds.includes(run.id));
    if (selected.length !== 2) return null;
    return selected;
  }, [compareRunIds, runs]);

  useEffect(() => {
    setTopicEdits(normalizeTopicEdits(analysis));
  }, [analysis]);

  useEffect(() => {
    if (!supabase || !supabaseEnabled) return;

    supabase.auth.getSession().then(({ data }) => {
      const session = data.session;
      setUserEmail(session?.user?.email ?? "");
      setUserId(session?.user?.id ?? "");
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email ?? "");
      setUserId(session?.user?.id ?? "");
    });

    return () => {
      subscription.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId || !supabase || !supabaseEnabled) return;
    supabase
      .from("projects")
      .select("id,name,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!error && data) {
          setProjects(data);
          if (!selectedProjectId && data[0]) setSelectedProjectId(data[0].id);
        }
      });
  }, [userId, selectedProjectId]);

  useEffect(() => {
    if (!selectedProjectId || !supabase || !supabaseEnabled) return;
    supabase
      .from("runs")
      .select("id,project_id,created_at,payload")
      .eq("project_id", selectedProjectId)
      .order("created_at", { ascending: false })
      .limit(8)
      .then(({ data, error }) => {
        if (!error && data) {
          setRuns(data as RunRecord[]);
        }
      });
  }, [selectedProjectId]);

  useEffect(() => {
    if (supabaseEnabled) return;
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem("insightlens_runs");
    if (stored) {
      try {
        setRuns(JSON.parse(stored) as RunRecord[]);
      } catch (err) {
        setRuns([]);
      }
    }
  }, []);

  useEffect(() => {
    if (supabaseEnabled) return;
    if (typeof window === "undefined") return;
    window.localStorage.setItem("insightlens_runs", JSON.stringify(runs.slice(0, 8)));
  }, [runs]);

  const parseCsvText = (text: string) => {
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
    });
    setCsvRows(parsed.data);
    const columns = Object.keys(parsed.data[0] ?? {});
    setTextColumn(columns[0] ?? "");
    setLabelColumn(columns[1] ?? "");
    setDateColumn(columns[2] ?? "");
  };

  const onCsvFile = (file: File) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      worker: true,
      complete: (result) => {
        setCsvRows(result.data);
        const columns = Object.keys(result.data[0] ?? {});
        setTextColumn(columns[0] ?? "");
        setLabelColumn(columns[1] ?? "");
        setDateColumn(columns[2] ?? "");
      },
      error: (err) => setError(err.message),
    });
  };

  const buildDocuments = () => {
    if (mode === "paste") {
      return rawText
        .split("\n")
        .map((line, index) => ({ id: `line-${index + 1}`, text: line.trim() }))
        .filter((doc) => doc.text.length > 0);
    }

    if (!textColumn) return [];

    return csvRows
      .map((row, index) => ({
        id: `row-${index + 1}`,
        text: (row[textColumn] ?? "").trim(),
      }))
      .filter((doc) => doc.text.length > 0);
  };

  const buildLabeled = () => {
    if (!labelColumn || !textColumn) return [] as Array<{ text: string; label: SentimentLabel }>;

    return csvRows
      .map((row) => {
        const text = (row[textColumn] ?? "").trim();
        const labelRaw = (row[labelColumn] ?? "").toLowerCase();
        if (labelRaw !== "positive" && labelRaw !== "neutral" && labelRaw !== "negative") {
          return null;
        }
        return { text, label: labelRaw as SentimentLabel };
      })
      .filter((item): item is { text: string; label: SentimentLabel } =>
        Boolean(item && item.text.length > 0),
      );
  };

  const handleAnalyze = async () => {
    setError("");
    setEvaluation(null);
    setShareLink("");
    setCopied(false);
    setAlertPayload("");
    const documents = buildDocuments();

    if (documents.length === 0) {
      setError("Add at least one document to analyze.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documents, topics, mode: sentimentMode }),
      });

      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error ?? "Request failed");
      }

      const data = (await response.json()) as AnalyzeResponse;
      setAnalysis(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleEvaluate = async () => {
    setError("");
    const labeled = buildLabeled();

    if (labeled.length === 0) {
      setError("Provide labeled rows with positive/neutral/negative tags.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ labeled }),
      });

      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error ?? "Request failed");
      }

      const data = (await response.json()) as EvaluateResponse;
      setEvaluation(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleExportJson = () => {
    if (!displayAnalysis) return;
    const payload: SharePayload = {
      analysis: displayAnalysis,
      generatedAt: new Date().toISOString(),
      mode: sentimentMode,
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      "insightlens-analysis.json",
      "application/json",
    );
  };

  const handleExportCsv = () => {
    if (!displayAnalysis) return;
    const header = [
      "id",
      "text",
      "sentiment_score",
      "sentiment_label",
      "sentiment_confidence",
      "topic_id",
      "keywords",
      "top_words",
    ];
    const rows = displayAnalysis.documents.map((doc) => [
      doc.id,
      doc.text.replace(/\n/g, " "),
      doc.sentiment.score.toString(),
      doc.sentiment.label,
      doc.sentiment.confidence.toFixed(3),
      doc.topicId === null ? "" : doc.topicId.toString(),
      doc.keywords.join("|"),
      doc.sentiment.topWords.join("|"),
    ]);
    const csv = Papa.unparse({ fields: header, data: rows });
    downloadBlob(csv, "insightlens-analysis.csv", "text/csv");
  };

  const handleShareReport = async () => {
    if (!displayAnalysis || typeof window === "undefined") return;
    const payload: SharePayload = {
      analysis: displayAnalysis,
      generatedAt: new Date().toISOString(),
      mode: sentimentMode,
    };

    if (shareMode === "short") {
      try {
        const response = await fetch("/api/share", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ payload }),
        });
        if (response.ok) {
          const data = await response.json();
          const link = `${window.location.origin}/report?id=${data.id}`;
          setShareLink(link);
          await navigator.clipboard.writeText(link);
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
          return;
        }
      } catch (err) {
        // fallback to hash
      }
    }

    const encoded = toBase64(JSON.stringify(payload));
    const link = `${window.location.origin}/report#data=${encoded}`;
    setShareLink(link);

    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      setCopied(false);
    }
  };

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) return;

    if (supabaseEnabled && supabase && userId) {
      const { data, error } = await supabase
        .from("projects")
        .insert({ name: newProjectName.trim(), user_id: userId })
        .select("id,name,created_at")
        .single();

      if (!error && data) {
        setProjects([data, ...projects]);
        setSelectedProjectId(data.id);
        setNewProjectName("");
        return;
      }
    }
  };

  const handleSaveRun = async () => {
    if (!displayAnalysis) return;

    const payload: SharePayload = {
      analysis: displayAnalysis,
      generatedAt: new Date().toISOString(),
      mode: sentimentMode,
    };

    if (supabaseEnabled && supabase && userId && selectedProjectId) {
      const { data, error } = await supabase
        .from("runs")
        .insert({ project_id: selectedProjectId, payload })
        .select("id,project_id,created_at,payload")
        .single();

      if (!error && data) {
        setRuns([data as RunRecord, ...runs].slice(0, 8));
        return;
      }
    }

    const fallbackRun: RunRecord = {
      id: `local-${Date.now()}`,
      project_id: selectedProjectId || "local",
      created_at: new Date().toISOString(),
      payload,
    };
    setRuns([fallbackRun, ...runs].slice(0, 8));
  };

  const handleAlertSimulate = async () => {
    if (!displayAnalysis) return;
    const response = await fetch("/api/alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threshold: alertThreshold,
        summary: displayAnalysis.summary,
        project: selectedProjectId ? "Project" : "InsightLens",
      }),
    });

    const data = await response.json();
    setAlertPayload(JSON.stringify(data, null, 2));
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setUserEmail("");
    setUserId("");
    setProjects([]);
    setSelectedProjectId("");
  };

  return (
    <div className="min-h-screen text-slate-900">
      <header className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 pb-10 pt-12">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div>
            <p className="text-sm uppercase tracking-[0.2em] text-slate-500">InsightLens</p>
            <h1
              className="mt-3 text-4xl font-semibold leading-tight text-slate-950 sm:text-5xl"
              style={{ fontFamily: "var(--font-hero)" }}
            >
              Sentiment. Topics. Clarity.
            </h1>
            <p className="mt-4 max-w-2xl text-base text-slate-600">
              Upload customer feedback or paste raw text. InsightLens scores sentiment, clusters
              emergent themes, and gives you a recruiter-ready analytics story in minutes.
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 py-4 shadow-[var(--shadow)]">
            <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Build Path</p>
            <p className="text-lg font-semibold" style={{ fontFamily: "var(--font-hero)" }}>
              Data to Dashboard
            </p>
            <p className="text-sm text-slate-600">
              API-ready pipelines, deployable UI, and evaluation included.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {userEmail ? (
                <>
                  <span className="rounded-full bg-white px-3 py-1 text-slate-600">{userEmail}</span>
                  <button
                    onClick={handleSignOut}
                    className="rounded-full border border-[var(--border)] bg-white px-3 py-1 font-semibold text-slate-600"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <a
                  href="/auth"
                  className="rounded-full border border-[var(--border)] bg-white px-3 py-1 font-semibold text-slate-600"
                >
                  Sign in
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-6 rounded-[28px] border border-[var(--border)] bg-[var(--paper)] p-6 shadow-[var(--shadow)] md:grid-cols-[1.1fr_0.9fr]">
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMode("paste")}
                className={clsx(
                  "rounded-full px-4 py-2 text-sm font-semibold",
                  mode === "paste"
                    ? "bg-slate-900 text-white"
                    : "border border-[var(--border)] bg-white text-slate-700",
                )}
              >
                Paste text
              </button>
              <button
                onClick={() => setMode("csv")}
                className={clsx(
                  "rounded-full px-4 py-2 text-sm font-semibold",
                  mode === "csv"
                    ? "bg-slate-900 text-white"
                    : "border border-[var(--border)] bg-white text-slate-700",
                )}
              >
                Upload CSV
              </button>
            </div>

            {mode === "paste" ? (
              <div className="flex flex-col gap-4">
                <textarea
                  value={rawText}
                  onChange={(event) => setRawText(event.target.value)}
                  rows={10}
                  className="w-full rounded-2xl border border-[var(--border)] bg-white p-4 text-sm text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span>Tip: one document per line.</span>
                  <button
                    onClick={() => setRawText(sampleLines.join("\n"))}
                    className="rounded-full border border-[var(--border)] bg-white px-3 py-1 text-xs font-semibold text-slate-700"
                  >
                    Load sample
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-3 rounded-full border border-[var(--border)] bg-white px-4 py-2 text-sm font-semibold text-slate-700">
                    <input
                      type="file"
                      accept=".csv"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) onCsvFile(file);
                      }}
                    />
                    Upload CSV
                  </label>
                  <button
                    onClick={() => parseCsvText(sampleCsv)}
                    className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    Load sample
                  </button>
                </div>
                {csvRows.length > 0 && (
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="flex flex-col gap-2 text-xs text-slate-600">
                      Text column
                      <select
                        value={textColumn}
                        onChange={(event) => setTextColumn(event.target.value)}
                        className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                      >
                        {csvColumns.map((column) => (
                          <option key={column} value={column}>
                            {column}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-2 text-xs text-slate-600">
                      Label column (optional)
                      <select
                        value={labelColumn}
                        onChange={(event) => setLabelColumn(event.target.value)}
                        className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                      >
                        <option value="">None</option>
                        {csvColumns.map((column) => (
                          <option key={column} value={column}>
                            {column}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-2 text-xs text-slate-600">
                      Date column (optional)
                      <select
                        value={dateColumn}
                        onChange={(event) => setDateColumn(event.target.value)}
                        className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                      >
                        <option value="">None</option>
                        {csvColumns.map((column) => (
                          <option key={column} value={column}>
                            {column}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                <p className="text-xs text-slate-500">
                  Tip: use ISO dates (`2024-06-01`) for the cleanest trend chart.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-3 text-sm text-slate-600">
                Topics
                <input
                  type="range"
                  min={2}
                  max={8}
                  value={topics}
                  onChange={(event) => setTopics(Number(event.target.value))}
                />
                <span className="text-sm font-semibold text-slate-800">{topics}</span>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <span className="text-sm">Mode</span>
                <select
                  value={sentimentMode}
                  onChange={(event) => setSentimentMode(event.target.value as "fast" | "accurate")}
                  className="rounded-full border border-[var(--border)] bg-white px-3 py-1 text-sm"
                >
                  <option value="fast">Fast</option>
                  <option value="accurate">Accurate (HF)</option>
                </select>
              </label>
              <button
                onClick={handleAnalyze}
                disabled={loading}
                className="rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-semibold text-white shadow-[var(--shadow)]"
              >
                {loading ? "Analyzing..." : "Run analysis"}
              </button>
              {mode === "csv" && (
                <button
                  onClick={handleEvaluate}
                  disabled={loading}
                  className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Evaluate labels
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={handleExportJson}
                disabled={!displayAnalysis}
                className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                Export JSON
              </button>
              <button
                onClick={handleExportCsv}
                disabled={!displayAnalysis}
                className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                Export CSV
              </button>
              <button
                onClick={handleShareReport}
                disabled={!displayAnalysis}
                className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                {copied ? "Link copied" : "Share report"}
              </button>
              <label className="flex items-center gap-2 text-xs text-slate-500">
                <input
                  type="checkbox"
                  checked={shareMode === "short"}
                  onChange={(event) => setShareMode(event.target.checked ? "short" : "hash")}
                  disabled={!supabaseEnabled}
                />
                Short link
              </label>
            </div>
            {shareLink && (
              <div className="rounded-2xl border border-[var(--border)] bg-white p-3 text-xs text-slate-600">
                <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Share link</p>
                <p className="mt-2 break-all font-semibold text-slate-700">{shareLink}</p>
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>

          <div className="flex flex-col gap-5">
            <div className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Quick stats</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl bg-[var(--card)] p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Docs</p>
                  <p className="mt-2 text-2xl font-semibold text-slate-900">
                    {displayAnalysis?.summary.total ?? 0}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--card)] p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Topics</p>
                  <p className="mt-2 text-2xl font-semibold text-slate-900">
                    {displayAnalysis?.topics.length ?? 0}
                  </p>
                </div>
              </div>
              <div className="mt-4 h-48">
                {sentimentData ? (
                  <Doughnut
                    data={sentimentData}
                    options={{
                      plugins: {
                        legend: {
                          position: "bottom",
                          labels: { boxWidth: 12, color: "#334155" },
                        },
                      },
                    }}
                  />
                ) : (
                  <p className="text-sm text-slate-500">Run an analysis to see sentiment.</p>
                )}
              </div>
            </div>
            {evaluation && (
              <div className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-sm">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Evaluation</p>
                <p className="mt-2 text-sm text-slate-600">
                  Accuracy: <span className="font-semibold text-slate-800">{(evaluation.accuracy * 100).toFixed(1)}%</span>
                </p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="py-2">Actual \ Pred</th>
                        {evaluation.labels.map((label) => (
                          <th key={label} className="py-2 text-center">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {evaluation.labels.map((label, rowIndex) => (
                        <tr key={label} className="text-slate-700">
                          <td className="py-2 font-semibold">{label}</td>
                          {evaluation.matrix[rowIndex].map((value, colIndex) => (
                            <td key={`${rowIndex}-${colIndex}`} className="py-2 text-center">
                              {value}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-6 pb-16">
        <section className="rounded-[28px] border border-[var(--border)] bg-white p-6 shadow-[var(--shadow)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-slate-900" style={{ fontFamily: "var(--font-hero)" }}>
                Projects & Runs
              </h2>
              <p className="text-sm text-slate-500">
                {supabaseEnabled
                  ? "Signed-in users can save runs and compare history."
                  : "Local-only history: connect Supabase to sync projects."}
              </p>
            </div>
            <button
              onClick={handleSaveRun}
              disabled={!displayAnalysis}
              className="rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Save run
            </button>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr]">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--paper)] p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Projects</p>
              <div className="mt-3 flex flex-col gap-3">
                <input
                  value={newProjectName}
                  onChange={(event) => setNewProjectName(event.target.value)}
                  placeholder="New project name"
                  className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                />
                <button
                  onClick={handleCreateProject}
                  disabled={!newProjectName.trim() || !userId}
                  className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
                >
                  Create project
                </button>
                {projects.length > 0 && (
                  <select
                    value={selectedProjectId}
                    onChange={(event) => setSelectedProjectId(event.target.value)}
                    className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
                  >
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                )}
                {!userId && (
                  <p className="text-xs text-slate-500">Sign in to save projects.</p>
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--paper)] p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Recent runs</p>
              <div className="mt-3 flex flex-col gap-3 text-xs text-slate-600">
                {runs.length === 0 && <p>No saved runs yet.</p>}
                {runs.map((run) => (
                  <label key={run.id} className="flex items-center justify-between gap-2">
                    <span>{new Date(run.created_at).toLocaleString()}</span>
                    <input
                      type="checkbox"
                      checked={compareRunIds.includes(run.id)}
                      onChange={(event) => {
                        if (event.target.checked) {
                          setCompareRunIds((prev) => [...prev, run.id].slice(0, 2));
                        } else {
                          setCompareRunIds((prev) => prev.filter((id) => id !== run.id));
                        }
                      }}
                    />
                  </label>
                ))}
                <p className="text-[11px] text-slate-500">Select two runs to compare.</p>
              </div>
            </div>
          </div>

          {compareRuns && (
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {compareRuns.map((run) => (
                <div key={run.id} className="rounded-2xl border border-[var(--border)] bg-white p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Run</p>
                  <p className="mt-2 text-sm text-slate-700">
                    {new Date(run.created_at).toLocaleString()}
                  </p>
                  <div className="mt-3 text-xs text-slate-600">
                    <p>Total docs: {run.payload.analysis.summary.total}</p>
                    <p>Positive: {run.payload.analysis.summary.positive}</p>
                    <p>Neutral: {run.payload.analysis.summary.neutral}</p>
                    <p>Negative: {run.payload.analysis.summary.negative}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="mt-6 grid gap-6 md:grid-cols-[1fr_0.9fr]">
          <section className="rounded-[28px] border border-[var(--border)] bg-white p-6 shadow-[var(--shadow)]">
            <div className="flex items-center justify-between">
              <h2
                className="text-2xl font-semibold text-slate-900"
                style={{ fontFamily: "var(--font-hero)" }}
              >
                Topic map
              </h2>
              <span className="text-xs uppercase tracking-[0.2em] text-slate-500">Clusters</span>
            </div>
            {topicData ? (
              <div className="mt-6 h-64">
                <Bar
                  data={topicData}
                  options={{
                    responsive: true,
                    plugins: {
                      legend: { display: false },
                    },
                    scales: {
                      x: { ticks: { color: "#475569" } },
                      y: { ticks: { color: "#475569" }, beginAtZero: true },
                    },
                  }}
                />
              </div>
            ) : (
              <p className="mt-6 text-sm text-slate-500">No topics yet. Run analysis to cluster themes.</p>
            )}
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {displayAnalysis?.topics.map((topic) => (
                <div key={topic.id} className="rounded-2xl border border-[var(--border)] bg-[var(--paper)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={topicEdits[topic.id]?.label ?? topic.label}
                      onChange={(event) =>
                        setTopicEdits((prev) => ({
                          ...prev,
                          [topic.id]: { ...prev[topic.id], label: event.target.value },
                        }))
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-white px-2 py-1 text-sm font-semibold text-slate-900"
                    />
                    <select
                      value={topicEdits[topic.id]?.mergeInto ?? ""}
                      onChange={(event) =>
                        setTopicEdits((prev) => ({
                          ...prev,
                          [topic.id]: {
                            ...prev[topic.id],
                            mergeInto: event.target.value ? Number(event.target.value) : null,
                          },
                        }))
                      }
                      className="rounded-lg border border-[var(--border)] bg-white px-2 py-1 text-xs"
                    >
                      <option value="">Merge</option>
                      {displayAnalysis.topics
                        .filter((other) => other.id !== topic.id)
                        .map((other) => (
                          <option key={other.id} value={other.id}>
                            {other.label}
                          </option>
                        ))}
                    </select>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">Docs: {topic.docCount}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {topic.topTerms.map((term) => (
                      <span
                        key={term}
                        className="rounded-full bg-white px-3 py-1 text-xs text-slate-600"
                      >
                        {term}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-[28px] border border-[var(--border)] bg-[var(--paper)] p-6 shadow-[var(--shadow)]">
            <div className="flex items-center justify-between">
              <h2
                className="text-2xl font-semibold text-slate-900"
                style={{ fontFamily: "var(--font-hero)" }}
              >
                Highlights
              </h2>
              <span className="text-xs uppercase tracking-[0.2em] text-slate-500">Auto summary</span>
            </div>
            {highlights ? (
              <div className="mt-6 grid gap-4">
                <div className="rounded-2xl border border-[var(--border)] bg-white p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-emerald-600">Top positives</p>
                  <div className="mt-3 flex flex-col gap-3 text-sm text-slate-700">
                    {highlights.positives.map((doc) => (
                      <p key={doc.id}>{doc.text}</p>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border)] bg-white p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-rose-600">Top negatives</p>
                  <div className="mt-3 flex flex-col gap-3 text-sm text-slate-700">
                    {highlights.negatives.map((doc) => (
                      <p key={doc.id}>{doc.text}</p>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-6 text-sm text-slate-500">Run analysis to generate highlights.</p>
            )}
          </section>
        </div>

        <section className="mt-6 rounded-[28px] border border-[var(--border)] bg-white p-6 shadow-[var(--shadow)]">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-semibold text-slate-900" style={{ fontFamily: "var(--font-hero)" }}>
              Sentiment over time
            </h2>
            <label className="flex items-center gap-2 text-xs text-slate-500">
              <input
                type="checkbox"
                checked={smoothTrend}
                onChange={(event) => setSmoothTrend(event.target.checked)}
              />
              Smooth trend
            </label>
          </div>
          {trendData ? (
            <div className="mt-6 h-64">
              <Line
                data={trendData}
                options={{
                  responsive: true,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: "#475569" } },
                    y: { ticks: { color: "#475569" } },
                  },
                }}
              />
            </div>
          ) : (
            <p className="mt-6 text-sm text-slate-500">
              Upload a CSV with a date column to see sentiment trends.
            </p>
          )}
        </section>

        <section className="mt-6 rounded-[28px] border border-[var(--border)] bg-[var(--paper)] p-6 shadow-[var(--shadow)]">
          <div className="flex items-center justify-between">
            <h2
              className="text-2xl font-semibold text-slate-900"
              style={{ fontFamily: "var(--font-hero)" }}
            >
              Alerting demo
            </h2>
            <span className="text-xs uppercase tracking-[0.2em] text-slate-500">Webhook</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-slate-600">
            <label className="flex items-center gap-3">
              Negative rate threshold
              <input
                type="range"
                min={0.1}
                max={0.8}
                step={0.05}
                value={alertThreshold}
                onChange={(event) => setAlertThreshold(Number(event.target.value))}
              />
              <span className="font-semibold">{alertThreshold.toFixed(2)}</span>
            </label>
            <button
              onClick={handleAlertSimulate}
              disabled={!displayAnalysis}
              className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              Simulate webhook
            </button>
          </div>
          {alertPayload && (
            <pre className="mt-4 max-h-56 overflow-auto rounded-2xl border border-[var(--border)] bg-white p-4 text-xs text-slate-700">
{alertPayload}
            </pre>
          )}
        </section>

        <section className="mt-6 rounded-[28px] border border-[var(--border)] bg-[var(--paper)] p-6 shadow-[var(--shadow)]">
          <div className="flex items-center justify-between">
            <h2
              className="text-2xl font-semibold text-slate-900"
              style={{ fontFamily: "var(--font-hero)" }}
            >
              Document detail
            </h2>
            <span className="text-xs uppercase tracking-[0.2em] text-slate-500">Signals</span>
          </div>
          <div className="mt-6 flex flex-col gap-4">
            {displayAnalysis?.documents.map((doc) => (
              <div key={doc.id} className="rounded-2xl border border-[var(--border)] bg-white p-4">
                <p className="text-sm text-slate-700">{highlightText(doc.text, doc.keywords)}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span
                    className={clsx(
                      "rounded-full px-3 py-1 text-xs font-semibold",
                      doc.sentiment.label === "positive" && "bg-emerald-100 text-emerald-700",
                      doc.sentiment.label === "neutral" && "bg-amber-100 text-amber-700",
                      doc.sentiment.label === "negative" && "bg-rose-100 text-rose-700",
                    )}
                  >
                    {doc.sentiment.label}
                  </span>
                  <span>Score: {doc.sentiment.score.toFixed(2)}</span>
                  <span>Confidence: {(doc.sentiment.confidence * 100).toFixed(0)}%</span>
                  {doc.topicId !== null && <span>Topic {doc.topicId + 1}</span>}
                </div>
                {doc.sentiment.topWords.length > 0 && (
                  <p className="mt-3 text-xs text-slate-500">
                    Sentiment cues: {doc.sentiment.topWords.join(", ")}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {doc.keywords.map((keyword) => (
                    <span
                      key={keyword}
                      className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-3 py-1 text-xs text-slate-600"
                    >
                      {keyword}
                    </span>
                  ))}
                </div>
              </div>
            ))}
            {!displayAnalysis && (
              <p className="text-sm text-slate-500">No analysis yet. Add inputs and run the pipeline.</p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
