import { useMemo, useState } from 'react';
import type { ToolCallRecord } from '../types';

interface Props {
  tools: ToolCallRecord[];
  dense?: boolean;
}

function truncate(s: string, n = 8000): string {
  if (s.length <= n) return s;
  return `${s.slice(0, n)}\n… (${s.length - n} karakter daha)`;
}

export function ToolCallPanel({ tools, dense = true }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = query
      ? tools.filter(
          (t) =>
            t.toolName.toLowerCase().includes(query) ||
            t.output.toLowerCase().includes(query),
        )
      : tools;
    return [...list].reverse();
  }, [tools, q]);

  if (tools.length === 0) {
    return (
      <div className="tools-empty">
        <span className="material-symbols-outlined">build</span>
        <p>Çağrılan araçlar burada listelenir</p>
      </div>
    );
  }

  return (
    <div className={`tools-page${dense ? ' dense' : ''}`}>
      <div className="tools-filter">
        <span className="material-symbols-outlined">filter_alt</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Araç adına veya çıktıya göre filtrele…"
        />
        <span className="tools-count">{filtered.length}/{tools.length}</span>
      </div>

      <div className={`tools${dense ? '' : ' tools-grid'}`}>
        {filtered.map((t) => {
          const open = openId === t.id;
          return (
            <div key={t.id} className={`tool-card${open ? ' open' : ''}`}>
              <button
                type="button"
                className="tool-head"
                onClick={() => setOpenId(open ? null : t.id)}
              >
                <div className="tool-icon">
                  <span className="material-symbols-outlined">terminal</span>
                </div>
                <span className="tool-name">{t.toolName}</span>
                <span className="tool-time">{t.timestamp}</span>
                <span className="material-symbols-outlined tool-chevron">expand_more</span>
              </button>
              {open && (
                <div className="tool-body">
                  <pre className="tool-output">{truncate(t.output)}</pre>
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="tools-empty compact">
            <p>Filtreyle eşleşen araç yok</p>
          </div>
        )}
      </div>
    </div>
  );
}
