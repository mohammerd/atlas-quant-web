"use client";

import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  CircleAlert,
  Clock3,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  StopCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";
import styles from "./agent-workbench.module.css";

type AgentRole = "scout" | "quant" | "research" | "trader" | "portfolio" | "audit";
type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

type AgentJob = {
  id: string;
  session_id: string;
  workspace_id: string;
  role: AgentRole;
  status: JobStatus;
  task: string;
  attempts: number;
  max_attempts: number;
  cancel_requested_at: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  result: {
    summary?: string;
    tool_results?: Array<{
      tool_name: string;
      effect: string;
      output: unknown;
    }>;
    evidence?: Array<{
      kind: string;
      identifier: string;
      source: string;
      observed_at: string | null;
      sha256: string | null;
    }>;
  } | null;
  error_code: string | null;
};

type JobListResponse = { jobs: AgentJob[]; limit: number };
type CurrentUserResponse = {
  display_name: string | null;
  email: string | null;
  workspaces: Array<{ id: string; name: string; role: string }>;
};

const AGENTS: Array<{
  role: AgentRole;
  label: string;
  subtitle: string;
  description: string;
}> = [
  {
    role: "scout",
    label: "Scout",
    subtitle: "Market intelligence",
    description: "Inspect registered market data, sources and recent observations.",
  },
  {
    role: "quant",
    label: "Quant",
    subtitle: "Quantitative analysis",
    description: "Run bounded research calculations and compare strategy evidence.",
  },
  {
    role: "research",
    label: "Research",
    subtitle: "Strategy research",
    description: "Investigate hypotheses, datasets and reproducible experiment results.",
  },
  {
    role: "trader",
    label: "Trader",
    subtitle: "Paper simulation",
    description: "Run historical paper simulations. This agent cannot send exchange orders.",
  },
  {
    role: "portfolio",
    label: "Portfolio",
    subtitle: "Portfolio intelligence",
    description: "Review saved simulations, exposure and portfolio risk evidence.",
  },
  {
    role: "audit",
    label: "Audit",
    subtitle: "Controls and evidence",
    description: "Inspect policy decisions, run evidence and audit records.",
  },
];

function isPending(status: JobStatus) {
  return status === "queued" || status === "running";
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
}

function statusLabel(status: JobStatus) {
  return status.replace("_", " ");
}

