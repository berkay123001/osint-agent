/**
 * Paylaşılan graf yerleşim motoru — SessionMap ve KnowledgeGraph tarafından kullanılır.
 *
 * Tasarım notları:
 * - Başlangıç konumu rastgele değil: derece (degree) sırasına göre konsantrik halkalar.
 *   Yüksek dereceli düğümler merkeze yakın, yapraklar dışa. Bu, simülasyon daha
 *   yakınsamadan önce bile okunabilir bir görüntü verir.
 * - Simülasyon sönümlenip durur (alpha decay). Sonsuza kadar dönen düğüm yok.
 * - İtme kuvveti bir grid ile sınırlandırılır: her düğüm yalnızca komşu hücrelerdekilerle
 *   karşılaştırılır, tam O(n²) yerine.
 */

export interface LayoutNode {
  id: string;
  label: string;
  type: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Komşu sayısı — boyut ve yerleşim halkası bundan türetilir */
  degree: number;
  /** Kullanıcı sürükleyip sabitlediyse konum korunur */
  pinned?: boolean;
}

export interface LayoutLink {
  source: string;
  target: string;
  label?: string;
}

export interface Viewport {
  /** Ölçek (zoom) */
  k: number;
  /** Pan ofseti */
  tx: number;
  ty: number;
}

export const IDENTITY_VIEWPORT: Viewport = { k: 1, tx: 0, ty: 0 };

/** Ekran koordinatını graf koordinatına çevirir */
export function screenToGraph(
  px: number,
  py: number,
  vp: Viewport,
): { x: number; y: number } {
  return { x: (px - vp.tx) / vp.k, y: (py - vp.ty) / vp.k };
}

/** Her düğümün komşu sayısını hesaplar ve `degree` alanına yazar */
export function computeDegrees(nodes: LayoutNode[], links: LayoutLink[]): void {
  const counts = new Map<string, number>();
  for (const l of links) {
    counts.set(l.source, (counts.get(l.source) ?? 0) + 1);
    counts.set(l.target, (counts.get(l.target) ?? 0) + 1);
  }
  for (const n of nodes) n.degree = counts.get(n.id) ?? 0;
}

/** Düğümün çizim yarıçapı — dereceyle logaritmik büyür */
export function nodeRadius(n: LayoutNode, selected: boolean): number {
  const base = 7 + Math.min(Math.log2(n.degree + 1) * 3.2, 9);
  return selected ? base + 3 : base;
}

/**
 * Düğümleri dereceye göre konsantrik halkalara yerleştirir.
 * Aynı halkadaki düğümler altın oranlı açı adımıyla dağıtılır — bu, düğüm sayısı
 * değiştiğinde bile kümelenmeyi önler.
 */
export function seedLayout(
  nodes: LayoutNode[],
  width: number,
  height: number,
): void {
  if (nodes.length === 0) return;

  const cx = width / 2;
  const cy = height / 2;
  // Az düğümle geniş tuvalde dağılım seyrek görünmesin diye yarıçapı düğüm
  // sayısıyla ölçekle; yine de tuvalin dışına taşma.
  const fill = Math.min(1, 0.55 + nodes.length * 0.05);
  // Dikey yarıçap; yatayda ayrıca `stretch` ile genişletilir (aşağıda).
  const maxR = (height / 2 - 40) * 0.95 * fill;

  // Dereceye göre azalan sırala — indeks halka atamasını belirler
  const ordered = [...nodes].sort((a, b) => b.degree - a.degree);

  if (ordered.length === 1) {
    ordered[0].x = cx;
    ordered[0].y = cy;
    ordered[0].vx = 0;
    ordered[0].vy = 0;
    return;
  }

  // Halka kapasiteleri: 1, 6, 12, 18, … (merkezden dışa)
  const rings: LayoutNode[][] = [];
  let idx = 0;
  let ring = 0;
  while (idx < ordered.length) {
    const capacity = ring === 0 ? 1 : ring * 6;
    rings.push(ordered.slice(idx, idx + capacity));
    idx += capacity;
    ring++;
  }

  const ringCount = rings.length;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));

  rings.forEach((members, r) => {
    // Tek halka varsa merkeze koyma, çembere yay
    const radius =
      ringCount === 1 ? maxR * 0.6 : (r / (ringCount - 1)) * maxR;
    members.forEach((n, i) => {
      if (r === 0 && members.length === 1) {
        n.x = cx;
        n.y = cy;
      } else {
        const angle = i * (members.length > 1 ? (Math.PI * 2) / members.length : GOLDEN) + r * GOLDEN;
        // Geniş tuvalde halkalar elipse dönüşür — yatay alan boşa gitmez
        const stretch = Math.min(Math.max(width / Math.max(height, 1), 1), 1.7);
        n.x = cx + Math.cos(angle) * radius * stretch;
        n.y = cy + Math.sin(angle) * radius;
      }
      n.vx = 0;
      n.vy = 0;
    });
  });
}

export interface SimOptions {
  width: number;
  height: number;
  /** Bağlı düğümler arası hedef mesafe */
  linkDistance?: number;
  /** İtme kuvveti katsayısı */
  charge?: number;
}

/**
 * Bir simülasyon adımı çalıştırır ve kalan "enerjiyi" döndürür.
 * Dönen değer eşiğin altına düştüğünde çağıran taraf animasyonu durdurabilir.
 */
