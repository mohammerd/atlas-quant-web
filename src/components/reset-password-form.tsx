"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, KeyRound } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { authClient } from "@/lib/auth/client";

type ResetPasswordFormProps = {
  token: string | null;
  invalidLink?: boolean;
};

export function ResetPasswordForm({ token, invalidLink = false }: ResetPasswordFormProps) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!token) {
      setError("This reset link is invalid or has expired. Request a new one.");
      return;
    }

    if (password !== confirmation) {
      setError("The passwords do not match. Check both fields and try again.");
      return;
    }

    if (password.length < 8 || password.length > 128) {
      setError("Your password must be between 8 and 128 characters.");
      return;
    }

    setBusy(true);
    try {
      const result = await authClient.resetPassword({
        newPassword: password,
        token
      });
      if (result.error) {
        throw new Error(result.error.message || "Password reset failed.");
      }
      setComplete(true);
      setPassword("");
      setConfirmation("");
    } catch {
      setError("We couldn't reset your password. The link may have expired; request a new one and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (complete) {
    return (
      <section className="auth-card" aria-labelledby="reset-password-title">
        <div className="auth-card-heading">
          <span className="auth-eyebrow">PASSWORD UPDATED</span>
          <h1 id="reset-password-title">Your password has been reset</h1>
          <p>You can now sign in to Atlas using your new password.</p>
        </div>
        <div className="auth-result" role="status">
          <span className="auth-result-icon"><KeyRound size={21} /></span>
          <h2>You&apos;re ready to sign in</h2>
          <p>Your new password is active. Use it the next time you access your workspace.</p>
          <Link className="auth-submit auth-result-action" href="/auth/sign-in">
            Continue to sign in
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <p className="auth-footnote">For security, password reset links can only be used once.</p>
      </section>
    );
  }

  if (invalidLink || !token) {
    return (
      <section className="auth-card" aria-labelledby="reset-password-title">
        <div className="auth-card-heading">
          <span className="auth-eyebrow">ACCOUNT RECOVERY</span>
          <h1 id="reset-password-title">Reset link unavailable</h1>
          <p>This password reset link is missing, invalid or has expired.</p>
        </div>
        <div className="auth-result" role="alert">
          <span className="auth-result-icon"><KeyRound size={21} /></span>
          <h2>Request a new link</h2>
          <p>Password reset links expire after one hour and can only be used once.</p>
          <Link className="auth-submit auth-result-action" href="/auth/forgot-password">
            Request another reset link
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <p className="auth-switch">
          <Link href="/auth/sign-in">Back to sign in</Link>
        </p>
      </section>
    );
  }

  return (
    <section className="auth-card" aria-labelledby="reset-password-title">
      <div className="auth-card-heading">
        <span className="auth-eyebrow">SECURE ACCOUNT RECOVERY</span>
        <h1 id="reset-password-title">Create a new password</h1>
        <p>Choose a strong password you haven&apos;t used for your Atlas account before.</p>
      </div>

      <form className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span>New password</span>
          <span className="auth-password-control">
            <input
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter a new password"
            />
            <button
              className="auth-password-toggle"
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
          <small className="auth-field-note">Use 8 to 128 characters.</small>
        </label>

        <label className="auth-field">
          <span>Confirm new password</span>
          <span className="auth-password-control">
            <input
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              type={showConfirmation ? "text" : "password"}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder="Enter your new password again"
            />
            <button
              className="auth-password-toggle"
              type="button"
              onClick={() => setShowConfirmation((visible) => !visible)}
              aria-label={showConfirmation ? "Hide confirmation password" : "Show confirmation password"}
              aria-pressed={showConfirmation}
            >
              {showConfirmation ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </label>

        {error ? <p className="auth-error" role="alert">{error}</p> : null}

        <Button
          type="submit"
          label="Reset password"
          variant="primary"
          size="lg"
          width="100%"
          isLoading={busy}
          endContent={!busy ? <ArrowRight size={16} aria-hidden="true" /> : undefined}
        />
      </form>

      <p className="auth-switch">
        <Link href="/auth/sign-in">Back to sign in</Link>
      </p>
      <p className="auth-footnote">
        Reset links expire after one hour. If this link no longer works, request a fresh one.
      </p>
    </section>
  );
}
