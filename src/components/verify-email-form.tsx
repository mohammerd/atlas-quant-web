"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { authClient } from "@/lib/auth/client";

type VerifyEmailFormProps = {
  email: string;
};

export function VerifyEmailForm({ email }: VerifyEmailFormProps) {
  const router = useRouter();
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      const result = await authClient.emailOtp.verifyEmail({
        email,
        otp: otp.trim()
      });
      if (result.error) {
        throw new Error(result.error.message || "The verification code was not accepted.");
      }

      await authClient.getSession();
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Email verification failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="auth-form-title">
      <div className="auth-card-heading">
        <span className="auth-eyebrow">ONE MORE STEP</span>
        <h1 id="auth-form-title">Verify your email</h1>
        <p>
          Enter the time-limited verification code sent to <strong>{email}</strong>.
          This confirms ownership of your email address.
        </p>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span>Verification code</span>
          <input
            autoComplete="one-time-code"
            autoFocus
            inputMode="numeric"
            maxLength={12}
            required
            value={otp}
            onChange={(event) => setOtp(event.target.value)}
            placeholder="Enter your code"
          />
        </label>
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        <button className="auth-submit" disabled={busy} type="submit">
          {busy ? (
            <>
              <LoaderCircle className="auth-loading-icon" size={16} aria-hidden="true" />
              <span>Verifying email…</span>
            </>
          ) : (
            <>
              <span>Verify email</span>
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </form>
      <p className="auth-switch">
        Using the wrong email? <Link href="/auth/sign-up">Return to sign up</Link>
      </p>
      <p className="auth-footnote">
        Email verification is completed before opening your Atlas workspace.
      </p>
    </section>
  );
}
