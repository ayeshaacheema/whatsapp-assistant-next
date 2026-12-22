"use client";

import { useState } from "react";

export function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: form.get("phone"), pin: form.get("pin") }),
    });
    if (res.ok) {
      window.location.assign("/");
      return;
    }
    const body = await res.json().catch(() => ({}));
    setError(body.issues?.[0]?.message ?? body.error ?? "Login failed");
    setBusy(false);
  }

  return (
    <form className="login" onSubmit={onSubmit}>
      <h1>Dukaan Assistant</h1>
      <p>Apna WhatsApp number aur PIN likhein.</p>
      <label>WhatsApp number<input name="phone" inputMode="numeric" placeholder="923001234567" autoComplete="username" required /></label>
      <label>PIN<input name="pin" type="password" inputMode="numeric" autoComplete="current-password" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "…" : "Login"}</button>
    </form>
  );
}
