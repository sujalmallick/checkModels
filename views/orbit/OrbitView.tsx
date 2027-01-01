"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { contrastRatio, getCompanyPalette } from "@/lib/brand";
import type { ModelItem } from "@/lib/data/types";
import { computeGridSlotLayout, computeOrbitLayout } from "@/lib/orbit-layout";
import { formatPrice, formatTokens } from "@/lib/pricing";
import { CompanyLogo } from "@/components/CompanyLogo";

interface OrbitViewProps {
  models: ModelItem[];
  onSelectModel: (slug: string) => void;
  onSwitchToList: () => void;
  onShuffle?: () => void;
  mobilePrototype?: "a" | "b";
  showHero?: boolean;
  shuffleSignal?: number;
  onLayoutModeChange?: (mode: "orbit" | "grid") => void;
}

interface SpringState {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  s: number;
  o: number;
}

interface CardPhysics {
  p: SpringState;
  v: SpringState;
  seed: number;
  tilt: number;
}

const THROW_TOASTS = ["Nice throw.", "It always comes back.", "Gravity: optional."];

function sampleSuperellipse(rx: number, ry: number, cx: number, cy: number) {
  const count = 720;
  const pts: { x: number; y: number; len: number }[] = [];
  let total = 0;
  let prevX = cx + rx;
  let prevY = cy;

  for (let i = 0; i <= count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const x = cx + rx * Math.sign(cos) * Math.pow(Math.abs(cos), 0.5);
    const y = cy + ry * Math.sign(sin) * Math.pow(Math.abs(sin), 0.5);
    if (i > 0) {
      total += Math.hypot(x - prevX, y - prevY);
    }
    pts.push({ x, y, len: total });
    prevX = x;
    prevY = y;
  }

  return { pts, total };
}

function pointAtArc(
  pts: { x: number; y: number; len: number }[],
  total: number,
  u: number,
): { x: number; y: number } {
  const wrapped = ((u % 1) + 1) % 1;
  const target = wrapped * total;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((pts[mid]?.len ?? 0) < target) lo = mid + 1;
    else hi = mid;
  }
  const p = pts[lo] ?? pts[0]!;
  return { x: p.x, y: p.y };
}

function subscribeReducedMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getAccessibleCardColors(model: ModelItem): {
  bg: string;
  ink: string;
  spine: string;
} {
  if (contrastRatio(model.cardBg, model.cardInk) >= 4.5) {
    return { bg: model.cardBg, ink: model.cardInk, spine: model.cardSpine };
  }
  const palette = getCompanyPalette(model.companySlug);
  return { bg: palette.cardBg, ink: palette.cardInk, spine: palette.cardSpine };
}

function getReducedMotionServerSnapshot() {
  return false;
}

