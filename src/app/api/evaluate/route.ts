import { NextResponse } from "next/server";
import { evaluateLabeled, type SentimentLabel } from "@/lib/nlp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      labeled?: Array<{ text: string; label: SentimentLabel }>;
    };

    if (!Array.isArray(body.labeled) || body.labeled.length === 0) {
      return NextResponse.json(
        { error: "Provide a non-empty labeled array." },
        { status: 400 },
      );
    }

    const labeled = body.labeled
      .map((item) => ({
        text: typeof item.text === "string" ? item.text.trim() : "",
        label: item.label,
      }))
      .filter((item) => item.text.length > 0);

    if (labeled.length === 0) {
      return NextResponse.json(
        { error: "All labeled entries were empty." },
        { status: 400 },
      );
    }

    const evaluation = evaluateLabeled(labeled);
    return NextResponse.json(evaluation);
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to evaluate data.", detail: (error as Error).message },
      { status: 500 },
    );
  }
}
