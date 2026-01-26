import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!supabaseServer) {
    return NextResponse.json({ error: "Supabase not configured." }, { status: 503 });
  }

  try {
    const body = (await request.json()) as { payload?: unknown };

    if (!body.payload) {
      return NextResponse.json({ error: "Missing payload." }, { status: 400 });
    }

    const { data, error } = await supabaseServer
      .from("share_links")
      .insert({ payload: body.payload })
      .select("id")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ id: data.id });
  } catch (error) {
    return NextResponse.json(
      { error: "Unable to create share link.", detail: (error as Error).message },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  if (!supabaseServer) {
    return NextResponse.json({ error: "Supabase not configured." }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id." }, { status: 400 });
  }

  const { data, error } = await supabaseServer
    .from("share_links")
    .select("payload")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  return NextResponse.json({ payload: data.payload });
}
