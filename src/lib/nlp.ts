import Sentiment from "sentiment";
import natural from "natural";
import { removeStopwords } from "stopword";
import { kmeans } from "ml-kmeans";

export type SentimentLabel = "positive" | "neutral" | "negative";

export type DocumentInput = {
  id?: string;
  text: string;
};

export type DocumentResult = {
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
};

export type TopicSummary = {
  id: number;
  label: string;
  topTerms: string[];
  docCount: number;
};

export type AnalysisResult = {
  documents: DocumentResult[];
  topics: TopicSummary[];
  summary: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
  };
};

const sentiment = new Sentiment();
const tokenizer = new natural.WordTokenizer();

const LABELS: SentimentLabel[] = ["positive", "neutral", "negative"];

const MIN_TERM_LENGTH = 3;
const MAX_KEYWORDS = 6;
const MAX_VOCAB_TERMS = 220;

function normalizeTokens(text: string) {
  const rawTokens = tokenizer
    .tokenize(text.toLowerCase())
    .map((token) => token.replace(/[^a-z0-9]/g, ""))
    .filter(Boolean);

  return removeStopwords(rawTokens).filter((token) => token.length >= MIN_TERM_LENGTH);
}

function extractKeywords(tokens: string[], maxKeywords = MAX_KEYWORDS) {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([term]) => term);
}

function labelFromScore(score: number): SentimentLabel {
  if (score >= 2) return "positive";
  if (score <= -2) return "negative";
  return "neutral";
}

function confidenceFromScore(score: number) {
  return Math.min(1, Math.abs(score) / 5);
}

function extractTopWords(calculation: Array<Record<string, number>>) {
  const scores: Array<{ term: string; score: number }> = [];
  for (const entry of calculation) {
    const term = Object.keys(entry)[0];
    const value = entry[term] ?? 0;
    if (term) {
      scores.push({ term, score: value });
    }
  }
  return scores
    .filter((item) => item.score !== 0)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, 5)
    .map((item) => item.term);
}

function buildTfIdf(tokensList: string[][]) {
  const tfidf = new natural.TfIdf();
  for (const tokens of tokensList) {
    tfidf.addDocument(tokens.join(" "));
  }
  return tfidf;
}

function buildVocabulary(tfidf: natural.TfIdf, docCount: number) {
  const vocabSet = new Set<string>();

  for (let i = 0; i < docCount; i += 1) {
    const terms = tfidf.listTerms(i);
    for (const { term } of terms) {
      vocabSet.add(term);
      if (vocabSet.size >= MAX_VOCAB_TERMS) break;
    }
    if (vocabSet.size >= MAX_VOCAB_TERMS) break;
  }

  return Array.from(vocabSet);
}

function buildVectors(tfidf: natural.TfIdf, vocab: string[], docCount: number) {
  const vectors: number[][] = [];
  for (let i = 0; i < docCount; i += 1) {
    const termMap = new Map<string, number>();
    for (const item of tfidf.listTerms(i)) {
      termMap.set(item.term, item.tfidf);
    }
    vectors.push(vocab.map((term) => termMap.get(term) ?? 0));
  }
  return vectors;
}

function clusterTopics(tokensList: string[][], desiredTopics?: number) {
  const docCount = tokensList.length;
  if (docCount < 2) {
    return {
      topicAssignments: Array(docCount).fill(null) as Array<number | null>,
      topics: [] as TopicSummary[],
    };
  }

  const tfidf = buildTfIdf(tokensList);
  const vocab = buildVocabulary(tfidf, docCount);
  const vectors = buildVectors(tfidf, vocab, docCount);

  if (vocab.length === 0) {
    return {
      topicAssignments: Array(docCount).fill(null) as Array<number | null>,
      topics: [] as TopicSummary[],
    };
  }

  const base = Math.max(2, Math.round(Math.sqrt(docCount)));
  const topicCount = Math.min(desiredTopics ?? base, docCount, 8);

  const result = kmeans(vectors, topicCount, { initialization: "kmeans++" });
  const clusterTotals: Array<Map<string, number>> = Array.from(
    { length: topicCount },
    () => new Map(),
  );
  const clusterCounts = Array(topicCount).fill(0);

  for (let i = 0; i < docCount; i += 1) {
    const clusterId = result.clusters[i];
    clusterCounts[clusterId] += 1;
    for (const term of tfidf.listTerms(i)) {
      const bucket = clusterTotals[clusterId];
      bucket.set(term.term, (bucket.get(term.term) ?? 0) + term.tfidf);
    }
  }

  const topics = clusterTotals.map((bucket, index) => {
    const topTerms = Array.from(bucket.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([term]) => term);

    return {
      id: index,
      label: `Topic ${index + 1}`,
      topTerms,
      docCount: clusterCounts[index],
    };
  });

  return {
    topicAssignments: result.clusters,
    topics,
  };
}

export function analyzeDocuments(
  documents: DocumentInput[],
  options?: {
    topics?: number;
    sentimentOverrides?: Record<
      string,
      { label: SentimentLabel; score: number; confidence: number }
    >;
  },
) {
  const normalized = documents.map((doc, index) => ({
    id: doc.id ?? `doc-${index + 1}`,
    text: doc.text.trim(),
  }));

  const tokensList = normalized.map((doc) => normalizeTokens(doc.text));

  const { topicAssignments, topics } = clusterTopics(tokensList, options?.topics);

  let positive = 0;
  let neutral = 0;
  let negative = 0;

  const results: DocumentResult[] = normalized.map((doc, index) => {
    const sentimentResult = sentiment.analyze(doc.text);
    const override = options?.sentimentOverrides?.[doc.id];
    const score = override?.score ?? sentimentResult.score;
    const label = override?.label ?? labelFromScore(score);
    const confidence = override?.confidence ?? confidenceFromScore(score);
    const topWords = extractTopWords(sentimentResult.calculation ?? []);

    if (label === "positive") positive += 1;
    if (label === "neutral") neutral += 1;
    if (label === "negative") negative += 1;

    return {
      id: doc.id,
      text: doc.text,
      sentiment: {
        score,
        comparative: sentimentResult.comparative,
        label,
        confidence,
        topWords,
      },
      keywords: extractKeywords(tokensList[index]),
      topicId: topicAssignments[index] ?? null,
    };
  });

  return {
    documents: results,
    topics,
    summary: {
      total: results.length,
      positive,
      neutral,
      negative,
    },
  } satisfies AnalysisResult;
}

export type EvaluationResult = {
  labels: SentimentLabel[];
  matrix: number[][];
  accuracy: number;
  total: number;
};

export function evaluateLabeled(labeled: Array<{ text: string; label: SentimentLabel }>) {
  const matrix = LABELS.map(() => LABELS.map(() => 0));
  let correct = 0;

  for (const item of labeled) {
    const analysis = sentiment.analyze(item.text);
    const predicted = labelFromScore(analysis.score);
    const actualIndex = LABELS.indexOf(item.label);
    const predictedIndex = LABELS.indexOf(predicted);

    if (actualIndex >= 0 && predictedIndex >= 0) {
      matrix[actualIndex][predictedIndex] += 1;
    }

    if (predicted === item.label) {
      correct += 1;
    }
  }

  const total = labeled.length;
  const accuracy = total > 0 ? correct / total : 0;

  return {
    labels: LABELS,
    matrix,
    accuracy,
    total,
  } satisfies EvaluationResult;
}
