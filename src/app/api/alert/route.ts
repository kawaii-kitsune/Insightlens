import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      threshold?: number;
      summary?: { total: number; negative: number; positive: number; neutral: number };
      project?: string;
    };

    const threshold = body.threshold ?? 0.4;
    const summary = body.summary ?? { total: 0, negative: 0, positive: 0, neutral: 0 };
    const negativeRate = summary.total > 0 ? summary.negative / summary.total : 0;
    const triggered = negativeRate >= threshold;

    return NextResponse.json({
      triggered,
      payload: {
        project: body.project ?? "InsightLens",
        threshold,
        negativeRate: Number(negativeRate.toFixed(3)),
        summary,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to evaluate alert.", detail: (error as Error).message },
      { status: 500 },
    );
  }
}
