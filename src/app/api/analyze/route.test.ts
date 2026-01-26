import { describe, expect, it } from "vitest";
import { POST } from "./route";

describe("POST /api/analyze", () => {
  it("returns 400 for missing documents", async () => {
    const request = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const response = await POST(request);
    expect(response.status).toBe(400);

    const payload = await response.json();
    expect(payload).toMatchObject({ error: "Provide a non-empty documents array." });
  });

  it("returns analysis for valid documents", async () => {
    const request = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        documents: [{ id: "doc-1", text: "Great onboarding experience." }],
        mode: "fast",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);

    const payload = await response.json();
    expect(payload.summary).toMatchObject({ total: 1 });
    expect(payload.documents).toHaveLength(1);
  });
});
