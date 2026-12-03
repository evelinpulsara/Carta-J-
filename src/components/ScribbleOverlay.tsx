"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

/* ══════════════════════════════════════════════════════════════
   ScribbleOverlay — rayones de lapicero azul encima de la página.
   Determinista: todo sale de un PRNG con semilla (mulberry32).
   Se mide el contenedor en el cliente (ResizeObserver), así que el
   servidor y el primer render del cliente son idénticos (sin SVG)
   y no hay errores de hidratación.
   ══════════════════════════════════════════════════════════════ */

/* ─── PRNG ─────────────────────────────────────────────────── */

function hashString(str: string): number {
  // FNV-1a 32 bits
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const range = (r: Rng, a: number, b: number) => a + r() * (b - a);
const pick = <T,>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)];

/* ─── Paletas de tinta ─────────────────────────────────────── */

// Tinta de esfero azul sobre papel claro.
const INK_LIGHT = ["#1e3a8a", "#1d4ed8", "#23407a"] as const;
// Sobre fondos azul noche la tinta oscura desaparece: misma tinta
// de esfero, pero con el brillo con que se ve sobre papel oscuro.
const INK_DARK = ["#3b6ef5", "#4f82ff", "#2f5fe0"] as const;

export const ANGRY_PHRASES = [
  "Odio sentirme así",
  "¿Por qué escribí esto?",
  "Odio seguir amándote",
  "Necesito parar",
  "Te amo",
  "Te odio",
  "¿Qué hice?",
  "No debí",
  "Ya basta",
  "¿Para qué?",
  "Qué tonta fui",
  "No vuelvas",
  "Bórralo",
  "Mentira",
  "Ojalá no doliera",
  "Otra vez tú",
] as const;

/* ─── Geometría ────────────────────────────────────────────── */

type Pt = [number, number];

const f = (n: number) => Math.round(n * 10) / 10;

