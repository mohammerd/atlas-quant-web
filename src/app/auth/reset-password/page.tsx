import { AuthLayout } from "@/components/auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";

type ResetPasswordPageProps = {
  searchParams: Promise<{ token?: string; error?: string }>;
};

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
  const { token, error } = await searchParams;
  const normalizedToken = token?.trim() || null;

  return (
    <AuthLayout>
      <ResetPasswordForm
        token={normalizedToken}
        invalidLink={Boolean(error) || !normalizedToken}
      />
    </AuthLayout>
  );
}
