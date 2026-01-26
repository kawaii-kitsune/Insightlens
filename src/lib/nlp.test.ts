import { describe, expect, it } from "vitest";
import { analyzeDocuments, evaluateLabeled } from "./nlp";

describe("analyzeDocuments", () => {
  it("returns summary counts and stable ids for single document", () => {
    const result = analyzeDocuments([{ text: "Great onboarding experience." }]);

    expect(result.summary.total).toBe(1);
    expect(result.documents).toHaveLength(1);
    expect(result.documents[0].id).toBe("doc-1");
    expect(result.documents[0].sentiment.label).toMatch(/positive|neutral|negative/);
  });
});

describe("evaluateLabeled", () => {
  it("returns a confusion matrix and accuracy", () => {
    const result = evaluateLabeled([
      { text: "Great response time and support.", label: "positive" },
      { text: "Slow and frustrating experience.", label: "negative" },
    ]);

    expect(result.labels).toEqual(["positive", "neutral", "negative"]);
    expect(result.matrix.length).toBe(3);
    expect(result.total).toBe(2);
    expect(result.accuracy).toBeGreaterThanOrEqual(0);
    expect(result.accuracy).toBeLessThanOrEqual(1);
  });

  it("handles empty input safely", () => {
    const result = evaluateLabeled([]);

    expect(result.total).toBe(0);
    expect(result.accuracy).toBe(0);
    expect(result.matrix).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });
});
