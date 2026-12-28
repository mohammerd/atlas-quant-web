import type { Metadata } from "next";
import { ExchangeAccounts } from "@/components/exchange-accounts";

export const metadata: Metadata = {
  title: "Exchange accounts",
  description: "Connect Binance Spot Testnet or Production and inspect Bitget UTA account activity."
};

export default function ExchangeAccountsPage() {
  return <ExchangeAccounts />;
}