export function simulationStep(
  nodes: LayoutNode[],
  links: LayoutLink[],
  alpha: number,
  opts: SimOptions,
): number {
  if (nodes.length === 0) return 0;

  const { width, height } = opts;
  // Az düğüm + geniş tuval → mesafeleri büyüt; kalabalık grafta sıkıştır.
  const roomPerNode = Math.sqrt((width * height) / nodes.length);
  const spread = Math.max(0.9, Math.min(roomPerNode / 120, 3.2));
  const linkDistance = (opts.linkDistance ?? 110) * spread;
  // İtme mesafenin karesiyle azaldığından, yay mesafesiyle aynı oranda ölçeklenmeli
  const charge = (opts.charge ?? 2600) * spread * spread;
  const cx = width / 2;
  const cy = height / 2;

  // ── İtme: uzamsal grid ile yakın komşularla sınırlı ──
  const cell = Math.max(linkDistance, 60);
  const grid = new Map<string, LayoutNode[]>();
  for (const n of nodes) {
    const key = `${Math.floor(n.x / cell)},${Math.floor(n.y / cell)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(n);
    else grid.set(key, [n]);
  }

  for (const n of nodes) {
    const gx = Math.floor(n.x / cell);
    const gy = Math.floor(n.y / cell);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const bucket = grid.get(`${gx + ox},${gy + oy}`);
        if (!bucket) continue;
        for (const m of bucket) {
          if (m === n) continue;
          let dx = n.x - m.x;
          let dy = n.y - m.y;
          let d2 = dx * dx + dy * dy;
          // Tam üst üste binen düğümleri deterministik biçimde ayır
          if (d2 < 0.01) {
            dx = (n.id < m.id ? 1 : -1) * 0.5;
            dy = (n.id < m.id ? -1 : 1) * 0.5;
            d2 = 0.5;
          }
          const force = (charge / d2) * alpha;
          const dist = Math.sqrt(d2);
          n.vx += (dx / dist) * force;
          n.vy += (dy / dist) * force;
        }
      }
    }
  }

  // ── Yay: bağlı düğümleri hedef mesafeye çek ──
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const l of links) {
    const a = byId.get(l.source);
    const b = byId.get(l.target);
    if (!a || !b || a === b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    // Yüksek dereceli çiftler biraz daha uzak dursun — etiketler çakışmasın
    const target = linkDistance + Math.min(a.degree + b.degree, 12) * 4;
    const force = (dist - target) * 0.035 * alpha;
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;
    a.vx += fx;
    a.vy += fy;
    b.vx -= fx;
    b.vy -= fy;
  }

  // ── Merkeze hafif çekim + sönümleme + sınırlama ──
  let energy = 0;
  const margin = 30;
  for (const n of nodes) {
    if (n.pinned) {
      n.vx = 0;
      n.vy = 0;
      continue;
    }
    // Merkez çekimi eksen başına normalize edilir: geniş tuvalde graf yatayda
    // ezilmeden, dikeyde de tüm alanı kullanacak şekilde yayılır.
    const aspect = width / Math.max(height, 1);
    n.vx += (cx - n.x) * 0.0025 * alpha;
    n.vy += (cy - n.y) * 0.0025 * alpha * Math.min(aspect, 1.6);
    n.vx *= 0.82;
    n.vy *= 0.82;
    // Tek karede aşırı sıçramayı engelle
    const speed = Math.hypot(n.vx, n.vy);
    if (speed > 30) {
      n.vx = (n.vx / speed) * 30;
      n.vy = (n.vy / speed) * 30;
    }
    n.x = Math.max(margin, Math.min(width - margin, n.x + n.vx));
    n.y = Math.max(margin, Math.min(height - margin, n.y + n.vy));
    energy += speed;
  }

  return energy / nodes.length;
}

/**
 * Grafın sınırlayıcı kutusunu tuvale sığdıran viewport'u hesaplar.
 * Simülasyon düğümleri merkeze topladığında kenarlarda kalan boşluğu geri kazanır.
 */
export function fitViewport(
  nodes: LayoutNode[],
  width: number,
  height: number,
  padding = 60,
): Viewport {
  if (nodes.length === 0) return { k: 1, tx: 0, ty: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }

  const gw = Math.max(maxX - minX, 1);
  const gh = Math.max(maxY - minY, 1);
  // Üst sınır 1: fit yalnızca taşan grafı küçültmek için: küçük grafı büyütüp
  // düğümleri devasa göstermez (yerleşim zaten tuvale göre ölçekleniyor).
  const k = Math.max(0.3, Math.min(1, Math.min((width - padding * 2) / gw, (height - padding * 2) / gh)));

  return {
    k,
    tx: width / 2 - ((minX + maxX) / 2) * k,
    ty: height / 2 - ((minY + maxY) / 2) * k,
  };
}

/** Bir düğümün doğrudan komşularının id kümesi */
export function neighborsOf(id: string, links: LayoutLink[]): Set<string> {
  const set = new Set<string>([id]);
  for (const l of links) {
    if (l.source === id) set.add(l.target);
    else if (l.target === id) set.add(l.source);
  }
  return set;
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeAttr(s: string): string {
  return escapeXml(s).replace(/'/g, '&#39;');
}
