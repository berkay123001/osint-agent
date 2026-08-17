import type { TelemetrySummary } from '../types';

interface Props {
  telemetry: TelemetrySummary;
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

export function TelemetryStrip({ telemetry: t }: Props) {
  const ctx =
    t.lastContextPct != null ? `${Math.round(t.lastContextPct)}%` : 'n/a';
  const lat =
    t.lastLatencyMs != null ? `${(t.lastLatencyMs / 1000).toFixed(1)}s` : '—';

  return (
    <div className="telemetry">
      <div className="tel-card">
        <span className="tel-label">LLM</span>
        <strong className="tel-value">{t.calls}</strong>
        <span className="tel-sub">{t.errors} hata</span>
      </div>
      <div className="tel-card">
        <span className="tel-label">Token</span>
        <strong className="tel-value">{fmtNum(t.totalTokens)}</strong>
        <span className="tel-sub">
          {fmtNum(t.promptTokens)}↑ {fmtNum(t.completionTokens)}↓
        </span>
      </div>
      <div className="tel-card">
        <span className="tel-label">Maliyet</span>
        <strong className="tel-value cost">{fmtCost(t.costUsd)}</strong>
        <span className="tel-sub">tahmini</span>
      </div>
      <div className="tel-card">
        <span className="tel-label">Model</span>
        <strong className="tel-value model" title={t.lastModel ?? undefined}>
          {shortModel(t.lastModel)}
        </strong>
        <span className="tel-sub">{lat}</span>
      </div>
      <div className="tel-card">
        <span className="tel-label">Bağlam</span>
        <strong className="tel-value">{ctx}</strong>
        <span className="tel-sub">son çağrı</span>
      </div>
      <div className="tel-card">
        <span className="tel-label">Prompt</span>
        <strong className="tel-value">{fmtNum(t.promptTokens)}</strong>
        <span className="tel-sub">toplam girdi</span>
      </div>
    </div>
  );
}
