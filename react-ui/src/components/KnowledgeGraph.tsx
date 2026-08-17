import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiUrl } from '../hooks/useSSE';
import {
  computeDegrees,
  escapeAttr,
  escapeXml,
  fitViewport,
  neighborsOf,
  nodeRadius,
  screenToGraph,
  seedLayout,
  simulationStep,
  type LayoutLink,
  type LayoutNode,
  type Viewport,
} from '../lib/graphLayout';

const TYPE_COLOR: Record<string, string> = {
  person: '#8b7cff',
  email: '#ffc14a',
  username: '#ff5cad',
  github: '#00e8ff',
  url: '#3d9eff',
  website: '#3d9eff',
  domain: '#00ffc8',
  phone: '#39ff88',
  organization: '#7af0ff',
  location: '#ff8c5a',
  agent: '#00e8ff',
  tool: '#00ffc8',
  entity: '#39ff88',
  default: '#00c2d4',
};

const colorFor = (t: string) => TYPE_COLOR[t] ?? TYPE_COLOR.default;

/** Simülasyon bu enerjinin altına düştüğünde durur */
const REST_ENERGY = 0.35;

export function KnowledgeGraph() {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [info, setInfo] = useState('—');
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(true);
  const [selected, setSelected] = useState<LayoutNode | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const [typeList, setTypeList] = useState<{ type: string; count: number }[]>([]);
  const [hover, setHover] = useState<{ x: number; y: number; node: LayoutNode } | null>(null);

  const allNodes = useRef<LayoutNode[]>([]);
  const allLinks = useRef<LayoutLink[]>([]);
  const nodesRef = useRef<LayoutNode[]>([]);
  const linksRef = useRef<LayoutLink[]>([]);
  const rafRef = useRef(0);
  const alphaRef = useRef(1);
  const vpRef = useRef<Viewport>({ k: 1, tx: 0, ty: 0 });
  /** Simülasyon durunca grafı tuvale sığdır — kullanıcı pan/zoom yaptıysa devre dışı */
  const fitPendingRef = useRef(true);
  const dragNodeRef = useRef<{
    id: string;
    ox: number;
    oy: number;
    moved: boolean;
    /** mousedown konumu — tıklama/sürükleme ayrımı için */
    sx: number;
    sy: number;
  } | null>(null);
  const panRef = useRef<{ px: number; py: number; tx: number; ty: number } | null>(null);
  const selectedRef = useRef<LayoutNode | null>(null);
  const showLabelsRef = useRef(true);

  selectedRef.current = selected;
  showLabelsRef.current = showLabels;

  const size = useCallback(() => {
    const wrap = wrapRef.current;
    return { w: wrap?.clientWidth || 800, h: wrap?.clientHeight || 500 };
  }, []);

  // ── Çizim ────────────────────────────────────────────
  const render = useCallback(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const { w, h } = size();
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const nodes = nodesRef.current;
    const links = linksRef.current;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const vp = vpRef.current;
    const sel = selectedRef.current?.id;
    const near = sel ? neighborsOf(sel, links) : null;

    // Etiketler ve çizgi kalınlıkları zoom'dan bağımsız sabit ekran boyutunda kalsın
    const inv = 1 / vp.k;

    const parts: string[] = [];
    parts.push(`<g transform="translate(${vp.tx},${vp.ty}) scale(${vp.k})">`);

    // Kenarlar
    for (const l of links) {
      const a = byId.get(l.source);
      const b = byId.get(l.target);
      if (!a || !b) continue;
      const hot = near ? near.has(l.source) && near.has(l.target) : false;
      const dim = near && !hot;
      parts.push(
        `<line class="map-link${hot ? ' hot' : ''}${dim ? ' dim' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" style="stroke-width:${(hot ? 1.9 : 1.2) * inv}px" />`,
      );
      // İlişki etiketi yalnızca seçili düğümün kenarlarında, yeterli zoom'da ve
      // çizgi etiketi taşıyacak kadar uzunsa gösterilir (kısa kenarlarda çakışır)
      if (hot && l.label && vp.k > 0.7) {
        const len = Math.hypot(b.x - a.x, b.y - a.y) * vp.k;
        if (len > l.label.length * 6.5 + 24) {
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
          const rot = angle > 90 || angle < -90 ? angle + 180 : angle;
          parts.push(
            `<text class="map-link-label" x="${mx}" y="${my - 4 * inv}" text-anchor="middle" transform="rotate(${rot.toFixed(1)} ${mx} ${my})" style="font-size:${9 * inv}px;stroke-width:${3 * inv}px">${escapeXml(l.label)}</text>`,
          );
        }
      }
    }

    // Düğümler
    for (const n of nodes) {
      const c = colorFor(n.type);
      const isSel = sel === n.id;
      const dim = near ? !near.has(n.id) : false;
      const r = nodeRadius(n, isSel);
      const label = n.label.length > 22 ? `${n.label.slice(0, 20)}…` : n.label;
      parts.push(
        `<g class="map-node${isSel ? ' selected' : ''}${dim ? ' dim' : ''}" data-id="${escapeAttr(n.id)}" style="color:${c}">` +
          `<circle cx="${n.x}" cy="${n.y}" r="${r + 6}" fill="${c}1a" stroke="none" />` +
          `<circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${c}33" stroke="${c}" stroke-width="${(isSel ? 2.5 : 1.5) * inv}" />` +
          `<circle cx="${n.x}" cy="${n.y}" r="2.5" fill="${c}" />` +
          (showLabelsRef.current && (vp.k > 0.55 || isSel)
            ? `<text x="${n.x}" y="${n.y + r + 13 * inv}" text-anchor="middle" style="font-size:${10 * inv}px;stroke-width:${3 * inv}px">${escapeXml(label)}</text>`
            : '') +
          `</g>`,
      );
    }

    parts.push('</g>');
    svg.innerHTML = parts.join('');
  }, [size]);

  // ── Simülasyon döngüsü ───────────────────────────────
  const tick = useCallback(() => {
    const { w, h } = size();
    const energy = simulationStep(nodesRef.current, linksRef.current, alphaRef.current, {
      width: w,
      height: h,
      linkDistance: 120,
      charge: 3000,
    });
    alphaRef.current = Math.max(alphaRef.current * 0.985, 0.05);

    // Sürükleme sırasında ya da hâlâ hareket varken devam et
    if (energy > REST_ENERGY || dragNodeRef.current) {
      render();
      rafRef.current = requestAnimationFrame(tick);
    } else {
      if (fitPendingRef.current) {
        vpRef.current = fitViewport(nodesRef.current, w, h);
        fitPendingRef.current = false;
      }
      render();
      rafRef.current = 0;
    }
  }, [render, size]);

  /** Simülasyonu yeniden ısıtır ve döngüyü (durmuşsa) başlatır */
  const kick = useCallback(
    (alpha = 1) => {
      alphaRef.current = Math.max(alphaRef.current, alpha);
      if (!rafRef.current) rafRef.current = requestAnimationFrame(tick);
    },
    [tick],
  );

  // ── Filtre ───────────────────────────────────────────
  const applyFilter = useCallback(
    (q: string, type: string | null, reseed: boolean) => {
      const query = q.trim().toLowerCase();
      let nodes = allNodes.current;
      let links = allLinks.current;

      if (type) {
        const match = new Set(nodes.filter((n) => n.type === type).map((n) => n.id));
        for (const l of links) {
          if (match.has(l.source)) match.add(l.target);
          if (match.has(l.target)) match.add(l.source);
        }
        nodes = nodes.filter((n) => match.has(n.id));
        links = links.filter((l) => match.has(l.source) && match.has(l.target));
      }

      if (query) {
        const seed = nodes.filter(
          (n) =>
            n.label.toLowerCase().includes(query) ||
            n.type.toLowerCase().includes(query) ||
            n.id.toLowerCase().includes(query),
        );
        const match = new Set(seed.map((n) => n.id));
        for (const l of links) {
          if (match.has(l.source)) match.add(l.target);
          if (match.has(l.target)) match.add(l.source);
        }
        nodes = nodes.filter((n) => match.has(n.id));
        links = links.filter((l) => match.has(l.source) && match.has(l.target));
      }

      // Konumu koruyarak kopyala — filtre değişince düğümler zıplamasın
      const prev = new Map(nodesRef.current.map((n) => [n.id, n]));
      const next = nodes.map((n) => {
        const old = prev.get(n.id);
        return old ? { ...n, x: old.x, y: old.y, vx: 0, vy: 0, pinned: old.pinned } : { ...n };
      });

      computeDegrees(next, links);
      nodesRef.current = next;
      linksRef.current = links;

      if (reseed || next.every((n) => !prev.has(n.id))) {
        const { w, h } = size();
        seedLayout(next, w, h);
      }

      setEmpty(next.length === 0);
      setInfo(`${next.length} NODE · ${links.length} REL`);
      // Görünen küme değişti — simülasyon durunca yeniden sığdır
      fitPendingRef.current = true;
      if (next.length) kick(1);
      else if (svgRef.current) svgRef.current.innerHTML = '';
    },
    [kick, size],
  );

  // ── Veri yükleme ─────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/graph'), { cache: 'no-store' });
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(detail?.error ?? res.statusText);
      }
      const data = (await res.json()) as {
        nodes?: Array<Record<string, unknown>>;
        links?: Array<Record<string, unknown>>;
        edges?: Array<Record<string, unknown>>;
      };

      const rawNodes = data.nodes ?? [];
      const rawLinks = data.links ?? data.edges ?? [];

      const refId = (v: unknown): string => {
        if (v && typeof v === 'object' && 'id' in v) return String((v as { id: unknown }).id);
        return String(v ?? '');
      };

      // Neo4j exportGraphForVisualization() şeması:
      //   node = { id, label: <Neo4j etiketi = TİP>, properties: { value, name, … } }
      //   edge = { source, target, type: <ilişki adı>, confidence?, source_tool? }
      // `label` görüntülenecek metin değil, node tipidir.
      allNodes.current = rawNodes.map((n) => {
        const props = (n.properties ?? {}) as Record<string, unknown>;
        const id = String(n.id ?? props.value ?? props.name ?? '');
        const type =
          String(n.label ?? n.type ?? n.group ?? 'default')
            .toLowerCase()
            .replace(/[[\]"]/g, '')
            .split(',')[0]
            .trim() || 'default';
        return {
          id,
          label: String(props.value ?? props.name ?? props.title ?? props.text ?? id),
          type,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          degree: 0,
        };
      });

      const known = new Set(allNodes.current.map((n) => n.id));
      allLinks.current = rawLinks
        .map((l) => ({
          source: refId(l.source ?? l.from),
          target: refId(l.target ?? l.to),
          label: l.type != null ? String(l.type) : l.label != null ? String(l.label) : undefined,
        }))
        // Kaynağı ya da hedefi grafta olmayan kenarları at
        .filter((l) => known.has(l.source) && known.has(l.target));

      computeDegrees(allNodes.current, allLinks.current);

      const counts = new Map<string, number>();
      for (const n of allNodes.current) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
      setTypeList(
        [...counts.entries()]
          .map(([type, count]) => ({ type, count }))
          .sort((a, b) => b.count - a.count),
      );

      vpRef.current = { k: 1, tx: 0, ty: 0 };
      setSelected(null);
      applyFilter(filter, typeFilter, true);
    } catch (e) {
      setError((e as Error).message || 'Graf yüklenemedi');
      setInfo('OFFLINE');
      setEmpty(true);
    } finally {
      setLoading(false);
    }
  }, [applyFilter, filter, typeFilter]);

  useEffect(() => {
    load();
    return () => cancelAnimationFrame(rafRef.current);
    // yalnızca mount'ta
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Filtre değişimi (debounce'suz — liste zaten bellekte)
  useEffect(() => {
    if (allNodes.current.length) applyFilter(filter, typeFilter, false);
  }, [filter, typeFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seçim değişince yeniden çiz (vurgulama simülasyondan bağımsız)
  useEffect(() => {
    render();
  }, [selected, showLabels, render]);

  // Konteyner yeniden boyutlanınca yerleşimi tazele
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (nodesRef.current.length) kick(0.5);
      else render();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [kick, render]);

  // ── Fare etkileşimi: sürükle, pan, zoom ──────────────
  useEffect(() => {
    const svg = svgRef.current;
    const wrap = wrapRef.current;
    if (!svg || !wrap) return;

    const localPoint = (e: MouseEvent) => {
      const rect = wrap.getBoundingClientRect();
      return { px: e.clientX - rect.left, py: e.clientY - rect.top };
    };

    const onDown = (e: MouseEvent) => {
      const { px, py } = localPoint(e);
      const g = (e.target as Element).closest('.map-node') as SVGGElement | null;
      const id = g?.getAttribute('data-id');
      const n = id ? nodesRef.current.find((x) => x.id === id) : undefined;

      if (n) {
        const p = screenToGraph(px, py, vpRef.current);
        dragNodeRef.current = { id: n.id, ox: p.x - n.x, oy: p.y - n.y, moved: false, sx: px, sy: py };
        n.pinned = true;
        kick(0.3);
      } else {
        // Boş alan: pan başlat
        const vp = vpRef.current;
        panRef.current = { px, py, tx: vp.tx, ty: vp.ty };
      }
      e.preventDefault();
    };

    const onMove = (e: MouseEvent) => {
      const { px, py } = localPoint(e);

      const drag = dragNodeRef.current;
      if (drag) {
        // Basılı tutarken oluşan sıfır/mikro hareketler tıklamayı iptal etmesin
        if (!drag.moved && Math.hypot(px - drag.sx, py - drag.sy) < 4) return;
        const n = nodesRef.current.find((x) => x.id === drag.id);
        if (n) {
          const p = screenToGraph(px, py, vpRef.current);
          n.x = p.x - drag.ox;
          n.y = p.y - drag.oy;
          n.vx = 0;
          n.vy = 0;
          drag.moved = true;
          kick(0.2);
        }
        return;
      }

      const pan = panRef.current;
      if (pan) {
        fitPendingRef.current = false;
        vpRef.current = { ...vpRef.current, tx: pan.tx + (px - pan.px), ty: pan.ty + (py - pan.py) };
        render();
        return;
      }

      // Hover tooltip
      const g = (e.target as Element).closest('.map-node') as SVGGElement | null;
      const id = g?.getAttribute('data-id');
      const n = id ? nodesRef.current.find((x) => x.id === id) : undefined;
      setHover(n ? { x: px, y: py, node: n } : null);
    };

    const onUp = (e: MouseEvent) => {
      const drag = dragNodeRef.current;
      if (drag) {
        // Sürüklenmediyse tıklama sayılır → seç
        const n = nodesRef.current.find((x) => x.id === drag.id) ?? null;
        if (n && !drag.moved) {
          // Tıklama (sürükleme değil): sabitlemeyi kaldır, seçimi değiştir
          n.pinned = false;
          setSelected((cur) => (cur?.id === n.id ? null : n));
        }
        dragNodeRef.current = null;
      } else if (panRef.current) {
        const { px, py } = localPoint(e);
        const moved = Math.hypot(px - panRef.current.px, py - panRef.current.py) > 3;
        panRef.current = null;
        if (!moved) setSelected(null);
      }
    };

    const onLeave = () => setHover(null);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      fitPendingRef.current = false;
      const { px, py } = localPoint(e);
      const vp = vpRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const k = Math.max(0.25, Math.min(4, vp.k * factor));
      // İmleç altındaki graf noktası sabit kalsın
      const gx = (px - vp.tx) / vp.k;
      const gy = (py - vp.ty) / vp.k;
      vpRef.current = { k, tx: px - gx * k, ty: py - gy * k };
      render();
    };

    svg.addEventListener('mousedown', onDown);
    wrap.addEventListener('mousemove', onMove);
    wrap.addEventListener('mouseleave', onLeave);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mouseup', onUp);
    return () => {
      svg.removeEventListener('mousedown', onDown);
      wrap.removeEventListener('mousemove', onMove);
      wrap.removeEventListener('mouseleave', onLeave);
      wrap.removeEventListener('wheel', onWheel);
      window.removeEventListener('mouseup', onUp);
    };
    // `empty`/`error` bağımlılığı şart: <svg> yalnızca graf doluyken render edilir,
    // bu yüzden listener'lar ancak eleman DOM'a girdikten sonra bağlanabilir.
  }, [kick, render, empty, error]);

  const resetView = useCallback(() => {
    vpRef.current = { k: 1, tx: 0, ty: 0 };
    fitPendingRef.current = true;
    const { w, h } = size();
    for (const n of nodesRef.current) n.pinned = false;
    seedLayout(nodesRef.current, w, h);
    kick(1);
  }, [kick, size]);

  const neighborList = useMemo(() => {
    if (!selected) return [];
    const near = neighborsOf(selected.id, linksRef.current);
    near.delete(selected.id);
    const byId = new Map(nodesRef.current.map((n) => [n.id, n]));
    return [...near].map((id) => byId.get(id)).filter((n): n is LayoutNode => !!n);
  }, [selected]);

  return (
    <div className="kg-view">
      <div className="kg-toolbar">
        <div className="kg-search">
          <span className="material-symbols-outlined">search</span>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Entity, tip veya ID filtrele…"
          />
          {filter && (
            <button type="button" className="kg-clear" onClick={() => setFilter('')} title="Temizle">
              <span className="material-symbols-outlined">close</span>
            </button>
          )}
        </div>
        <span className="map-info">{loading ? 'LOADING…' : info}</span>
        <button
          type="button"
          className={`btn${showLabels ? ' btn-on' : ''}`}
          onClick={() => setShowLabels((s) => !s)}
          title="Etiketleri göster/gizle"
        >
          <span className="material-symbols-outlined">label</span>
          Etiket
        </button>
        <button type="button" className="btn" onClick={resetView} title="Görünümü sıfırla">
          <span className="material-symbols-outlined">recenter</span>
          Sıfırla
        </button>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          <span className="material-symbols-outlined">refresh</span>
          Yenile
        </button>
      </div>

      <div className="kg-main">
        <div className="map-canvas kg-canvas" ref={wrapRef}>
          {error ? (
            <div className="map-empty">
              <span className="material-symbols-outlined">cloud_off</span>
              <p>{error}</p>
              <p className="muted">Neo4j bağlantısını ve `npm run web` servisini kontrol et</p>
            </div>
          ) : empty && !loading ? (
            <div className="map-empty">
              <span className="material-symbols-outlined">account_tree</span>
              <p>
                {allNodes.current.length
                  ? 'Filtreyle eşleşen düğüm yok'
                  : 'Bilgi grafı boş — araştırma bulguları burada birikir'}
              </p>
            </div>
          ) : (
            <>
              <svg ref={svgRef} />
              {hover && (
                <div
                  className="map-tooltip"
                  style={{ left: hover.x + 14, top: hover.y + 14 }}
                >
                  <span className="dot" style={{ background: colorFor(hover.node.type) }} />
                  <strong>{hover.node.label}</strong>
                  <em>
                    {hover.node.type} · {hover.node.degree} bağlantı
                  </em>
                </div>
              )}
              <div className="map-hint">Sürükle · tekerlek ile yakınlaştır · düğüme tıkla</div>
            </>
          )}
        </div>

        <aside className="kg-side">
          <div className="kg-side-block">
            <h3>Seçili düğüm</h3>
            {selected ? (
              <div className="kg-detail">
                <div
                  className="kg-type-pill"
                  style={{
                    color: colorFor(selected.type),
                    borderColor: `${colorFor(selected.type)}55`,
                  }}
                >
                  {selected.type}
                </div>
                <div className="kg-detail-label">{selected.label}</div>
                <div className="kg-detail-id">{selected.id}</div>
                <div className="kg-detail-stat">{selected.degree} bağlantı</div>
                {neighborList.length > 0 && (
                  <div className="kg-neighbors">
                    {neighborList.slice(0, 20).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        className="kg-neighbor"
                        onClick={() => setSelected(n)}
                        title={n.label}
                      >
                        <span className="dot" style={{ background: colorFor(n.type) }} />
                        <span className="kg-neighbor-label">{n.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="muted">Graf üzerinde bir düğüme tıkla</p>
            )}
          </div>

          <div className="kg-side-block">
            <h3>Tipler</h3>
            <div className="kg-legend">
              {typeList.length === 0 && <p className="muted">—</p>}
              {typeList.map(({ type, count }) => (
                <button
                  key={type}
                  type="button"
                  className={`kg-legend-item${typeFilter === type ? ' active' : ''}`}
                  onClick={() => setTypeFilter((t) => (t === type ? null : type))}
                >
                  <span className="dot" style={{ background: colorFor(type) }} />
                  <span className="kg-legend-name">{type}</span>
                  <span className="kg-legend-count">{count}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
