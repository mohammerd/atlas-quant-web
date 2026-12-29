import type { Metadata } from "next";
import { ExecutionWorkspace } from "@/components/execution-workspace";

export const metadata: Metadata = {
  title: "Execution control",
  description: "Inspect Atlas sandbox readiness, account evidence and execution controls."
};

export default function ExecutionPage() {
  return <ExecutionWorkspace />;
}