function statusClass(status: JobStatus) {
  if (status === "succeeded") return styles.statusSuccess;
  if (status === "failed") return styles.statusFailed;
  if (status === "cancelled") return styles.statusCancelled;
  return styles.statusPending;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const sessionResult = await authClient.getSession();
  if (!sessionResult.data?.session) {
    throw new Error("Your Atlas session has expired. Sign in again.");
  }

  // Neon Auth 0.9.x exposes the API JWT through token(). Keep this separate
  // from the Better Auth session object and never log the credential itself.
  const tokenResult = await authClient.token();
  const token = tokenResult.data?.token;
  if (
    typeof token !== "string" ||
    token.split(".").length !== 3 ||
    token.split(".").some((segment) => segment.length === 0)
  ) {
    throw new Error("Neon Auth did not return a valid API token. Refresh your session and retry.");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(atlasApiUrl(path), {
    ...init,
    headers,
    cache: "no-store",
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      body && typeof body === "object" && "detail" in body
        ? (body as { detail?: unknown }).detail
        : null;
    const message =
      typeof detail === "string"
        ? detail
        : response.status === 503
          ? "The Atlas agent service is not configured yet."
          : `Atlas request failed (${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

export function AgentWorkbench() {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState("Atlas workspace");
  const [role, setRole] = useState<AgentRole>("research");
  const [task, setTask] = useState("");
  const [jobs, setJobs] = useState<AgentJob[]>([]);
  const [activeJob, setActiveJob] = useState<AgentJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const selectedAgent = useMemo(
    () => AGENTS.find((agent) => agent.role === role) ?? AGENTS[2],
    [role],
  );

  const loadJobs = useCallback(async (id: string) => {
    const response = await apiRequest<JobListResponse>(
      `/api/v1/workspaces/${id}/agent-jobs?limit=30`,
    );
    setJobs(response.jobs);
    return response.jobs;
  }, []);

  const refreshHistory = useCallback(async () => {
    if (!workspaceId || refreshing) return;

    setRefreshing(true);
    setError(null);
    try {
      const history = await loadJobs(workspaceId);
      setActiveJob((current) => {
        if (current) {
          return history.find((job) => job.id === current.id) ?? current;
        }
        return history.find((job) => isPending(job.status)) ?? history[0] ?? null;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh job history.");
    } finally {
      setRefreshing(false);
    }
  }, [loadJobs, refreshing, workspaceId]);

  useEffect(() => {
    let active = true;

    async function initializeWorkspace() {
      try {
        const profile = await apiRequest<CurrentUserResponse>("/api/v1/me");
        if (!active) return;
        const workspace = profile.workspaces[0];
        if (!workspace) {
          throw new Error("Your account does not have an Atlas workspace yet.");
        }
        setWorkspaceId(workspace.id);
        setWorkspaceName(workspace.name);

        const history = await apiRequest<JobListResponse>(
          `/api/v1/workspaces/${workspace.id}/agent-jobs?limit=30`,
        );
        if (!active) return;
        setJobs(history.jobs);
        setActiveJob(
          history.jobs.find((job) => isPending(job.status)) ?? history.jobs[0] ?? null,
        );
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load the Atlas workspace.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void initializeWorkspace();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!workspaceId || !activeJob || !isPending(activeJob.status)) return;

    const activeJobId = activeJob.id;
    let disposed = false;
    let timer: number | undefined;

    async function pollActiveJob() {
      try {
        const updated = await apiRequest<AgentJob>(
          `/api/v1/workspaces/${workspaceId}/agent-jobs/${activeJobId}`,
        );
        if (disposed) return;

        setActiveJob(updated);
        setJobs((current) => [
          updated,
          ...current.filter((item) => item.id !== updated.id),
        ]);
        setPollError(null);
      } catch (cause) {
        if (!disposed) {
          setPollError(cause instanceof Error ? cause.message : "Could not refresh agent job.");
        }
      } finally {
        if (!disposed) {
          timer = window.setTimeout(() => void pollActiveJob(), 1800);
        }
      }
    }

    timer = window.setTimeout(() => void pollActiveJob(), 1800);
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [workspaceId, activeJob?.id, activeJob?.status]);

  async function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspaceId || submitting || !task.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      const session = await apiRequest<{ id: string }>(
        `/api/v1/workspaces/${workspaceId}/agent-sessions`,
        {
          method: "POST",
          body: JSON.stringify({
            role,
            title: `${selectedAgent.label} · ${task.trim().slice(0, 72)}`,
          }),
        },
      );
      const job = await apiRequest<AgentJob>(
        `/api/v1/workspaces/${workspaceId}/agent-jobs`,
        {
          method: "POST",
          body: JSON.stringify({
            session_id: session.id,
            task: task.trim(),
            context: {},
          }),
        },
      );
      setTask("");
      setActiveJob(job);
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not queue this agent task.");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelActiveJob() {
    if (!workspaceId || !activeJob || !isPending(activeJob.status) || cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await apiRequest<AgentJob>(
        `/api/v1/workspaces/${workspaceId}/agent-jobs/${activeJob.id}/cancel`,
        { method: "POST" },
      );
      setActiveJob(updated);
      setJobs((current) => [
        updated,
        ...current.filter((item) => item.id !== updated.id),
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel this job.");
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return (
      <div className={styles.loading}>
        <LoaderCircle className={styles.spin} size={18} aria-hidden="true" />
        <span>Connecting to your Atlas workspace…</span>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.heroTop}>
          <div>
            <p className={styles.eyebrow}>Atlas intelligence layer</p>
            <h1>Agent workbench</h1>
            <p className={styles.heroDescription}>
              Delegate bounded research and paper tasks to specialised agents. Each run is
              queued, persisted and auditable inside {workspaceName}.
            </p>
          </div>
          <div className={styles.heroMark}>
            <Bot size={26} strokeWidth={1.7} aria-hidden="true" />
          </div>
        </div>
        <div className={styles.trustStrip}>
          <span><ShieldCheck size={15} aria-hidden="true" /> Workspace-authenticated</span>
          <span><Activity size={15} aria-hidden="true" /> Durable job execution</span>
          <Badge label="Research and paper tools only" variant="neutral" />
        </div>
      </section>

      {(error || pollError) && (
        <div className={styles.errorBanner} role="alert">
          <CircleAlert size={17} aria-hidden="true" />
          <span>{error ?? pollError}</span>
        </div>
      )}

      <div className={styles.layout}>
        <section className={styles.mainPanel}>
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.eyebrow}>01 / Choose an agent</p>
              <h2>Assign the right specialist</h2>
            </div>
            <span className={styles.countLabel}>6 roles</span>
          </div>

          <div className={styles.agentGrid}>
            {AGENTS.map((agent) => (
              <button
                className={`${styles.agentCard} ${role === agent.role ? styles.agentCardSelected : ""}`}
                key={agent.role}
                type="button"
                aria-pressed={role === agent.role}
                onClick={() => setRole(agent.role)}
              >
                <span className={styles.agentIcon}><Bot size={18} aria-hidden="true" /></span>
                <span className={styles.agentCopy}>
                  <strong>{agent.label}</strong>
                  <small>{agent.subtitle}</small>
                </span>
                {role === agent.role && <CheckCircle2 size={17} className={styles.selectedIcon} />}
                <span className={styles.agentDescription}>{agent.description}</span>
              </button>
            ))}
          </div>

          <form className={styles.taskForm} onSubmit={submitTask}>
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.eyebrow}>02 / Define the task</p>
                <h2>What should {selectedAgent.label} work on?</h2>
              </div>
            </div>
            <textarea
              value={task}
              onChange={(event) => setTask(event.target.value)}
              placeholder="Describe the research question, dataset to inspect, experiment to run, or evidence to review…"
              rows={5}
              maxLength={10_000}
              required
              aria-label="Agent task"
            />
            <div className={styles.formFooter}>
              <span>{task.length.toLocaleString()} / 10,000 characters</span>
              <Button
                type="submit"
                label={submitting ? "Queueing task…" : "Run agent"}
                variant="primary"
                size="lg"
                isLoading={submitting}
                isDisabled={!workspaceId || !task.trim() || submitting}
                endContent={!submitting ? <ArrowUpRight size={16} aria-hidden="true" /> : undefined}
              />
            </div>
            {role === "trader" && (
              <p className={styles.paperNotice}>
                <ShieldCheck size={15} aria-hidden="true" />
                Trader can run historical paper simulations only. It has no live exchange-order capability.
              </p>
            )}
          </form>
        </section>

        <aside className={styles.sideColumn}>
          <section className={styles.activePanel}>
            <div className={styles.panelHeader}>
              <div>
                <p className={styles.eyebrow}>03 / Live run</p>
                <h2>Execution status</h2>
              </div>
              {activeJob && <span className={`${styles.statusPill} ${statusClass(activeJob.status)}`}>{statusLabel(activeJob.status)}</span>}
            </div>
            {activeJob ? (
              <div className={styles.activeContent}>
                <p className={styles.activeTask}>{activeJob.task}</p>
                <div className={styles.metaLine}>
                  <span>{AGENTS.find((item) => item.role === activeJob.role)?.label ?? activeJob.role}</span>
                  <span>Attempt {activeJob.attempts}/{activeJob.max_attempts}</span>
                </div>
                {activeJob.status === "queued" && <p className={styles.statusCopy}>Waiting for an available worker.</p>}
                {activeJob.status === "running" && <p className={styles.statusCopy}><LoaderCircle className={styles.spin} size={14} /> Agent is working through its permitted tools.</p>}
                {activeJob.status === "succeeded" && activeJob.result?.summary && (
                  <div className={styles.resultBlock}>
                    <strong>Result</strong>
                    <p>{activeJob.result.summary}</p>
                  </div>
                )}
                {activeJob.status === "failed" && (
                  <p className={styles.failureCopy}>This run failed ({activeJob.error_code ?? "unknown error"}). Inspect the task and workspace configuration before retrying.</p>
                )}
                {activeJob.status === "cancelled" && <p className={styles.statusCopy}>Cancellation confirmed for this job.</p>}
                {isPending(activeJob.status) && (
                  <Button
                    type="button"
                    label={cancelling ? "Cancelling…" : "Cancel run"}
                    variant="secondary"
                    size="md"
                    isLoading={cancelling}
                    isDisabled={cancelling}
                    icon={<StopCircle size={15} aria-hidden="true" />}
                    onClick={cancelActiveJob}
                  />
                )}
                {activeJob.status === "succeeded" && activeJob.result?.tool_results?.length ? (
                  <div className={styles.toolResults}>
                    <strong>Tool activity</strong>
                    {activeJob.result.tool_results.map((item, index) => (
                      <div className={styles.toolRow} key={`${item.tool_name}-${index}`}>
                        <span>{item.tool_name}</span>
                        <small>{item.effect}</small>
                      </div>
                    ))}
                  </div>
                ) : null}
                {activeJob.status === "succeeded" && activeJob.result?.evidence?.length ? (
                  <div className={styles.toolResults}>
                    <strong>Evidence records · {activeJob.result.evidence.length}</strong>
                    {activeJob.result.evidence.map((item, index) => (
                      <div className={styles.evidenceRow} key={`${item.identifier}-${index}`}>
                        <span>{item.kind}</span>
                        <small>{item.identifier}</small>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className={styles.emptyState}>
                <Clock3 size={24} aria-hidden="true" />
                <strong>No active run</strong>
                <p>Choose an agent, describe a task and queue your first run.</p>
              </div>
            )}
          </section>

          <section className={styles.historyPanel}>
            <div className={styles.panelHeader}>
              <div>
                <p className={styles.eyebrow}>04 / Persistent history</p>
                <h2>Recent runs</h2>
              </div>
              <button
                className={styles.iconButton}
                type="button"
                onClick={() => void refreshHistory()}
                disabled={refreshing || !workspaceId}
                aria-label="Refresh job history"
                title="Refresh job history"
              >
                <RefreshCw size={15} className={refreshing ? styles.spin : ""} />
              </button>
            </div>
            {jobs.length ? (
              <div className={styles.historyList}>
                {jobs.map((job) => (
                  <button
                    className={`${styles.historyItem} ${activeJob?.id === job.id ? styles.historyItemActive : ""}`}
                    type="button"
                    key={job.id}
                    onClick={() => setActiveJob(job)}
                  >
                    <span className={styles.historyTop}>
                      <strong>{AGENTS.find((item) => item.role === job.role)?.label ?? job.role}</strong>
                      <span className={`${styles.statusPill} ${statusClass(job.status)}`}>{statusLabel(job.status)}</span>
                    </span>
                    <span className={styles.historyTask}>{job.task}</span>
                    <small>{formatDate(job.created_at)}</small>
                  </button>
                ))}
              </div>
            ) : (
              <div className={styles.historyEmpty}>
                <p>No saved runs yet. Completed agent work appears here automatically.</p>
              </div>
            )}
          </section>
        </aside>
      </div>

      <p className={styles.footerNote}>
        Agents operate within role-specific tool allowlists. They cannot approve standing mandates,
        change risk limits, access private exchange credentials or call live broker adapters.
      </p>
    </div>
  );
}
