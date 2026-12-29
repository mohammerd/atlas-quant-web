import type { Metadata } from "next";
import { ExecutionWorkspace } from "@/components/execution-workspace";

export const metadata: Metadata = {
  title: "Execution",
  description: "Supervised Binance Spot Testnet order execution with account-bound risk checks and reconciliation."
};

export default function ExecutionPage() {
  return <ExecutionWorkspace />;
}
