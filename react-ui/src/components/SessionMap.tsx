import { useCallback, useEffect, useRef, useState } from 'react';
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

interface Props {
  dirty: boolean;
  active: boolean;
  onClean: () => void;
  /** Full-page mode uses larger canvas styling */
  fullscreen?: boolean;
}

// Backend `kind` değerleri: session | query | agent | tool | entity | source | topic
// `subtype` daha spesifik (person, email, username, url…) — varsa o tercih edilir.
const TYPE_COLOR: Record<string, string> = {
  session: '#ffffff',
  query: '#7af0ff',
  agent: '#00e8ff',
  tool: '#00ffc8',
  entity: '#39ff88',
  source: '#3d9eff',
  topic: '#ff8c5a',
  person: '#8b7cff',
  email: '#ffc14a',
  username: '#ff5cad',
  url: '#3d9eff',
  domain: '#00ffc8',
  github: '#00e8ff',
  default: '#00c2d4',
};

const colorFor = (t: string) => TYPE_COLOR[t] ?? TYPE_COLOR.default;

const REST_ENERGY = 0.35;

export function SessionMap({ dirty, active, onClean, fullscreen }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [info, setInfo] = useState('');
  const [empty, setEmpty] = useState(true);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<LayoutNode | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; node: LayoutNode } | null>(null);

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
  selectedRef.current = selected;

  const size = useCallback(() => {
    const wrap = wrapRef.current;
    return { w: wrap?.clientWidth || 400, h: wrap?.clientHeight || 300 };
  }, []);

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

    for (const l of links) {
      const a = byId.get(l.source);
      const b = byId.get(l.target);
      if (!a || !b) continue;
      const hot = near ? near.has(l.source) && near.has(l.target) : false;
      const dim = near && !hot;
      parts.push(
        `<line class="map-link${hot ? ' hot' : ''}${dim ? ' dim' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" style="stroke-width:${(hot ? 1.9 : 1.2) * inv}px" />`,
      );
      // Etiket yalnızca çizgi onu taşıyacak kadar uzunsa — kısa kenarlarda üst üste biner
      if (hot && l.label && vp.k > 0.7) {
        const len = Math.hypot(b.x - a.x, b.y - a.y) * vp.k;
        if (len > l.label.length * 6.5 + 24) {
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
          // Metni ters çevirmeden çizgiye hizala
          const rot = angle > 90 || angle < -90 ? angle + 180 : angle;
          parts.push(
            `<text class="map-link-label" x="${mx}" y="${my - 4 * inv}" text-anchor="middle" transform="rotate(${rot.toFixed(1)} ${mx} ${my})" style="font-size:${9 * inv}px;stroke-width:${3 * inv}px">${escapeXml(l.label)}</text>`,
          );
        }
      }
    }

    for (const n of nodes) {
      const c = colorFor(n.type);
      const isSel = sel === n.id;
      const dim = near ? !near.has(n.id) : false;
      const r = nodeRadius(n, isSel);
      const label = n.label.length > 20 ? `${n.label.slice(0, 18)}…` : n.label;
      parts.push(
        `<g class="map-node${isSel ? ' selected' : ''}${dim ? ' dim' : ''}" data-id="${escapeAttr(n.id)}" style="color:${c}">` +
          `<circle cx="${n.x}" cy="${n.y}" r="${r + 5}" fill="${c}1a" stroke="none" />` +
          `<circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${c}30" stroke="${c}" stroke-width="${(isSel ? 2.5 : 1.5) * inv}" />` +
          `<circle cx="${n.x}" cy="${n.y}" r="2.5" fill="${c}" />` +
          (vp.k > 0.55 || isSel
            ? `<text x="${n.x}" y="${n.y + r + 13 * inv}" text-anchor="middle" style="font-size:${10 * inv}px;stroke-width:${3 * inv}px">${escapeXml(label)}</text>`
            : '') +
          `</g>`,
      );
    }

    parts.push('</g>');
    svg.innerHTML = parts.join('');
  }, [size]);

  const tick = useCallback(() => {
    const { w, h } = size();
    const energy = simulationStep(nodesRef.current, linksRef.current, alphaRef.current, {
      width: w,
      height: h,
      linkDistance: 100,
      charge: 2400,
    });
    alphaRef.current = Math.max(alphaRef.current * 0.985, 0.05);

    if (energy > REST_ENERGY || dragNodeRef.current) {
      render();
      rafRef.current = requestAnimationFrame(tick);
    } else {
      // Simülasyon durdu: kullanıcı görünümü kendi ayarlamadıysa grafı tuvale sığdır
      if (fitPendingRef.current) {
        vpRef.current = fitViewport(nodesRef.current, w, h);
        fitPendingRef.current = false;
      }
      render();
      rafRef.current = 0;
    }
  }, [render, size]);

  const kick = useCallback(
    (alpha = 1) => {
      alphaRef.current = Math.max(alphaRef.current, alpha);
      if (!rafRef.current) rafRef.current = requestAnimationFrame(tick);
    },
    [tick],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiUrl('/api/session-graph'), { cache: 'no-store' });
      if (!res.ok) throw new Error(res.statusText);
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

      // Konumları koru — periyodik yenilemede graf sıfırdan zıplamasın
      const prev = new Map(nodesRef.current.map((n) => [n.id, n]));

      const nodes: LayoutNode[] = rawNodes.map((n, i) => {
        const id = String(n.id ?? i);
        // Backend `kind` + `subtype` gönderir; subtype daha spesifik olduğu için önce denenir
        const subtype = n.subtype != null ? String(n.subtype).toLowerCase() : '';
        const kind = String(n.kind ?? n.type ?? n.group ?? 'default').toLowerCase();
        const old = prev.get(id);
        return {
          id,
          label: String(n.label ?? n.name ?? id),
          type: subtype && TYPE_COLOR[subtype] ? subtype : kind,
          x: old?.x ?? 0,
          y: old?.y ?? 0,
          vx: 0,
          vy: 0,
          degree: 0,
          pinned: old?.pinned,
        };
      });

      const known = new Set(nodes.map((n) => n.id));
      const links: LayoutLink[] = rawLinks
        .map((l) => ({
          source: refId(l.source ?? l.from),
          target: refId(l.target ?? l.to),
          label:
            l.relation != null
              ? String(l.relation)
              : l.label != null
                ? String(l.label)
                : l.type != null
                  ? String(l.type)
                  : undefined,
        }))
        .filter((l) => known.has(l.source) && known.has(l.target));

      computeDegrees(nodes, links);
      nodesRef.current = nodes;
      linksRef.current = links;

      // Yalnızca yeni gelen düğümlere başlangıç konumu ver
      const fresh = nodes.filter((n) => !prev.has(n.id));
      const { w, h } = size();
      // Graf büyüdüyse yeniden sığdır
      if (fresh.length) fitPendingRef.current = true;
      if (fresh.length === nodes.length) {
        seedLayout(nodes, w, h);
      } else if (fresh.length) {
        // Yeni düğümleri merkez çevresine serp; simülasyon yerine oturtur
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(w, h) * 0.3;
        fresh.forEach((n, i) => {
          const a = (i / Math.max(fresh.length, 1)) * Math.PI * 2;
          n.x = cx + Math.cos(a) * r;
          n.y = cy + Math.sin(a) * r;
        });
      }

      setEmpty(nodes.length === 0);
      setInfo(nodes.length ? `${nodes.length} NODE · ${links.length} LINK` : '');
      // Seçili düğüm kaybolduysa seçimi temizle
      setSelected((cur) => (cur && known.has(cur.id) ? (nodes.find((n) => n.id === cur.id) ?? null) : null));
      onClean();

      if (nodes.length) kick(1);
      else if (svgRef.current) svgRef.current.innerHTML = '';
    } catch {
      setInfo('GRAPH OFFLINE');
    } finally {
      setLoading(false);
    }
  }, [kick, onClean, size]);

  useEffect(() => {
    if (active && dirty) load();
  }, [active, dirty, load]);

  // Sekmeye geri dönüldüğünde animasyonu canlandır
  useEffect(() => {
    if (active && nodesRef.current.length) kick(0.4);
  }, [active, kick]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  useEffect(() => {
    render();
  }, [selected, render]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (nodesRef.current.length) kick(0.5);
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [kick]);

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

      const g = (e.target as Element).closest('.map-node') as SVGGElement | null;
      const id = g?.getAttribute('data-id');
      const n = id ? nodesRef.current.find((x) => x.id === id) : undefined;
      setHover(n ? { x: px, y: py, node: n } : null);
    };

    const onUp = (e: MouseEvent) => {
      const drag = dragNodeRef.current;
      if (drag) {
        const n = nodesRef.current.find((x) => x.id === drag.id) ?? null;
        if (n && !drag.moved) {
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
    // `empty` bağımlılığı şart: <svg> yalnızca graf doluyken render edilir, bu yüzden
    // listener'lar ancak eleman DOM'a girdikten sonra bağlanabilir.
  }, [kick, render, empty]);

  const resetView = useCallback(() => {
    vpRef.current = { k: 1, tx: 0, ty: 0 };
    fitPendingRef.current = true;
    const { w, h } = size();
    for (const n of nodesRef.current) n.pinned = false;
    seedLayout(nodesRef.current, w, h);
    kick(1);
  }, [kick, size]);

  return (
    <div className={`map-wrap${fullscreen ? ' fullscreen' : ''}`}>
      <div className="map-toolbar">
        <span className="map-info">{loading ? 'SCANNING…' : info}</span>
        {selected && (
          <span className="map-sel">
            <span className="dot" style={{ background: colorFor(selected.type) }} />
            {selected.label}
            <em>
              {selected.type} · {selected.degree} bağlantı
            </em>
          </span>
        )}
        <button type="button" className="btn" onClick={resetView} title="Görünümü sıfırla">
          <span className="material-symbols-outlined">recenter</span>
          Sıfırla
        </button>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          <span className="material-symbols-outlined">refresh</span>
          Yenile
        </button>
      </div>
      <div className="map-canvas" ref={wrapRef}>
        {empty && !loading ? (
          <div className="map-empty">
            <span className="material-symbols-outlined">hub</span>
            <p>Oturum ağı araştırma ilerledikçe oluşur</p>
          </div>
        ) : (
          <>
            <svg ref={svgRef} />
            {hover && (
              <div className="map-tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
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
    </div>
  );
}
