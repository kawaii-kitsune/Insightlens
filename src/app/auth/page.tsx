"use client";

import { useState } from "react";
import { supabase, supabaseEnabled } from "@/lib/supabase";

export default function AuthPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSignIn = async () => {
    if (!supabase || !supabaseEnabled) {
      setMessage("Supabase is not configured.");
      return;
    }

    setLoading(true);
    setMessage("");

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setMessage(error.message);
    } else {
      setMessage("Signed in. Return to the dashboard.");
    }
    setLoading(false);
  };

  const handleSignUp = async () => {
    if (!supabase || !supabaseEnabled) {
      setMessage("Supabase is not configured.");
      return;
    }

    setLoading(true);
    setMessage("");

    const { error } = await supabase.auth.signUp({ email, password });
    if (error) {
      setMessage(error.message);
    } else {
      setMessage("Account created. Check your email to confirm.");
    }
    setLoading(false);
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-6 text-slate-800">
      <div>
        <p className="text-sm uppercase tracking-[0.2em] text-slate-500">InsightLens</p>
        <h1 className="mt-2 text-3xl font-semibold">Sign in</h1>
        <p className="mt-2 text-sm text-slate-500">Use Supabase email/password auth.</p>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-[var(--shadow)]">
        <label className="flex flex-col gap-2 text-xs text-slate-600">
          Email
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
          />
        </label>
        <label className="mt-4 flex flex-col gap-2 text-xs text-slate-600">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm"
          />
        </label>
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            onClick={handleSignIn}
            disabled={loading || !email || !password}
            className="rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            Sign in
          </button>
          <button
            onClick={handleSignUp}
            disabled={loading || !email || !password}
            className="rounded-full border border-[var(--border)] bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            Create account
          </button>
        </div>
        {message && <p className="mt-4 text-xs text-slate-500">{message}</p>}
        <a href="/" className="mt-4 inline-block text-xs text-slate-500">
          Back to dashboard
        </a>
      </div>
    </div>
  );
}
