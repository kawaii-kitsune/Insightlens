"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
} from "chart.js";
import { Bar, Doughnut } from "react-chartjs-2";

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement);

type SentimentLabel = "positive" | "neutral" | "negative";

type AnalyzeResponse = {
  documents: Array<{
    id: string;
    text: string;
    sentiment: {
      score: number;
      comparative: number;
      label: SentimentLabel;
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

type SharePayload = {
  analysis: AnalyzeResponse;
  generatedAt: string;
};

const sentimentColors = ["#1f7a8c", "#ffd166", "#ff6b3d"];

const fromBase64 = (value: string) => {
  if (typeof window === "undefined") return "";
  return decodeURIComponent(escape(window.atob(value)));
};

export default function ReportPage() {
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const searchParams = useSearchParams();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = searchParams.get("id");
    if (id) {
      fetch(`/api/share?id=${id}`)
        .then((res) => res.json())
        .then((data) => {
          if (data?.payload) setPayload(data.payload as SharePayload);
        })
        .catch(() => setPayload(null));
      return;
    }

    const hash = window.location.hash.replace("#", "");
    const params = new URLSearchParams(hash);
    const data = params.get("data");
    if (!data) return;
    try {
      const decoded = fromBase64(data);
      setPayload(JSON.parse(decoded) as SharePayload);
    } catch (err) {
      setPayload(null);
    }
  }, [searchParams]);

  const sentimentData = useMemo(() => {
    if (!payload) return null;
    const summary = payload.analysis.summary;
    return {
      labels: ["Positive", "Neutral", "Negative"],
      datasets: [
        {
          data: [summary.positive, summary.neutral, summary.negative],
          backgroundColor: sentimentColors,
          borderWidth: 0,
        },
      ],
    };
  }, [payload]);

  const topicData = useMemo(() => {
    if (!payload || payload.analysis.topics.length === 0) return null;
    return {
      labels: payload.analysis.topics.map((topic) => topic.label),
      datasets: [
        {
          data: payload.analysis.topics.map((topic) => topic.docCount),
          backgroundColor: "rgba(31, 122, 140, 0.6)",
          borderRadius: 6,
        },
      ],
    };
  }, [payload]);

  if (!payload) {
    return (
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center gap-4 px-6 text-center text-slate-700">
        <h1 className="text-3xl font-semibold">InsightLens Report</h1>
        <p className="text-sm text-slate-500">
          Paste a share link from the main dashboard to view a snapshot report.
        </p>
      </div>
    );
  }

  const { analysis, generatedAt } = payload;
  const topDocs = [...analysis.documents]
    .sort((a, b) => b.sentiment.score - a.sentiment.score)
    .slice(0, 5);

  return (
    <div className="mx-auto min-h-screen w-full max-w-5xl px-6 py-12 text-slate-900">
      <header className="flex flex-col gap-3">
        <p className="text-sm uppercase tracking-[0.2em] text-slate-500">InsightLens Report</p>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-4xl font-semibold">Snapshot</h1>
          <button
            onClick={() => window.print()}
            className="print-hidden rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Print / PDF
          </button>
        </div>
        <p className="text-sm text-slate-500">Generated at {new Date(generatedAt).toLocaleString()}</p>
      </header>

      <section className="mt-8 grid gap-6 md:grid-cols-[1fr_1fr]">
        <div className="print-card rounded-2xl border border-[var(--border)] bg-white p-4 shadow-sm">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Sentiment split</p>
          <div className="mt-4 h-52">
            {sentimentData && (
              <Doughnut
                data={sentimentData}
                options={{
                  plugins: {
                    legend: { position: "bottom", labels: { boxWidth: 12, color: "#334155" } },
                  },
                }}
              />
            )}
          </div>
        </div>
        <div className="print-card rounded-2xl border border-[var(--border)] bg-white p-4 shadow-sm">
          <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Topics</p>
          <div className="mt-4 h-52">
            {topicData ? (
              <Bar
                data={topicData}
                options={{
                  responsive: true,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: "#475569" } },
                    y: { ticks: { color: "#475569" }, beginAtZero: true },
                  },
                }}
              />
            ) : (
              <p className="text-sm text-slate-500">No topics in this snapshot.</p>
            )}
          </div>
        </div>
      </section>

      <section className="print-card mt-8 rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-semibold">Top insights</h2>
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">High signal</span>
        </div>
        <div className="mt-4 grid gap-4">
          {topDocs.map((doc) => (
            <div key={doc.id} className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-4">
              <p className="text-sm text-slate-700">{doc.text}</p>
              <p className="mt-2 text-xs text-slate-500">Score: {doc.sentiment.score}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="print-card mt-8 rounded-2xl border border-[var(--border)] bg-[var(--paper)] p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-semibold">Topic breakdown</h2>
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">Keywords</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {analysis.topics.map((topic) => (
            <div key={topic.id} className="rounded-2xl border border-[var(--border)] bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">{topic.label}</p>
              <p className="text-xs text-slate-500">Docs: {topic.docCount}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {topic.topTerms.map((term) => (
                  <span
                    key={term}
                    className="rounded-full bg-[var(--paper)] px-3 py-1 text-xs text-slate-600"
                  >
                    {term}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
