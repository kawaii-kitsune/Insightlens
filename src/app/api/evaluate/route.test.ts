import { describe, expect, it } from "vitest";
import { POST } from "./route";

describe("POST /api/evaluate", () => {
  it("returns 400 for missing labeled data", async () => {
    const request = new Request("http://localhost/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const response = await POST(request);
    expect(response.status).toBe(400);

    const payload = await response.json();
    expect(payload).toMatchObject({ error: "Provide a non-empty labeled array." });
  });

  it("returns evaluation for valid labeled data", async () => {
    const request = new Request("http://localhost/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        labeled: [
          { text: "Great support.", label: "positive" },
          { text: "Slow response.", label: "negative" },
        ],
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);

    const payload = await response.json();
    expect(payload.total).toBe(2);
    expect(payload.matrix).toHaveLength(3);
  });
});