/** Catmull-Rom → Bézier cúbicas: una sola línea continua y suave. */
function toPath(pts: Pt[], tension = 1): string {
  if (pts.length < 2) return "";
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  const k = 6 / tension;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / k;
    const c1y = p1[1] + (p2[1] - p0[1]) / k;
    const c2x = p2[0] - (p3[0] - p1[0]) / k;
    const c2y = p2[1] - (p3[1] - p1[1]) / k;
    d += ` C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** Bucles enredados que avanzan en x (y a veces regresan). */
function loopScribble(r: Rng, x0: number, x1: number, yc: number, h: number): Pt[] {
  const pts: Pt[] = [];
  const passes = r() < 0.35 ? 3 : 2;
  let theta = range(r, 0, Math.PI * 2);
  for (let p = 0; p < passes; p++) {
    const dir = p % 2 === 0 ? 1 : -1;
    let cx = dir === 1 ? x0 : x1;
    const yOff = p === 0 ? 0 : range(r, -h * 0.2, h * 0.2);
    while (dir === 1 ? cx < x1 : cx > x0) {
      const rad = (h / 2) * range(r, 0.6, 1.3);
      const squash = range(r, 0.45, 1);
      pts.push([
        cx + Math.cos(theta) * rad * 0.85 + range(r, -2, 2),
        yc + yOff + Math.sin(theta) * rad * squash + range(r, -2, 2),
      ]);
      theta += range(r, 0.85, 1.35) * dir;
      cx += range(r, 5, 13) * dir;
    }
  }
  return pts;
}

/** Tachón rápido de ida y vuelta sobre una línea de texto. */
function strikeZigzag(r: Rng, x0: number, x1: number, yc: number, h: number): Pt[] {
  const pts: Pt[] = [];
  const passes = Math.floor(range(r, 4, 9));
  let y = yc - h * 0.3;
  const dy = (h * 0.6) / passes;
  for (let i = 0; i <= passes; i++) {
    const left = i % 2 === 0;
    pts.push([
      (left ? x0 : x1) + range(r, -14, 14),
      y + range(r, -3, 3),
    ]);
    y += dy * range(r, 0.6, 1.4);
  }
  return pts;
}

/** Espiral apretada, como cuando el lapicero se queda dando vueltas. */
function spiral(r: Rng, cx: number, cy: number, R: number): Pt[] {
  const pts: Pt[] = [];
  const turns = range(r, 4, 8);
  const steps = Math.floor(turns * 12);
  const squash = range(r, 0.55, 1);
  const rot = range(r, 0, Math.PI);
  const inward = r() < 0.5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rad = R * (inward ? 1 - t * 0.9 : 0.1 + t * 0.9) * range(r, 0.9, 1.08);
    const a = t * turns * Math.PI * 2;
    const ex = Math.cos(a) * rad;
    const ey = Math.sin(a) * rad * squash;
    pts.push([
      cx + ex * Math.cos(rot) - ey * Math.sin(rot) + (r() - 0.5) * 2,
      cy + ex * Math.sin(rot) + ey * Math.cos(rot) + (r() - 0.5) * 2,
    ]);
  }
  return pts;
}

/** Garabato en ondita pequeña. */
function wave(r: Rng, x0: number, x1: number, yc: number): Pt[] {
  const pts: Pt[] = [];
  const amp = range(r, 3, 7);
  const step = range(r, 4, 7);
  let i = 0;
  for (let x = x0; x <= x1; x += step) {
    pts.push([x, yc + (i % 2 === 0 ? -amp : amp) + range(r, -1.5, 1.5)]);
    i++;
  }
  return pts;
}

/** Bucles grandes que cruzan varias líneas. */
function bigLoops(r: Rng, cx: number, cy: number, rx: number, ry: number): Pt[] {
  const pts: Pt[] = [];
  const turns = range(r, 2, 4);
  const steps = Math.floor(turns * 10);
  let a = range(r, 0, Math.PI * 2);
  let dcx = 0;
  let dcy = 0;
  for (let i = 0; i <= steps; i++) {
    a += (Math.PI * 2) / 10;
    dcx += range(r, -9, 9);
    dcy += range(r, -6, 6);
    const k = range(r, 0.75, 1.15);
    pts.push([cx + dcx + Math.cos(a) * rx * k, cy + dcy + Math.sin(a) * ry * k]);
  }
  return pts;
}

/* ─── Escena ───────────────────────────────────────────────── */

type Stroke = {
  d: string;
  color: string;
  width: number;
  opacity: number;
  dur: number;
  delay: number;
};

type Phrase = {
  text: string;
  x: number;
  y: number;
  rot: number;
  skew: number;
  size: number;
  spacing: number;
  color: string;
  opacity: number;
  mark: "none" | "underline" | "strike";
  markD: string;
  delay: number;
  /** medio tapada por los rayones de su franja */
  buried: boolean;
};

type Band = { y: number; h: number; before: Stroke[]; after: Stroke[]; phrases: Phrase[] };

function makeStroke(r: Rng, d: string, ink: readonly string[], order: number): Stroke {
  const hard = r() < 0.18; // apretando fuerte
  const faint = !hard && r() < 0.22; // apenas rozando
  return {
    d,
    color: pick(r, ink),
    width: hard ? range(r, 2.1, 2.4) : faint ? range(r, 1.2, 1.5) : range(r, 1.4, 2.1),
    opacity: hard ? range(r, 0.86, 0.95) : faint ? range(r, 0.7, 0.78) : range(r, 0.75, 0.92),
    dur: range(r, 0.6, 1.2),
    delay: order * range(r, 0.12, 0.28),
  };
}

function buildScene(seed: string, page: number, W: number, H: number, ink: readonly string[]) {
  const bands: Band[] = [];
  const layout = mulberry32(hashString(`${seed}::layout`));
  const m = Math.max(10, W * 0.04);

  // 1) Franjas horizontales: ~70 % se tachan, el resto queda como hueco.
  let y = range(layout, 8, 40);
  let idx = 0;
  let prevCovered = true;
  while (y < H) {
    const h = range(layout, 55, 105);
    const r = mulberry32(hashString(`${seed}::band${idx}`));
    // evita dos huecos seguidos para que la tapadura no baje del 65 %
    const covered: boolean = !prevCovered || r() < 0.78;
    prevCovered = covered;
    const band: Band = { y, h, before: [], after: [], phrases: [] };

    if (covered) {
      const yc = y + h / 2;
      // span parcial → huecos irregulares a los lados
      const full = r() < 0.45;
      const x0 = full ? m : range(r, m, W * 0.32);
      const x1 = full ? W - m : range(r, W * 0.68, W - m);
      const n = r() < 0.3 ? 2 : r() < 0.75 ? 3 : 4;
      let order = 0;
      for (let k = 0; k < n; k++) {
        const kind = r();
        let pts: Pt[];
        let tension = 1;
        if (kind < 0.42) pts = loopScribble(r, x0, x1, yc + range(r, -h * 0.15, h * 0.15), h);
        else if (kind < 0.7) {
          pts = strikeZigzag(r, x0, x1, yc, h);
          tension = 0.55; // giros más secos
        } else if (kind < 0.86) {
          const R = range(r, 16, Math.min(46, h * 0.6));
          pts = spiral(r, range(r, x0 + R, Math.max(x0 + R, x1 - R)), yc + range(r, -h * 0.2, h * 0.2), R);
        } else {
          const len = range(r, 60, 170);
          const wx = range(r, m, Math.max(m, W - m - len));
          pts = wave(r, wx, wx + len, yc + range(r, -h * 0.35, h * 0.35));
        }
        const s = makeStroke(r, toPath(pts, tension), ink, order++);
        (r() < 0.6 ? band.before : band.after).push(s);
      }
    }

    // bucles grandes ocasionales que se enredan entre franjas
    if (r() < 0.4) {
      const rx = range(r, W * 0.18, W * 0.42);
      const ry = range(r, 40, 120);
      const pts = bigLoops(r, range(r, rx * 0.6, W - rx * 0.6), y + h / 2, rx, ry);
      band.after.push(makeStroke(r, toPath(pts), ink, band.before.length + band.after.length));
    }

    bands.push(band);
    y += h;
    idx++;
  }

  // 2) Frases de rabia: 2–4 por página, repartidas para usar toda la lista.
  const pr = mulberry32(hashString(`${seed}::phrases`));
  const count = 2 + Math.floor(pr() * 3);
  const start = (page * 3) % ANGRY_PHRASES.length;
  for (let i = 0; i < count; i++) {
    const text = ANGRY_PHRASES[(start + i) % ANGRY_PHRASES.length];
    let size = range(pr, 18, 34);
    const spacing = pr() < 0.3 ? range(pr, -1.6, -0.6) : range(pr, -0.2, 1);
    let tw = text.length * (size * 0.44 + spacing);
    if (tw > W - 2 * m) {
      size *= (W - 2 * m) / tw;
      tw = W - 2 * m;
    }
    // reparte verticalmente: cada frase en su tercio/cuarto de la página
    const slot = H / count;
    const py = Math.min(H - 20, Math.max(size + 30, slot * i + range(pr, slot * 0.15, slot * 0.85)));
    const px = range(pr, m, Math.max(m, W - m - tw));
    const markRoll = pr();
    const mark: Phrase["mark"] = markRoll < 0.22 ? "underline" : markRoll < 0.38 ? "strike" : "none";
    const my = mark === "underline" ? size * 0.22 : -size * 0.28;
    const markD = toPath([
      [-4, my + range(pr, -2, 2)],
      [tw * 0.35, my + range(pr, -3, 3)],
      [tw * 0.7, my + range(pr, -3, 3)],
      [tw + range(pr, 2, 12), my + range(pr, -5, 5)],
    ]);
    const phrase: Phrase = {
      text,
      x: px,
      y: py,
      rot: range(pr, -18, 18),
      skew: pr() < 0.35 ? range(pr, -14, 14) : 0,
      size,
      spacing,
      color: pick(pr, ink),
      opacity: range(pr, 0.82, 0.95),
      mark,
      markD,
      delay: range(pr, 0.2, 0.7),
      buried: pr() < 0.3,
    };
    const band = bands.find((b) => py >= b.y && py < b.y + b.h) ?? bands[bands.length - 1];
    band?.phrases.push(phrase);
  }

  return bands;
}

/* ─── Componente ───────────────────────────────────────────── */

export default function ScribbleOverlay({
  seed,
  page,
  tone = "dark",
  className = "",
}: {
  /** Semilla de la página (p. ej. el id del capítulo). */
  seed: string | number;
  /** Índice de página: reparte las frases para que salgan todas. */
  page?: number;
  /** "dark" para fondos azul noche, "light" para papel claro. */
  tone?: "dark" | "light";
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [drawn, setDrawn] = useState<Set<number>>(() => new Set());
  const [reduced, setReduced] = useState(false);
  const rawId = useId();
  const filterId = `scribble-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const seedStr = String(seed);
  const pageIdx = page ?? hashString(seedStr) % ANGRY_PHRASES.length;
  const ink = tone === "light" ? INK_LIGHT : INK_DARK;

  // Medir el contenedor (se adapta al alto de la página).
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight / 20) * 20; // evita regenerar por píxeles
      setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const bands = useMemo(
    () => (size && size.w > 0 && size.h > 0 ? buildScene(seedStr, pageIdx, size.w, size.h, ink) : []),
    [size, seedStr, pageIdx, ink]
  );

  // "Se dibujan solos" la primera vez que cada franja entra en pantalla.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || reduced || bands.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit: number[] = [];
        for (const e of entries) {
          if (e.isIntersecting) {
            hit.push(Number((e.target as HTMLElement).dataset.band));
            io.unobserve(e.target);
          }
        }
        if (hit.length)
          setDrawn((prev) => {
            const next = new Set(prev);
            hit.forEach((i) => next.add(i));
            return next;
          });
      },
      { rootMargin: "0px 0px -12% 0px" }
    );
    el.querySelectorAll<HTMLElement>("[data-band]").forEach((s) => {
      if (!drawn.has(Number(s.dataset.band))) io.observe(s);
    });
    return () => io.disconnect();
    // `drawn` se lee solo para no re-observar franjas ya dibujadas
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bands, reduced]);

  const renderStroke = (s: Stroke, key: string, on: boolean) => (
    <path
      key={key}
      d={s.d}
      className="scribble-stroke"
      fill="none"
      stroke={s.color}
      strokeWidth={s.width}
      strokeOpacity={s.opacity}
      strokeLinecap="round"
      strokeLinejoin="round"
      pathLength={1}
      strokeDasharray="1 2"
      strokeDashoffset={on ? 0 : 1}
      style={{
        transition: `stroke-dashoffset ${s.dur.toFixed(2)}s cubic-bezier(.55,.05,.35,1) ${s.delay.toFixed(2)}s`,
      }}
    />
  );

  const renderPhrase = (p: Phrase, key: string, on: boolean) => (
    <g
                      key={key}
                      transform={`translate(${f(p.x)} ${f(p.y)}) rotate(${f(p.rot)}) skewX(${f(p.skew)})`}
                      className="scribble-phrase"
                      style={{
                        opacity: on ? p.opacity : 0,
                        transition: `opacity .35s ease-out ${p.delay.toFixed(2)}s`,
                      }}
                    >
                      <text
                        x={0}
                        y={0}
                        fill={p.color}
                        fontSize={f(p.size)}
                        fontWeight={700}
                        letterSpacing={f(p.spacing)}
                        style={{ fontFamily: "var(--font-hand), cursive" }}
                      >
                        {p.text}
                      </text>
                      {p.mark !== "none" && (
                        <path
                          d={p.markD}
                          fill="none"
                          stroke={p.color}
                          strokeWidth={p.mark === "strike" ? 2.2 : 1.8}
                          strokeLinecap="round"
                        />
                      )}
                    </g>
  );

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-30 overflow-hidden select-none ${className}`}
    >
      {size &&
        bands.map((b, i) => (
          <div
            key={`s${i}`}
            data-band={i}
            style={{ position: "absolute", left: 0, width: 1, top: b.y, height: b.h }}
          />
        ))}
      {size && bands.length > 0 && (
        <svg
          width={size.w}
          height={size.h}
          viewBox={`0 0 ${size.w} ${size.h}`}
          className="pointer-events-none absolute left-0 top-0"
          style={{ overflow: "visible" }}
        >
          <defs>
            <filter id={filterId} x="-5%" y="-5%" width="110%" height="110%">
              <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={1} seed={hashString(seedStr) % 997} />
              <feDisplacementMap in="SourceGraphic" scale={2.2} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
          <g filter={`url(#${filterId})`}>
            {bands.map((b, i) => {
              const on = reduced || drawn.has(i);
              return (
                <g key={i}>
                  {b.before.map((s, j) => renderStroke(s, `b${j}`, on))}
                  {b.phrases.filter((p) => p.buried).map((p, j) => renderPhrase(p, `pb${j}`, on))}
                  {b.after.map((s, j) => renderStroke(s, `a${j}`, on))}
                  {b.phrases.filter((p) => !p.buried).map((p, j) => renderPhrase(p, `pt${j}`, on))}
                </g>
              );
            })}
          </g>
        </svg>
      )}
    </div>
  );
}
