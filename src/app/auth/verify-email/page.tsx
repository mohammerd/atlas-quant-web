import Link from "next/link";
import { AuthLayout } from "@/components/auth-layout";
import { VerifyEmailForm } from "@/components/verify-email-form";

type VerifyEmailPageProps = {
  searchParams: Promise<{ email?: string }>;
};

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const { email = "" } = await searchParams;
  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return (
      <AuthLayout>
        <section className="auth-card">
          <div className="auth-card-heading">
            <span className="auth-eyebrow">EMAIL VERIFICATION</span>
            <h1>Verification details missing</h1>
            <p>Return to sign up and create your account again.</p>
          </div>
          <p className="auth-switch">
            <Link className="auth-inline-link" href="/auth/sign-up">Back to sign up</Link>
          </p>
        </section>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <VerifyEmailForm email={normalizedEmail} />
    </AuthLayout>
  );
}
