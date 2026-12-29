"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, ArrowUpRight, Bot, CheckCircle2, Clock3, LoaderCircle, Play, RefreshCw, ShieldCheck, Sparkles, Square, XCircle } from "lucide-react";
import { PageHeader } from "@/components/atlas-ui";
import { authClient } from "@/lib/auth/client";
import { atlasApiUrl } from "@/lib/atlas-api";

type Workspace = { id: string; name: string; role: string };
type AgentRole = "scout" | "quant" | "research" | "trader" | "portfolio" | "audit";
type AgentSession = {
  id: string;
  workspace_id: string;
  role: AgentRole;
  title: string;
  status: string;
  created_at: string;
  updated_at: string;
};
type AgentJob = {
  id: string;
  session_id: string;
  workspace_id: string;
  role: AgentRole;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled" | string;
  task: string;
  attempts: number;
  max_attempts: number;
  cancel_requested_at: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  result: Record<string, unknown> | null;
  error_code: string | null;
};
type Notice = { kind: "success" | "error" | "info"; message: string };

const roles: Array<{ value: AgentRole; label: string; description: string }> = [
  { value: "scout", label: "Scout", description: "Inspect registered datasets and market observations." },
  { value: "quant", label: "Quant", description: "Develop hypotheses and run reproducible quantitative experiments." },
  { value: "research", label: "Research", description: "Run supported research workflows and explain saved results." },
  { value: "trader", label: "Trader · Paper only", description: "Request historical paper simulations under independent policy and risk gates." },
  { value: "portfolio", label: "Portfolio", description: "Explain saved paper balances, positions and simulation history." },
  { value: "audit", label: "Audit", description: "Review available evidence and identify inconsistencies." }
];

const suggestions = [
  "Inspect the datasets registered in this workspace and report validation issues.",
  "Run a moving-average backtest on the best suitable registered dataset.",
  "Compare the saved experiment results and identify weak assumptions.",
  "Review the latest paper simulation decisions and explain every rejection."
];

function errorText(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail) {
      const message = (detail as { message?: unknown }).message;
      if (typeof message === "string") return message;
    }
    if (detail && typeof detail === "object" && "code" in detail) {
      const code = (detail as { code?: unknown }).code;
      if (typeof code === "string") return code.replaceAll("_", " ");
    }
  }
  return fallback;
}

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function statusLabel(value: string): string {
  return value.replaceAll("_", " ");
}

