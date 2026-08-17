import type { AgentStatus, TelemetrySummary, ToolCallRecord, FeedItem } from '../types';

interface Props {
  telemetry: TelemetrySummary;
  agents: AgentStatus[];
  tools: ToolCallRecord[];
  feedItems: FeedItem[];
  isProcessing: boolean;
  sessionId: string | null;
  messageCount: number;
}

function fmtCost(n: number): string {
  if (!n) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(5)}`;
  return `$${n.toFixed(4)}`;
}

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function shortModel(m: string | null): string {
  if (!m) return '—';
  const parts = m.split('/');
  return parts[parts.length - 1] || m;
}

export function OpsDashboard({
  telemetry: t,
  agents,
  tools,
  feedItems,
  isProcessing,
  sessionId,
  messageCount,
}: Props) {
  const toolCounts = tools.reduce<Record<string, number>>((acc, x) => {
    acc[x.toolName] = (acc[x.toolName] || 0) + 1;
    return acc;
  }, {});
  const topTools = Object.entries(toolCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const maxTool = topTools[0]?.[1] || 1;
  const recent = [...feedItems].slice(-12).reverse();

  const ctxPct = t.lastContextPct != null ? Math.min(100, Math.max(0, t.lastContextPct)) : null;

  return (
    <div className="ops-grid">
      <div className="ops-hero">
        <div className="ops-status-ring">
          <div className={`ops-ring${isProcessing ? ' live' : ''}`}>
            <span className="material-symbols-outlined">
              {isProcessing ? 'radar' : 'shield'}
            </span>
          </div>
          <div>
            <div className="ops-status-label">
              {isProcessing ? 'INVESTIGATION ACTIVE' : 'STANDBY'}
            </div>
            <div className="ops-status-sub">
              Session {sessionId ? sessionId.slice(0, 12) : '—'} · {messageCount} msg
            </div>
          </div>
        </div>
        <div className="ops-hero-stats">
          <div>
            <span className="tel-label">LLM Calls</span>
            <strong className="ops-big">{t.calls}</strong>
          </div>
          <div>
            <span className="tel-label">Cost</span>
            <strong className="ops-big cost">{fmtCost(t.costUsd)}</strong>
          </div>
          <div>
            <span className="tel-label">Tokens</span>
            <strong className="ops-big">{fmtNum(t.totalTokens)}</strong>
          </div>
        </div>
      </div>

      <div className="ops-card">
        <h3>Model & Latency</h3>
        <div className="ops-kv">
          <span>Last model</span>
          <strong title={t.lastModel ?? undefined}>{shortModel(t.lastModel)}</strong>
        </div>
        <div className="ops-kv">
          <span>Latency</span>
          <strong>
            {t.lastLatencyMs != null ? `${(t.lastLatencyMs / 1000).toFixed(2)}s` : '—'}
          </strong>
        </div>
        <div className="ops-kv">
          <span>Errors</span>
          <strong className={t.errors ? 'err' : ''}>{t.errors}</strong>
        </div>
        <div className="ops-kv">
          <span>Priced calls</span>
          <strong>{t.pricedCalls}</strong>
        </div>
      </div>

      <div className="ops-card">
        <h3>Context Window</h3>
        <div className="ctx-meter">
          <div
            className="ctx-fill"
            style={{ width: `${ctxPct ?? 0}%` }}
          />
        </div>
        <div className="ops-kv">
          <span>Usage</span>
          <strong>{ctxPct != null ? `${Math.round(ctxPct)}%` : 'n/a'}</strong>
        </div>
        <div className="ops-kv">
          <span>Input tokens</span>
          <strong>
            {t.lastInputTokens != null
              ? `${fmtNum(t.lastInputTokens)}${t.lastInputEstimated ? ' ~' : ''}`
              : '—'}
          </strong>
        </div>
        <div className="ops-kv">
          <span>Limit</span>
          <strong>
            {t.lastContextLimit != null ? fmtNum(t.lastContextLimit) : '—'}
          </strong>
        </div>
      </div>

      <div className="ops-card">
        <h3>Token Split</h3>
        <div className="token-bars">
          <div className="token-row">
            <span>Prompt</span>
            <div className="bar-track">
              <div
                className="bar-fill prompt"
                style={{
                  width: `${t.totalTokens ? (t.promptTokens / t.totalTokens) * 100 : 0}%`,
                }}
              />
            </div>
            <strong>{fmtNum(t.promptTokens)}</strong>
          </div>
          <div className="token-row">
            <span>Completion</span>
            <div className="bar-track">
              <div
                className="bar-fill completion"
                style={{
                  width: `${t.totalTokens ? (t.completionTokens / t.totalTokens) * 100 : 0}%`,
                }}
              />
            </div>
            <strong>{fmtNum(t.completionTokens)}</strong>
          </div>
        </div>
      </div>

      <div className="ops-card">
        <h3>Agent Fleet</h3>
        <div className="ops-agents">
          {agents.map((a) => (
            <div
              key={a.key}
              className={`ops-agent${a.active ? ' active' : ''}`}
              data-agent={a.key}
            >
              <span className="dot" />
              <span>{a.label}</span>
              <span className="ops-agent-state">{a.active ? 'HOT' : 'IDLE'}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="ops-card wide">
        <h3>Top Tools</h3>
        {topTools.length === 0 ? (
          <p className="muted">Henüz araç çağrısı yok</p>
        ) : (
          <div className="top-tools">
            {topTools.map(([name, count]) => (
              <div key={name} className="top-tool-row">
                <span className="tt-name">{name}</span>
                <div className="bar-track">
                  <div
                    className="bar-fill tool"
                    style={{ width: `${(count / maxTool) * 100}%` }}
                  />
                </div>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="ops-card wide">
        <h3>Recent Signals</h3>
        {recent.length === 0 ? (
          <p className="muted">Sinyal yok</p>
        ) : (
          <div className="ops-recent">
            {recent.map((f) => (
              <div key={f.id} className={`ops-recent-row ${f.type}`}>
                <span className="feed-ts">{f.ts}</span>
                <span>
                  {f.type === 'detail' && f.toolName ? `🔧 ${f.toolName}` : f.msg}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
