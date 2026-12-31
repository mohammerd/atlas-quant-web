"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { authClient } from "@/lib/auth/client";

type AuthFormProps = {
  mode: "sign-in" | "sign-up";
};

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isSignUp = mode === "sign-up";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (isSignUp && password !== confirmation) {
      setError("The passwords do not match. Check both fields and try again.");
      return;
    }

    setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();

      if (isSignUp) {
        const result = await authClient.signUp.email({
          name: name.trim(),
          email: normalizedEmail,
          password
        });
        if (result.error) {
          throw new Error(result.error.message || "Account creation failed.");
        }
        router.push(`/auth/verify-email?email=${encodeURIComponent(normalizedEmail)}`);
        return;
      }

      const result = await authClient.signIn.email({
        email: normalizedEmail,
        password
      });
      if (result.error) {
        throw new Error(result.error.message || "Sign-in failed.");
      }
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="auth-form-title">
      <div className="auth-card-heading">
        <span className="auth-eyebrow">{isSignUp ? "GET STARTED" : "WELCOME BACK"}</span>
        <h1 id="auth-form-title">{isSignUp ? "Create your Atlas account" : "Sign in to Atlas"}</h1>
        <p>
          {isSignUp
            ? "Set up your account to access quantitative research, market intelligence and portfolio tools."
            : "Continue to your research workspace, saved experiments and portfolio tools."}
        </p>
      </div>

      <form className="auth-form" onSubmit={submit}>
        {isSignUp ? (
          <label className="auth-field">
            <span>Full name</span>
            <input
              autoComplete="name"
              maxLength={120}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your full name"
            />
          </label>
        ) : null}

        <label className="auth-field">
          <span>Email address</span>
          <input
            autoComplete="email"
            autoCapitalize="none"
            inputMode="email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </label>

        <label className="auth-field">
          <span>Password</span>
          <span className="auth-password-control">
            <input
              autoComplete={isSignUp ? "new-password" : "current-password"}
              minLength={8}
              required
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={isSignUp ? "Create a password" : "Enter your password"}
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
          {isSignUp ? <small className="auth-field-note">Use at least 8 characters.</small> : null}
        </label>

        {!isSignUp ? (
          <div className="auth-forgot-row">
            <Link className="auth-forgot-link" href="/auth/forgot-password">
              Forgot password?
            </Link>
          </div>
        ) : null}

        {isSignUp ? (
          <label className="auth-field">
            <span>Confirm password</span>
            <span className="auth-password-control">
              <input
                autoComplete="new-password"
                minLength={8}
                required
                type={showConfirmation ? "text" : "password"}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="Enter your password again"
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
        ) : null}

        {error ? <p className="auth-error" role="alert">{error}</p> : null}

        <Button
          type="submit"
          label={isSignUp ? "Create account" : "Sign in"}
          variant="primary"
          size="lg"
          width="100%"
          isLoading={busy}
          endContent={!busy ? <ArrowRight size={16} aria-hidden="true" /> : undefined}
        />
      </form>

      <p className="auth-switch">
        {isSignUp ? "Already have an account?" : "New to Atlas?"}{" "}
        <Link href={isSignUp ? "/auth/sign-in" : "/auth/sign-up"}>
          {isSignUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
      <p className="auth-footnote">
        {isSignUp
          ? "Email verification is required before your account can access the workspace."
          : "Workspace membership and role permissions are checked after sign-in."}
      </p>
    </section>
  );
}