function roleLabel(role: AgentRole): string {
  return roles.find((item) => item.value === role)?.label ?? role;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function AgentWorkspace() {
  const { data: authSession, isPending } = authClient.useSession();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  const [jobs, setJobs] = useState<AgentJob[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedJobId, setSelectedJobId] = useState("");
  const [agentRole, setAgentRole] = useState<AgentRole>("research");
  const [task, setTask] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const getToken = useCallback(async () => {
    const result = await authClient.token();
    const token = result.data?.token;
    if (!token) throw new Error("Your signed-in session did not provide an Atlas API token.");
    return token;
  }, []);

  const apiFetch = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const token = await getToken();
    const response = await fetch(atlasApiUrl(path), {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers
      }
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(errorText(body, `Atlas request failed (${response.status}).`));
    return body as T;
  }, [getToken]);

  const loadWorkspaceData = useCallback(async (workspaceId: string) => {
    const [sessionResult, jobResult] = await Promise.all([
      apiFetch<{ sessions: AgentSession[] }>(`/api/v1/workspaces/${workspaceId}/agent-sessions?limit=50`),
      apiFetch<{ jobs: AgentJob[] }>(`/api/v1/workspaces/${workspaceId}/agent-jobs?limit=50`)
    ]);
    setSessions(sessionResult.sessions);
    setJobs(jobResult.jobs);
    setSelectedSessionId((current) =>
      current && sessionResult.sessions.some((item) => item.id === current)
        ? current
        : sessionResult.sessions[0]?.id ?? ""
    );
    setSelectedJobId((current) =>
      current && jobResult.jobs.some((item) => item.id === current)
        ? current
        : jobResult.jobs[0]?.id ?? ""
    );
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (isPending) return;
      if (!authSession?.user) {
        setLoading(false);
        return;
      }
      try {
        const profile = await apiFetch<{ workspaces: Workspace[] }>("/api/v1/me");
        if (!active) return;
        const currentWorkspace = profile.workspaces[0] ?? null;
        setWorkspace(currentWorkspace);
        if (currentWorkspace) await loadWorkspaceData(currentWorkspace.id);
      } catch (error) {
        if (active) setNotice({
          kind: "error",
          message: error instanceof Error ? error.message : "Could not load the agent workspace."
        });
      } finally {
        if (active) setLoading(false);
      }
    }
    void bootstrap();
    return () => { active = false; };
  }, [apiFetch, authSession?.user, isPending, loadWorkspaceData]);

  const hasActiveJobs = useMemo(
    () => jobs.some((item) => item.status === "queued" || item.status === "running"),
    [jobs]
  );

  useEffect(() => {
    if (!workspace || !hasActiveJobs) return;
    let active = true;
    const timer = window.setInterval(() => {
      void apiFetch<{ jobs: AgentJob[] }>(
        `/api/v1/workspaces/${workspace.id}/agent-jobs?limit=50`
      ).then((result) => {
        if (active) setJobs(result.jobs);
      }).catch((error: unknown) => {
        if (active) setNotice({
          kind: "error",
          message: error instanceof Error ? error.message : "Could not refresh agent job status."
        });
      });
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [apiFetch, hasActiveJobs, workspace]);

  const selectedSession = sessions.find((item) => item.id === selectedSessionId) ?? null;
  const selectedJob = jobs.find((item) => item.id === selectedJobId) ?? jobs[0] ?? null;
  const selectedRole = roles.find((item) => item.value === agentRole) ?? roles[2];
  const latestSummary = asRecord(selectedJob?.result).summary;
  const toolResults = Array.isArray(asRecord(selectedJob?.result).tool_results)
    ? (asRecord(selectedJob?.result).tool_results as unknown[]).map(asRecord)
    : [];

  function chooseSession(value: string) {
    setSelectedSessionId(value);
    const match = sessions.find((item) => item.id === value);
    if (match) setAgentRole(match.role);
  }

  async function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !task.trim()) return;
    setBusy("submit");
    setNotice(null);
    try {
      let targetSession = sessions.find(
        (item) => item.id === selectedSessionId && item.role === agentRole && item.status === "active"
      );
      if (!targetSession) {
        targetSession = await apiFetch<AgentSession>(
          `/api/v1/workspaces/${workspace.id}/agent-sessions`,
          {
            method: "POST",
            body: JSON.stringify({
              role: agentRole,
              title: `${roleLabel(agentRole)} workspace`
            })
          }
        );
        setSessions((current) => [targetSession as AgentSession, ...current]);
        setSelectedSessionId(targetSession.id);
      }

      const job = await apiFetch<AgentJob>(
        `/api/v1/workspaces/${workspace.id}/agent-jobs`,
        {
          method: "POST",
          body: JSON.stringify({ session_id: targetSession.id, task: task.trim(), context: {} })
        }
      );
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
      setSelectedJobId(job.id);
      setTask("");
      setNotice({ kind: "success", message: `${roleLabel(agentRole)} accepted the task. It will run through the configured Atlas worker.` });
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "The task could not be queued."
      });
    } finally {
      setBusy(null);
    }
  }

  async function cancelJob(jobId: string) {
    if (!workspace) return;
    setBusy(`cancel:${jobId}`);
    setNotice(null);
    try {
      const result = await apiFetch<AgentJob>(
        `/api/v1/workspaces/${workspace.id}/agent-jobs/${jobId}/cancel`,
        { method: "POST" }
      );
      setJobs((current) => current.map((item) => item.id === result.id ? result : item));
      setNotice({
        kind: "info",
        message: result.status === "cancelled" ? "Queued task cancelled." : "Cancellation requested. The worker will stop at its next checkpoint."
      });
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not cancel this task."
      });
    } finally {
      setBusy(null);
    }
  }

  async function refreshJobs() {
    if (!workspace) return;
    setBusy("refresh");
    try {
      await loadWorkspaceData(workspace.id);
      setNotice({ kind: "success", message: "Agent sessions and task history refreshed." });
    } catch (error) {
      setNotice({
        kind: "error",
        message: error instanceof Error ? error.message : "Refresh failed."
      });
    } finally {
      setBusy(null);
    }
  }

  if (loading || isPending) {
    return (
      <div className="agent-loading" role="status">
        <LoaderCircle size={18} className="agent-spinner" />
        Loading your agent workspace…
      </div>
    );
  }

  if (!authSession?.user) {
    return (
      <section className="agent-empty-page">
        <div className="agent-empty-icon"><Bot size={22} /></div>
        <h2>Sign in to use Atlas Agents</h2>
        <p>Agent sessions and task history are available to authenticated workspace members.</p>
        <a href="/auth/sign-in" className="button-primary">Sign in <ArrowUpRight size={14} /></a>
      </section>
    );
  }

  if (!workspace) {
    return (
      <section className="agent-empty-page">
        <div className="agent-empty-icon"><ShieldCheck size={22} /></div>
        <h2>No workspace available</h2>
        <p>Your account needs an Atlas workspace with research access before it can queue agent tasks.</p>
      </section>
    );
  }

  return (
    <div className="agent-page">
      <PageHeader
        eyebrow="Atlas / Agent operations"
        title="Agent workspace"
        description="Delegate bounded research and paper-simulation tasks to role-based agents. Jobs run through the durable Atlas worker and retain workspace-scoped history."
        action={
          <button className="button-secondary" type="button" onClick={() => void refreshJobs()} disabled={busy !== null}>
            <RefreshCw size={14} className={busy === "refresh" ? "agent-spinner" : ""} />
            Refresh
          </button>
        }
      />

      <div className="agent-status-strip">
        <div className="agent-status-icon"><Activity size={16} /></div>
        <div>
          <strong>Workspace-scoped agent runtime</strong>
          <span>{workspace.name} · {sessions.length} sessions · {jobs.length} recent tasks</span>
        </div>
        <span className={hasActiveJobs ? "agent-runtime-state active" : "agent-runtime-state"}>
          <span /> {hasActiveJobs ? "Tasks running or queued" : "Queue idle"}
        </span>
      </div>

      {notice ? (
        <div className={`agent-notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {notice.kind === "error" ? <XCircle size={16} /> : notice.kind === "success" ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
          <span>{notice.message}</span>
        </div>
      ) : null}

      <div className="agent-layout">
        <section className="agent-compose-panel">
          <div className="agent-panel-heading">
            <div className="agent-panel-icon"><Sparkles size={18} /></div>
            <div>
              <p className="agent-eyebrow">New task</p>
              <h2>What should Atlas do?</h2>
            </div>
          </div>

          <div className="agent-role-grid" role="group" aria-label="Choose an agent role">
            {roles.map((item) => (
              <button
                className={`agent-role-option${agentRole === item.value ? " selected" : ""}`}
                key={item.value}
                type="button"
                onClick={() => setAgentRole(item.value)}
                aria-pressed={agentRole === item.value}
              >
                <span className="agent-role-radio" />
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </button>
            ))}
          </div>

          <form className="agent-task-form" onSubmit={(event) => void submitTask(event)}>
            <label htmlFor="agent-task-input">Task instructions</label>
            <textarea
              id="agent-task-input"
              value={task}
              onChange={(event) => setTask(event.target.value)}
              placeholder={`Describe the outcome you need from ${selectedRole.label}…`}
              rows={5}
              maxLength={10000}
              required
            />
            <div className="agent-form-meta">
              <span>Be specific about the result, data and constraints.</span>
              <span>{task.length.toLocaleString()} / 10,000</span>
            </div>
            <div className="agent-suggestions" aria-label="Suggested tasks">
              {suggestions.map((item) => (
                <button type="button" key={item} onClick={() => setTask(item)}>{item}</button>
              ))}
            </div>
            {agentRole === "trader" ? (
              <div className="agent-safety-note">
                <ShieldCheck size={15} />
                <span>Trader can run historical paper simulations only. It cannot submit live exchange orders, access API keys or approve a trading mandate.</span>
              </div>
            ) : null}
            <div className="agent-form-footer">
              <div className="agent-session-select">
                <label htmlFor="agent-session">Session</label>
                <select id="agent-session" value={selectedSessionId} onChange={(event) => chooseSession(event.target.value)}>
                  <option value="">Create a new session when submitted</option>
                  {sessions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {roleLabel(item.role)} · {item.title}
                    </option>
                  ))}
                </select>
              </div>
              <button className="agent-submit-button" type="submit" disabled={busy !== null || !task.trim()}>
                {busy === "submit" ? <LoaderCircle size={16} className="agent-spinner" /> : <Play size={15} />}
                {busy === "submit" ? "Queueing…" : "Run agent task"}
              </button>
            </div>
          </form>
        </section>

        <section className="agent-activity-panel">
          <div className="agent-panel-heading">
            <div className="agent-panel-icon"><Clock3 size={18} /></div>
            <div>
              <p className="agent-eyebrow">Execution history</p>
              <h2>Recent tasks</h2>
            </div>
            <span className="agent-count">{jobs.length}</span>
          </div>

          {jobs.length === 0 ? (
            <div className="agent-empty-state">
              <div className="agent-empty-icon"><Bot size={20} /></div>
              <strong>No agent tasks yet</strong>
              <p>Start with a dataset inspection or research task. Results and tool evidence will appear here.</p>
            </div>
          ) : (
            <div className="agent-job-list">
              {jobs.map((item) => (
                <button
                  className={`agent-job-row${selectedJobId === item.id ? " selected" : ""}`}
                  type="button"
                  key={item.id}
                  onClick={() => setSelectedJobId(item.id)}
                >
                  <span className={`agent-job-indicator ${item.status}`}>
                    {item.status === "running" ? <LoaderCircle size={15} className="agent-spinner" /> : item.status === "succeeded" ? <CheckCircle2 size={15} /> : item.status === "failed" || item.status === "cancelled" ? <XCircle size={15} /> : <Clock3 size={15} />}
                  </span>
                  <span className="agent-job-copy">
                    <strong>{item.task}</strong>
                    <small>{roleLabel(item.role)} · {formatDate(item.created_at)}</small>
                  </span>
                  <span className={`agent-job-status ${item.status}`}>{statusLabel(item.status)}</span>
                </button>
              ))}
            </div>
          )}

          {selectedJob ? (
            <div className="agent-job-detail">
              <div className="agent-detail-header">
                <div>
                  <p className="agent-eyebrow">Selected task</p>
                  <strong>{roleLabel(selectedJob.role)} · {statusLabel(selectedJob.status)}</strong>
                </div>
                {(selectedJob.status === "queued" || selectedJob.status === "running") ? (
                  <button
                    className="agent-cancel-button"
                    type="button"
                    onClick={() => void cancelJob(selectedJob.id)}
                    disabled={busy !== null}
                  >
                    {busy === `cancel:${selectedJob.id}` ? <LoaderCircle size={13} className="agent-spinner" /> : <Square size={12} />}
                    Cancel
                  </button>
                ) : null}
              </div>
              <p className="agent-detail-task">{selectedJob.task}</p>
              {typeof latestSummary === "string" ? <p className="agent-result-summary">{latestSummary}</p> : null}
              {selectedJob.error_code ? (
                <div className="agent-error-code">Execution failed: {statusLabel(selectedJob.error_code)}</div>
              ) : null}
              {toolResults.length > 0 ? (
                <div className="agent-tool-results">
                  <span>Tool evidence</span>
                  {toolResults.map((item, index) => (
                    <div key={String(item.tool_name ?? index)}>
                      <strong>{String(item.tool_name ?? "Tool")}</strong>
                      <small>{String(item.effect ?? "read")}</small>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="agent-detail-meta">
                <span>Created {formatDate(selectedJob.created_at)}</span>
                <span>{selectedJob.attempts} / {selectedJob.max_attempts} attempts</span>
                <span className="agent-job-id">{selectedJob.id.slice(0, 8)}</span>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <div className="agent-boundary-note">
        <ShieldCheck size={16} />
        <p><strong>Execution boundary:</strong> agents can only call host-registered tools allowed by their role. Research and paper tools are separate from the broker execution service. Every live order still requires the independent execution policy, trusted account evidence, mandate controls and the configured human-approval path.</p>
      </div>
    </div>
  );
}
