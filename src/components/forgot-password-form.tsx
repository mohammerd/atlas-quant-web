"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, MailCheck } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { authClient } from "@/lib/auth/client";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);

    try {
      const result = await authClient.requestPasswordReset({
        email: email.trim().toLowerCase(),
        redirectTo: `${window.location.origin}/auth/reset-password`
      });
      if (result.error) {
        throw new Error(result.error.message || "Password reset request failed.");
      }
      setSubmitted(true);
    } catch {
      setError("We couldn't send a reset link right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="forgot-password-title">
      <div className="auth-card-heading">
        <span className="auth-eyebrow">ACCOUNT RECOVERY</span>
        <h1 id="forgot-password-title">Forgot your password?</h1>
        <p>
          Enter the email address connected to your Atlas account. We&apos;ll send a
          secure link to choose a new password.
        </p>
      </div>

      {submitted ? (
        <div className="auth-result" role="status" aria-live="polite">
          <span className="auth-result-icon"><MailCheck size={21} /></span>
          <h2>Check your inbox</h2>
          <p>
            If an Atlas account exists for <strong>{email.trim().toLowerCase()}</strong>,
            a password reset link has been sent. Check your spam folder too.
          </p>
          <p className="auth-result-note">Reset links expire after one hour.</p>
          <Link className="auth-submit auth-result-action" href="/auth/sign-in">
            <ArrowLeft size={16} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <label className="auth-field">
            <span>Email address</span>
            <input
              autoComplete="email"
              autoCapitalize="none"
              inputMode="email"
              type="email"
              required
              maxLength={320}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </label>

          {error ? <p className="auth-error" role="alert">{error}</p> : null}

          <Button
            type="submit"
            label="Send reset link"
            variant="primary"
            size="lg"
            width="100%"
            isLoading={busy}
            endContent={!busy ? <ArrowRight size={16} aria-hidden="true" /> : undefined}
          />
        </form>
      )}

      {!submitted ? (
        <p className="auth-switch">
          Remembered your password?{" "}
          <Link href="/auth/sign-in">Sign in</Link>
        </p>
      ) : null}
      <p className="auth-footnote">
        For your security, this page gives the same confirmation whether or not
        the email address is registered.
      </p>
    </section>
  );
}