export function OrbitView({
  models,
  onSelectModel,
  onSwitchToList,
  onShuffle,
  mobilePrototype,
  showHero = true,
  shuffleSignal = 0,
  onLayoutModeChange,
}: OrbitViewProps) {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const stageSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const [isCompactLandscape, setIsCompactLandscape] = useState(false);
  const [isPortraitNarrow, setIsPortraitNarrow] = useState(false);
  const [layoutMode, setLayoutMode] = useState<"orbit" | "grid">("orbit");
  const [miniIndex, setMiniIndex] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );

  const layoutModeRef = useRef<"orbit" | "grid">("orbit");
  const modelsRef = useRef<ModelItem[]>(models);
  const hoveredRef = useRef<string | null>(null);
  const shuffleUntilRef = useRef(0);
  const lastActiveMotionRef = useRef(false);
  const mobileProtoRef = useRef<"a" | "b" | undefined>(mobilePrototype);
  const coverflowPosRef = useRef(0);
  const coverflowTargetRef = useRef(0);
  const coverflowSwipeRef = useRef<{
    startX: number;
    lastX: number;
    vx: number;
    moved: boolean;
    cardWidth: number;
  } | null>(null);

  useEffect(() => {
    mobileProtoRef.current = mobilePrototype;
  }, [mobilePrototype]);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    layoutModeRef.current = layoutMode;
  }, [layoutMode]);

  useEffect(() => {
    hoveredRef.current = hoveredSlug;
  }, [hoveredSlug]);

  // Mini card cycles every 2.6s only when OrbitView renders its own hero
  useEffect(() => {
    if (!showHero || models.length === 0 || reducedMotion) return;
    const id = setInterval(() => {
      setMiniIndex((prev) => (prev + 1) % models.length);
    }, 2600);
    return () => clearInterval(id);
  }, [showHero, models.length, reducedMotion]);

  const physicsRef = useRef<Map<string, CardPhysics>>(new Map());
  const suppressClickRef = useRef(false);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const throwCountRef = useRef(0);

  const clearClickTimer = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  };

  const scheduleSelectModel = (slug: string) => {
    clearClickTimer();
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onSelectModel(slug);
    }, 180);
  };

  useEffect(() => () => clearClickTimer(), []);
  const phaseRef = useRef(0);
  const phaseVRef = useRef(0);
  const pointerRef = useRef({ mx: 0.5, my: 0.5, px: -9999, py: -9999 });
  const dragRef = useRef<{
    slug: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    vx: number;
    vy: number;
    moved: boolean;
  } | null>(null);

  const lastDimsRef = useRef<Map<string, { w: number; h: number; z: number; o: number }>>(
    new Map(),
  );
  const modelColorsRef = useRef<{ bg: string; ink: string; spine: string }[]>([]);

  useEffect(() => {
    modelsRef.current = models;
    lastDimsRef.current.clear();
    const map = physicsRef.current;
    const activeSlugs = new Set(models.map((m) => m.slug));
    for (const key of map.keys()) {
      if (!activeSlugs.has(key)) map.delete(key);
    }
    models.forEach((m, i) => {
      if (!map.has(m.slug)) {
        const seed = Math.sin(i * 91.7) * 0.5 + 0.5;
        map.set(m.slug, {
          p: {
            x: 500,
            y: 360,
            z: 0,
            rx: 0,
            ry: 0,
            rz: m.baseTiltDeg,
            s: reducedMotion ? 1 : 0.2,
            o: reducedMotion ? 1 : 0,
          },
          v: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 0, o: 0 },
          seed,
          tilt: m.baseTiltDeg,
        });
      }
    });
  }, [models, reducedMotion]);

  const shuffleRingRef = useRef<() => void>(() => {});
  const shuffleRing = () => {
    onShuffle?.();
    shuffleUntilRef.current = performance.now() + 1200;
    if (!reducedMotion) {
      physicsRef.current.forEach((st) => {
        st.tilt = (Math.random() - 0.5) * 34;
        st.v.rz += (Math.random() - 0.5) * 180;
        st.v.z += 120;
      });
      phaseVRef.current += 0.22;
    }
    showToast("Models shuffled");
  };

  useEffect(() => {
    shuffleRingRef.current = shuffleRing;
  });

  useEffect(() => {
    if (shuffleSignal > 0) {
      shuffleRingRef.current();
    }
  }, [shuffleSignal]);

  const switchLayout = (next: "orbit" | "grid") => {
    setLayoutMode(next);
    onLayoutModeChange?.(next);
    physicsRef.current.forEach((st) => {
      st.v.rz += (Math.random() - 0.5) * 120;
      st.v.z += 90;
    });
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const updateSize = (w: number, h: number) => {
      stageSizeRef.current = { width: w, height: h };
      setIsCompactLandscape(w >= h && h < 500);
      setIsPortraitNarrow(w < 480 && h > w);
    };

    updateSize(stage.clientWidth, stage.clientHeight);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const startTime = last;
    let isHidden = typeof document !== "undefined" && document.visibilityState === "hidden";

    const lastDims = lastDimsRef.current;
    let cachedEllipse: {
      key: string;
      pts: { x: number; y: number; len: number }[];
      total: number;
    } | null = null;

    const step = (now: number) => {
      if (isHidden) {
        raf = 0;
        return;
      }
      const rawDt = (now - last) / 1000;
      const isNarrow = (stageSizeRef.current.width || 0) < 640;
      if (isNarrow && rawDt < 0.032) {
        raf = requestAnimationFrame(step);
        return;
      }
      last = now;
      const dt = Math.min(rawDt, 0.033);
      const elapsed = (now - startTime) / 1000;

      const stage = stageRef.current;
      if (!stage) {
        raf = requestAnimationFrame(step);
        return;
      }

      const measured = stageSizeRef.current;
      const W = measured.width > 0 ? measured.width : stage.clientWidth;
      const H = measured.height > 0 ? measured.height : stage.clientHeight;
      if (W <= 0 || H <= 0) {
        raf = requestAnimationFrame(step);
        return;
      }

      const proto =
        W < 480 && H > W && layoutModeRef.current === "orbit" ? mobileProtoRef.current : undefined;

      const metrics = computeOrbitLayout(W, H);
      let { cardWidth: BW, cardHeight: BH, ringCx, ringCy, ringRx, ringRy } = metrics;
      const { isMobile: mobile, gridCols: cols } = metrics;

      let gridLayout: ReturnType<typeof computeGridSlotLayout> | null = null;
      if (layoutModeRef.current === "grid") {
        const stageHeroEl = stage.parentElement?.querySelector(
          "[data-stage-hero]",
        ) as HTMLElement | null;
        const localHeroEl = heroRef.current ?? stageHeroEl;
        const heroScale = W < 640 ? 0.58 : 0.64;
        const heroTop = W < 640 ? 8 : 12;
        const heroBottom = localHeroEl
          ? heroTop + localHeroEl.offsetHeight * heroScale
          : mobile
            ? 124
            : 156;
        gridLayout = computeGridSlotLayout({
          width: W,
          height: H,
          cardWidth: BW,
          cardHeight: BH,
          cols,
          count: Math.max(modelsRef.current.length, 1),
          heroBottom,
        });
      }

      if (proto === "a") {
        const heroH = heroRef.current?.offsetHeight ?? 172;
        const topSafe = heroH + 16;
        const bottomSafe = 66;
        const availH = Math.max(140, H - topSafe - bottomSafe);
        BW = Math.round(Math.min(126, Math.max(96, W * 0.31)));
        BH = Math.round(BW * 1.16);
        ringCx = W / 2;
        ringCy = topSafe + availH / 2;
        ringRx = Math.max(40, (W - 14 - BW) / 2);
        ringRy = Math.max(32, (availH - BH) / 2);
      } else if (proto === "b") {
        const heroH = heroRef.current?.offsetHeight ?? 172;
        const topSafe = heroH + 16;
        const bottomSafe = 66;
        const availH = Math.max(160, H - topSafe - bottomSafe);
        BW = Math.round(Math.min(230, Math.max(178, W * 0.58)));
        BH = Math.round(Math.min(248, Math.max(168, availH * 0.82)));
        ringCx = W / 2;
        ringCy = topSafe + availH / 2;
      }

      if (!reducedMotion && proto !== "b") {
        phaseRef.current += (0.035 + phaseVRef.current) * dt;
        phaseVRef.current *= 0.93;
      }

      if (proto === "b" && !coverflowSwipeRef.current) {
        coverflowPosRef.current +=
          (coverflowTargetRef.current - coverflowPosRef.current) * Math.min(1, dt * 12);
      }

      const ellipseKey = `${Math.round(ringRx)}:${Math.round(ringRy)}:${Math.round(ringCx)}:${Math.round(ringCy)}`;
      if (!cachedEllipse || cachedEllipse.key !== ellipseKey) {
        cachedEllipse = { key: ellipseKey, ...sampleSuperellipse(ringRx, ringRy, ringCx, ringCy) };
      }
      const { pts, total } = cachedEllipse;

      const activeModels = modelsRef.current;
      const n = Math.max(activeModels.length, 1);
      const { mx, my, px, py } = pointerRef.current;

      const depths: { idx: number; z: number }[] = [];
      const activeMotion = dragRef.current !== null || now < shuffleUntilRef.current;
      const motionChanged = activeMotion !== lastActiveMotionRef.current;
      if (motionChanged) {
        lastActiveMotionRef.current = activeMotion;
      }

      activeModels.forEach((model, i) => {
        const st = physicsRef.current.get(model.slug);
        if (!st) return;

        const isDragging = dragRef.current?.slug === model.slug;
        const isHovered = hoveredRef.current === model.slug;

        let tx = W / 2;
        let ty = H / 2;
        let tz = 0;
        const trx = proto === "b" ? 0 : (my - 0.5) * -14;
        let try_ = proto === "b" ? 0 : (mx - 0.5) * 18;
        let trz = proto === "b" ? 0 : st.tilt;
        let ts = 1;
        let to = 1;

        if (elapsed < 0.15 + i * 0.05) {
          tx = W / 2;
          ty = H * 0.48;
          ts = 0.15;
          to = 0;
        } else if (proto === "b") {
          let d = (((i - coverflowPosRef.current) % n) + n) % n;
          if (d > n / 2) d -= n;
          const absD = Math.abs(d);
          tx = ringCx + d * (BW * 0.62);
          ty = ringCy;
          tz = 95 - absD * 55;
          try_ = Math.max(-34, Math.min(34, -d * 18));
          trz = 0;
          ts = Math.max(0.7, 1 - absD * 0.14);
          to = absD > 2.6 ? 0.12 : Math.max(0.45, 1 - absD * 0.22);
        } else if (layoutModeRef.current === "grid" && gridLayout) {
          const slot = gridLayout.slots[i];
          if (slot) {
            tx = slot.x + (mx - 0.5) * (mobile ? -6 : -10);
            ty = slot.y + (my - 0.5) * (mobile ? -4 : -6);
            ts = slot.scale;
          }
          trz = 0;
        } else {
          const u = phaseRef.current / (Math.PI * 2) + i / n;
          const pos = pointAtArc(pts, total, u);
          tx = pos.x;
          ty = pos.y;

          const depth = 0.6 + st.seed * 0.8;
          tx += (mx - 0.5) * -32 * depth;
          ty += (my - 0.5) * -22 * depth;
          if (!reducedMotion) {
            ty += Math.sin(elapsed * 0.7 + i * 1.7) * 5;
            trz += Math.sin(elapsed * 0.5 + i) * 2.5;
          }

          const dx = tx - px;
          const dy = ty - py;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < BW * 1.25 && !isHovered) {
            const push = (1 - dist / (BW * 1.25)) * BW * 0.22;
            const maxPushX = Math.max(0, W / 2 - BW * 0.6 - Math.abs(tx - W / 2));
            const maxPushY = Math.max(0, H / 2 - BH * 0.6 - Math.abs(ty - H / 2));
            tx += Math.max(-maxPushX, Math.min(maxPushX, (dx / dist) * push));
            ty += Math.max(-maxPushY, Math.min(maxPushY, (dy / dist) * push));
          }
        }

        if (isHovered && !isDragging) {
          tz = 70;
          ts *= 1.07;
          trz *= 0.45;
        }

        if (isDragging && dragRef.current) {
          st.p.x = dragRef.current.lastX;
          st.p.y = dragRef.current.lastY;
          st.p.z = 110;
          st.p.s = 1.08;
          st.p.rz = st.tilt + dragRef.current.vx * 2.2;
          st.p.ry = dragRef.current.vx * 3;
          st.p.rx = -dragRef.current.vy * 3;
          st.p.o = 1;
        } else {
          const sub = 4;
          const sdt = dt / sub;
          for (let k = 0; k < sub; k++) {
            const stepSpring = (
              key: keyof SpringState,
              target: number,
              stiff: number,
              damp: number,
            ) => {
              const force = (target - st.p[key]) * stiff - st.v[key] * damp;
              st.v[key] += force * sdt;
              st.p[key] += st.v[key] * sdt;
            };
            stepSpring("x", tx, 120, 17);
            stepSpring("y", ty, 120, 17);
            stepSpring("z", tz, 140, 20);
            stepSpring("rx", trx, 160, 18);
            stepSpring("ry", try_, 160, 18);
            stepSpring("rz", trz, 120, 15);
            stepSpring("s", ts, 170, 21);
            stepSpring("o", to, 90, 19);
          }
          if (!activeMotion && elapsed >= 0.15 + i * 0.05 && Math.abs(1 - st.p.o) < 0.02) {
            st.p.o = 1;
            st.v.o = 0;
          }
        }

        const el = cardRefs.current[i];
        if (el) {
          let prev = lastDims.get(model.slug);
          if (!prev || prev.w !== BW || prev.h !== BH) {
            el.style.width = `${BW}px`;
            el.style.height = `${BH}px`;
            prev = { w: BW, h: BH, z: prev?.z ?? -1, o: prev?.o ?? -1 };
            lastDims.set(model.slug, prev);
          }
          const nextO = Math.max(0, Math.min(1, st.p.o));
          if (Math.abs(prev.o - nextO) > 0.002) {
            el.style.opacity = `${nextO}`;
            prev.o = nextO;
          }
          el.style.transform = `translate3d(${st.p.x - BW / 2}px, ${st.p.y - BH / 2}px, ${st.p.z}px) rotateZ(${st.p.rz}deg) rotateX(${st.p.rx}deg) rotateY(${st.p.ry}deg) scale(${st.p.s})`;
          if (motionChanged) {
            const spine = modelColorsRef.current[i]?.spine ?? getAccessibleCardColors(model).spine;
            el.style.willChange = activeMotion ? "transform" : "auto";
            el.style.boxShadow = activeMotion
              ? "0 6px 14px rgba(58,44,28,0.16)"
              : `0 18px 34px rgba(58,44,28,0.22), inset 4px 0 0 ${spine}`;
          }
        }

        depths.push({ idx: i, z: st.p.z + (isHovered ? 100 : 0) });
      });

      depths.sort((a, b) => a.z - b.z);
      depths.forEach((item, rank) => {
        const el = cardRefs.current[item.idx];
        const nextZ = 10 + rank;
        const slug = activeModels[item.idx]?.slug;
        const prev = slug ? lastDims.get(slug) : undefined;
        if (el && (!prev || prev.z !== nextZ)) {
          el.style.zIndex = String(nextZ);
          if (prev) prev.z = nextZ;
        }
      });

      raf = requestAnimationFrame(step);
    };

    const onVisibilityChange = () => {
      isHidden = document.visibilityState === "hidden";
      if (!isHidden && raf === 0) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const startLoop = () => {
      if (!isHidden && raf === 0) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    };
    if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(startLoop, { timeout: 600 });
    } else {
      timerId = setTimeout(startLoop, 150);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (idleId !== null && "cancelIdleCallback" in window) window.cancelIdleCallback(idleId);
      if (timerId !== null) clearTimeout(timerId);
      if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  const suppressNextClick = () => {
    suppressClickRef.current = true;
    if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
    suppressClickTimerRef.current = setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  };

  const modelColors = useMemo(() => models.map((m) => getAccessibleCardColors(m)), [models]);
  useEffect(() => {
    modelColorsRef.current = modelColors;
  }, [modelColors]);
  const miniModel = models[miniIndex % Math.max(models.length, 1)];
  const miniColors = modelColors[miniIndex % Math.max(modelColors.length, 1)] ?? null;

  const isStackedProto =
    isPortraitNarrow &&
    layoutMode === "orbit" &&
    (mobilePrototype === "a" || mobilePrototype === "b");
  const isCoverflowProto = isPortraitNarrow && layoutMode === "orbit" && mobilePrototype === "b";

  const handlePointerRelease = (cancelled: boolean) => {
    if (coverflowSwipeRef.current) {
      const sw = coverflowSwipeRef.current;
      coverflowSwipeRef.current = null;
      if (cancelled) {
        coverflowTargetRef.current = Math.round(coverflowPosRef.current);
        return;
      }
      if (sw.moved) {
        suppressNextClick();
        const flick = Math.abs(sw.vx) > 6 ? (sw.vx < 0 ? 1 : -1) : 0;
        coverflowTargetRef.current = Math.round(coverflowPosRef.current) + flick;
        return;
      }
    }
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    if (cancelled) return;
    suppressNextClick();
    if (!d.moved) {
      if (isCoverflowProto) {
        const n = Math.max(modelsRef.current.length, 1);
        const idx = modelsRef.current.findIndex((m) => m.slug === d.slug);
        if (idx >= 0) {
          let dist = (((idx - coverflowPosRef.current) % n) + n) % n;
          if (dist > n / 2) dist -= n;
          if (Math.abs(dist) > 0.35) {
            coverflowTargetRef.current = Math.round(coverflowPosRef.current + dist);
            return;
          }
        }
      }
      scheduleSelectModel(d.slug);
      return;
    }
    const st = physicsRef.current.get(d.slug);
    if (st) {
      st.v.x = d.vx * 60;
      st.v.y = d.vy * 60;
    }
    const toastIdx = throwCountRef.current % THROW_TOASTS.length;
    throwCountRef.current += 1;
    showToast(THROW_TOASTS[toastIdx] ?? "Nice throw.");
  };

  return (
    <div
      ref={stageRef}
      onPointerDown={(e) => {
        if (!isCoverflowProto) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore unsupported pointer capture
        }
        const W = stageSizeRef.current.width || e.currentTarget.clientWidth;
        const BW = Math.round(Math.min(230, Math.max(178, W * 0.58)));
        coverflowSwipeRef.current = {
          startX: e.clientX,
          lastX: e.clientX,
          vx: 0,
          moved: false,
          cardWidth: BW,
        };
      }}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = {
          mx: (e.clientX - rect.left) / Math.max(rect.width, 1),
          my: (e.clientY - rect.top) / Math.max(rect.height, 1),
          px: e.clientX - rect.left,
          py: e.clientY - rect.top,
        };
        if (coverflowSwipeRef.current) {
          const dx = e.clientX - coverflowSwipeRef.current.lastX;
          coverflowSwipeRef.current.vx = dx;
          coverflowSwipeRef.current.lastX = e.clientX;
          if (Math.abs(e.clientX - coverflowSwipeRef.current.startX) > 6) {
            coverflowSwipeRef.current.moved = true;
          }
          const deltaCards = -dx / (coverflowSwipeRef.current.cardWidth * 0.62);
          coverflowPosRef.current += deltaCards;
          coverflowTargetRef.current = coverflowPosRef.current;
          return;
        }
        if (dragRef.current) {
          const nx = e.clientX - rect.left;
          const ny = e.clientY - rect.top;
          dragRef.current.vx = nx - dragRef.current.lastX;
          dragRef.current.vy = ny - dragRef.current.lastY;
          dragRef.current.lastX = nx;
          dragRef.current.lastY = ny;
          if (Math.hypot(nx - dragRef.current.startX, ny - dragRef.current.startY) > 6) {
            dragRef.current.moved = true;
          }
        }
      }}
      onPointerUp={() => handlePointerRelease(false)}
      onPointerCancel={() => handlePointerRelease(true)}
      onWheel={(e) => {
        if (layoutMode === "orbit") {
          phaseVRef.current += e.deltaY * 0.00009;
        }
      }}
      className={
        showHero
          ? "relative h-[calc(100dvh-var(--header-h,56px))] min-h-[240px] w-full overflow-hidden pb-[env(safe-area-inset-bottom)] select-none sm:h-[calc(100dvh-76px)]"
          : "absolute inset-0 overflow-hidden select-none"
      }
      style={{ perspective: "1900px", touchAction: "pan-y" }}
    >
      {/* Center headline layered above cards (z-30) */}
      {showHero && (
        <div
          ref={heroRef}
          className={`pointer-events-none absolute inset-x-0 z-30 mx-auto max-w-[288px] px-4 text-center transition-all duration-500 sm:max-w-2xl sm:px-6 ${
            layoutMode === "grid"
              ? "top-2 origin-top translate-y-0 scale-[0.58] py-2 sm:top-5 sm:scale-[0.62]"
              : isStackedProto
                ? "top-2.5 translate-y-0 py-1"
                : isCompactLandscape
                  ? "top-[44%] -translate-y-1/2 py-2"
                  : "top-[48%] -translate-y-1/2 sm:top-1/2"
          }`}
        >
          <h1
            className={`font-display font-medium leading-[1.02] tracking-[-0.045em] ${
              isCompactLandscape ? "text-[22px]" : "text-[26px] sm:text-[clamp(30px,4vw,56px)]"
            }`}
          >
            One Map for
            <br />
            Every{" "}
            {miniModel && miniColors && (
              <button
                type="button"
                onClick={shuffleRing}
                title="Click to shuffle model orbit"
                aria-label={`Shuffle model orbit (${miniModel.companyName})`}
                className="pointer-events-auto relative mx-1 inline-flex items-center justify-center align-middle text-[var(--ink)] transition-transform hover:scale-110 sm:h-[0.78em] sm:w-[0.64em] sm:-rotate-9 sm:rounded-[5px] sm:border sm:border-[var(--line)] sm:bg-[var(--mini-bg)] sm:text-[var(--mini-ink)] sm:shadow-sm"
                style={
                  {
                    "--mini-bg": miniColors.bg,
                    "--mini-ink": miniColors.ink,
                  } as React.CSSProperties
                }
              >
                <CompanyLogo slug={miniModel.companySlug} size={18} />
              </button>
            )}{" "}
            AI Model.
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-xs text-[var(--mute)] sm:text-sm">
            Compare models across pricing, context, and verified benchmarks.
          </p>
          <div
            className={`pointer-events-auto flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 ${
              isCompactLandscape ? "mt-2.5" : "mt-4"
            }`}
          >
            <button
              type="button"
              onClick={onSwitchToList}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--ink)] px-5 text-xs font-medium text-[var(--paper)] transition-transform hover:scale-[1.02] sm:text-sm"
            >
              <span>Explore</span>
              <span aria-hidden="true">→</span>
            </button>
            <Link
              href="/compare"
              className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--line)] bg-[var(--surface)]/90 px-5 text-xs font-medium text-[var(--ink)] backdrop-blur-sm transition-colors hover:border-[var(--ink)] sm:text-sm"
            >
              Compare
            </Link>
          </div>
          {models.length === 0 && (
            <p
              role="status"
              data-testid="orbit-empty-state"
              className="mx-auto mt-3 max-w-xs rounded-full border border-[var(--line)] bg-[var(--surface)]/95 px-3.5 py-1.5 text-xs text-[var(--mute)] backdrop-blur-sm"
            >
              No models match your search. Clear or adjust the search filter.
            </p>
          )}
        </div>
      )}

      {!showHero && models.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-4">
          <p
            role="status"
            data-testid="orbit-empty-state"
            className="rounded-full border border-[var(--line)] bg-[var(--surface)]/95 px-4 py-2 text-xs text-[var(--mute)] backdrop-blur-sm"
          >
            No models match your search. Clear or adjust the search filter.
          </p>
        </div>
      )}

      {/* 3D Model Slabs */}
      {models.map((model, i) => {
        const cardColors = modelColors[i] ?? getAccessibleCardColors(model);
        return (
          <button
            key={model.slug}
            ref={(el) => {
              cardRefs.current[i] = el;
            }}
            type="button"
            onPointerEnter={() => setHoveredSlug(model.slug)}
            onPointerLeave={() => setHoveredSlug((cur) => (cur === model.slug ? null : cur))}
            onPointerDown={(e) => {
              suppressClickRef.current = false;
              if (!isCoverflowProto) {
                e.stopPropagation();
              }
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore unsupported pointer capture
              }
              const rect = stageRef.current?.getBoundingClientRect();
              if (!rect) return;
              const x = e.clientX - rect.left;
              const y = e.clientY - rect.top;
              dragRef.current = {
                slug: model.slug,
                startX: x,
                startY: y,
                lastX: x,
                lastY: y,
                vx: 0,
                vy: 0,
                moved: false,
              };
            }}
            onPointerCancel={() => handlePointerRelease(true)}
            onClick={(e) => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              if (e.detail === 0) {
                clearClickTimer();
                onSelectModel(model.slug);
                return;
              }
              if (e.detail >= 2) {
                clearClickTimer();
                return;
              }
              scheduleSelectModel(model.slug);
            }}
            onDoubleClick={(e) => {
              clearClickTimer();
              e.stopPropagation();
              router.push(`/m/${model.slug}`);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                clearClickTimer();
                suppressNextClick();
                onSelectModel(model.slug);
              }
            }}
            data-testid="orbit-card"
            data-model-slug={model.slug}
            className="group absolute top-0 left-0 flex flex-col justify-between overflow-hidden rounded-[6px] border border-black/15 p-2 text-left transition-shadow focus-visible:outline-2 focus-visible:outline-[var(--ink)] sm:p-3.5"
            style={{
              backgroundColor: cardColors.bg,
              color: cardColors.ink,
              transformStyle: "preserve-3d",
              boxShadow: `0 18px 34px rgba(58,44,28,0.22), inset 4px 0 0 ${cardColors.spine}`,
            }}
          >
            <div className="flex items-start justify-between gap-1.5 sm:gap-2">
              <CompanyLogo slug={model.companySlug} size={16} className="sm:h-5 sm:w-5" />
              <span className="font-mono text-[9px] sm:text-[10px]">
                {formatTokens(model.contextTokens)}
              </span>
            </div>

            <div className="my-auto py-1 sm:py-2">
              <p className="truncate text-[9px] uppercase tracking-wider sm:text-[10px]">
                {model.companyName}
              </p>
              <p className="font-display mt-0.5 line-clamp-2 text-[11px] font-bold leading-tight tracking-tight sm:text-[15px]">
                {model.name}
              </p>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-x-1 border-t border-current/15 pt-1 font-mono text-[10px] leading-tight tracking-tight sm:pt-2 sm:text-[11px]">
              {model.inputPerMtok === null && model.outputPerMtok === null ? (
                <span className="whitespace-normal">Price not published</span>
              ) : model.inputPerMtok === 0 && model.outputPerMtok === 0 ? (
                <span className="whitespace-normal">Price not published</span>
              ) : (
                <span className="whitespace-normal">
                  {formatPrice(model.inputPerMtok)} / {formatPrice(model.outputPerMtok)}
                </span>
              )}
              <span className="shrink-0 text-[9px] sm:text-[10px]">
                {model.openWeights ? "Open" : "API"}
              </span>
            </div>
          </button>
        );
      })}

      {/* Corner hints & Orbit/Grid switch */}
      <p className="pointer-events-none absolute bottom-5 left-6 hidden text-xs text-[var(--mute)] md:block">
        Drag to throw · Scroll to spin · Click to inspect
      </p>

      <div className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)]/95 p-1 text-xs md:bottom-5 md:left-auto md:right-6 md:translate-x-0">
        <button
          type="button"
          onClick={() => switchLayout("orbit")}
          className={`touch-target-44 rounded-full px-3 py-1 transition-colors ${
            layoutMode === "orbit"
              ? "bg-[var(--ink)] text-[var(--paper)]"
              : "text-[var(--mute)] hover:text-[var(--ink)]"
          }`}
        >
          Orbit
        </button>
        <button
          type="button"
          onClick={() => switchLayout("grid")}
          className={`touch-target-44 rounded-full px-3 py-1 transition-colors ${
            layoutMode === "grid"
              ? "bg-[var(--ink)] text-[var(--paper)]"
              : "text-[var(--mute)] hover:text-[var(--ink)]"
          }`}
        >
          Grid
        </button>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[var(--ink)] px-4 py-1.5 text-xs font-medium text-[var(--paper)] shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
