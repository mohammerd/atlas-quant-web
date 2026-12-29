import type { Metadata } from "next";
import { AgentWorkbench } from "@/components/agent-workbench";

export const metadata: Metadata = {
  title: "Agent workbench",
  description: "Run specialised Atlas research and paper tasks with durable, auditable agent jobs."
};

export default function AgentsPage() {
  return <AgentWorkbench />;
}
