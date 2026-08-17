import { useEffect, useMemo, useRef, useState } from 'react';
import type { FeedItem, FeedItemType } from '../types';

interface Props {
  items: FeedItem[];
}

const FILTERS: { id: 'all' | FeedItemType; label: string }[] = [
  { id: 'all', label: 'ALL' },
  { id: 'progress', label: 'PROGRESS' },
  { id: 'detail', label: 'TOOLS' },
  { id: 'telemetry', label: 'LLM' },
  { id: 'system', label: 'SYS' },
];

export function LiveFeed({ items }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<'all' | FeedItemType>('all');
  const stickRef = useRef(true);

  const filtered = useMemo(
    () => (filter === 'all' ? items : items.filter((i) => i.type === filter)),
    [items, filter],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [filtered]);

  if (items.length === 0) {
    return (
      <div className="feed-empty">
        <span className="material-symbols-outlined">sensors</span>
        <p>Ajan başladığında canlı loglar burada akar</p>
      </div>
    );
  }

  return (
    <div className="signals-wrap">
      <div className="signals-filters">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`sig-chip${filter === f.id ? ' active' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
        <span className="map-info">{filtered.length} event</span>
      </div>

      <div
        className="feed feed-full"
        ref={ref}
        onScroll={() => {
          const el = ref.current;
          if (!el) return;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {filtered.map((item) => (
          <div key={item.id} className={`feed-item ${item.type}`}>
            <span className="feed-ts">{item.ts}</span>
            <span className="feed-type">{item.type}</span>
            <span className="feed-msg">
              {item.type === 'detail' && item.toolName
                ? `🔧 ${item.toolName}`
                : item.msg}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
