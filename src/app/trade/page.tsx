import { ExecutionWorkspace } from "@/components/execution-workspace";

export const metadata = {
  title: "Execution workspace",
  description: "Supervised Binance Spot Testnet execution with account-bound evidence and human confirmation."
};

export default function TradePage() {
  return <ExecutionWorkspace />;
}
