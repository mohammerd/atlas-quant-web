import { MarketTerminal } from "@/components/market-terminal";

export const metadata = {
  title: "Live Markets",
  description: "Live spot prices and exchange-native candlestick charts for crypto markets."
};

export default function MarketsPage() {
  return <MarketTerminal />;
}
