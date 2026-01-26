import { NextResponse } from "next/server";
import { analyzeDocuments, type DocumentInput, type SentimentLabel } from "@/lib/nlp";

export const runtime = "nodejs";

const HF_MODEL =
  process.env.HUGGINGFACE_MODEL ?? "cardiffnlp/twitter-roberta-base-sentiment-latest";
const HF_TOKEN = process.env.HUGGINGFACE_API_TOKEN ?? "";

type HfResult = Array<{ label: string; score: number }>;

function mapHfLabel(label: string): SentimentLabel {
  const normalized = label.toLowerCase();
  if (normalized.includes("positive")) return "positive";
  if (normalized.includes("negative")) return "negative";
  return "neutral";
}

async function fetchHfSentiment(texts: string[]) {
  const response = await fetch(`https://api-inference.huggingface.co/models/${HF_MODEL}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${HF_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ inputs: texts }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || "Hugging Face request failed");
  }

  const data = (await response.json()) as HfResult[] | HfResult;
  return Array.isArray(data) ? data : [data];
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      documents?: DocumentInput[];
      topics?: number;
      mode?: "fast" | "accurate";
    };

    if (!Array.isArray(body.documents) || body.documents.length === 0) {
      return NextResponse.json(
        { error: "Provide a non-empty documents array." },
        { status: 400 },
      );
    }

    const documents = body.documents
      .map((doc) => ({
        id: doc.id,
        text: typeof doc.text === "string" ? doc.text.trim() : "",
      }))
      .filter((doc) => doc.text.length > 0);

    if (documents.length === 0) {
      return NextResponse.json(
        { error: "All documents were empty." },
        { status: 400 },
      );
    }

    let sentimentOverrides: Record<string, { label: SentimentLabel; score: number; confidence: number }> =
      {};

    if (body.mode === "accurate" && HF_TOKEN) {
      const hfResults = await fetchHfSentiment(documents.map((doc) => doc.text));
      sentimentOverrides = documents.reduce((acc, doc, index) => {
        const candidates = hfResults[index] ?? [];
        const top = [...candidates].sort((a, b) => b.score - a.score)[0];
        if (top) {
          acc[doc.id ?? `doc-${index + 1}`] = {
            label: mapHfLabel(top.label),
            score: top.score * 5,
            confidence: top.score,
          };
        }
        return acc;
      }, {} as Record<string, { label: SentimentLabel; score: number; confidence: number }>);
    }

    const analysis = analyzeDocuments(documents, {
      topics: body.topics,
      sentimentOverrides,
    });
    return NextResponse.json(analysis);
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to analyze documents.", detail: (error as Error).message },
      { status: 500 },
    );
  }
}
