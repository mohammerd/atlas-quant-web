import type { Metadata } from "next";
import { ExchangeAccounts } from "@/components/exchange-accounts";

export const metadata: Metadata = {
  title: "Exchange accounts",
  description: "Connect and inspect read-only Binance Spot and Bitget UTA accounts."
};

export default function ExchangeAccountsPage() {
  return <ExchangeAccounts />;
}
