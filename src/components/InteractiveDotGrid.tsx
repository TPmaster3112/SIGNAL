'use client';

import { useEffect, useRef, useCallback } from 'react';

interface Dot {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
  radius: number;
  baseRadius: number;
  targetRadius: number;
  color: string;
  targetColor: string;
  glow: number;
  targetGlow: number;
}

const CONFIG = {
  backgroundColor: '#000000',
  spacing: 32,
  baseRadius: 1.5,
  maxRadius: 3.2,
  idleColor: 'rgba(255, 255, 255, 0.06)',
  cursorRadius: 150,
  cursorRepelForce: 0.18,
  cursorRepelMax: 6,
  springStiffness: 0.15,
  springDamping: 0.88,
  colorTransitionSpeed: 0.12,
  radiusTransitionSpeed: 0.15,
  glowTransitionSpeed: 0.12,
  maxGlow: 14,
  centerLineColors: ['#22C55E', '#16A34A', '#15803D'],
  clickRippleStrength: 18,
  clickRippleWidth: 130,
  clickRippleDamping: 0.97,
  maxDPR: 2,
  // Dead zone: dots closer than this don't get extra force
  deadZone: 12,
  // Maximum influence cap (0-1)
  maxInfluence: 0.85,
} as const;

function parseRgba(color: string): [number, number, number, number] {
  const match = color.match(/rgba?\(([^)]+)\)/);
  if (!match) return [255, 255, 255, 1];
  const parts = match[1].split(',').map(s => parseFloat(s.trim()));
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

function parseHex(hex: string): [number, number, number] {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)]
    : [255, 255, 255];
}

function lerpColor(current: string, target: string, t: number): string {
  const [cr, cg, cb, ca] = parseRgba(current);
  const [tr, tg, tb, ta] = target.startsWith('#') ? [...parseHex(target), 1] : parseRgba(target);
  const r = Math.round(cr + (tr - cr) * t);
  const g = Math.round(cg + (tg - cg) * t);
  const b = Math.round(cb + (tb - cb) * t);
  const a = ca + (ta - ca) * t;
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

// Smoothstep for natural falloff
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function InteractiveDotGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(0);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const dprRef = useRef(1);
  const widthRef = useRef(0);
  const heightRef = useRef(0);
  const colsRef = useRef(0);
  const rowsRef = useRef(0);

  const dotsRef = useRef<Dot[]>([]);
  const cursorRef = useRef({
    x: -1000,
    y: -1000,
    targetX: -1000,
    targetY: -1000,
    lastX: -1000,
    lastY: -1000,
    isMoving: false,
    moveTimer: 0,
  });
  const timeRef = useRef(0);
  const lastFrameRef = useRef(0);
  const isInitializedRef = useRef(false);

  const initializeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) return;

    ctxRef.current = ctx;
    dprRef.current = Math.min(window.devicePixelRatio || 1, CONFIG.maxDPR);

    const rect = canvas.getBoundingClientRect();
    widthRef.current = rect.width;
    heightRef.current = rect.height;

    canvas.width = widthRef.current * dprRef.current;
    canvas.height = heightRef.current * dprRef.current;
    canvas.style.width = `${widthRef.current}px`;
    canvas.style.height = `${heightRef.current}px`;

    ctx.scale(dprRef.current, dprRef.current);

    colsRef.current = Math.ceil(widthRef.current / CONFIG.spacing) + 1;
    rowsRef.current = Math.ceil(heightRef.current / CONFIG.spacing) + 1;

    initializeDots();

    isInitializedRef.current = true;
  }, []);

  const initializeDots = useCallback(() => {
    const { spacing, baseRadius, idleColor } = CONFIG;
    const cols = colsRef.current;
    const rows = rowsRef.current;
    const dots: Dot[] = [];

    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const x = col * spacing;
        const y = row * spacing;
        dots.push({
          x,
          y,
          baseX: x,
          baseY: y,
          vx: 0,
          vy: 0,
          radius: baseRadius,
          baseRadius,
          targetRadius: baseRadius,
          color: idleColor,
          targetColor: idleColor,
          glow: 0,
          targetGlow: 0,
        });
      }
    }
    dotsRef.current = dots;
  }, []);

  const resize = useCallback(() => {
    if (!canvasRef.current) return;
    initializeCanvas();
  }, [initializeCanvas]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cursor = cursorRef.current;
    cursor.targetX = e.clientX - rect.left;
    cursor.targetY = e.clientY - rect.top;
    cursor.isMoving = true;
    cursor.moveTimer = Date.now();
  }, []);

  const handlePointerDown = useCallback((e: PointerEvent) => {
    if (!isInitializedRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const dots = dotsRef.current;

    dots.forEach(dot => {
      const dx = clickX - dot.baseX;
      const dy = clickY - dot.baseY;
      const dist = Math.hypot(dx, dy);
      if (dist < 200 && dist > 1) {
        const influence = smoothstep(200, 0, dist);
        const angle = Math.atan2(dy, dx);
        const force = 12 * influence * influence;
        dot.vx -= Math.cos(angle) * force;
        dot.vy -= Math.sin(angle) * force;
        dot.targetRadius = CONFIG.baseRadius + influence * 2;
        dot.targetGlow = CONFIG.maxGlow * influence * 0.8;
      }
    });
  }, []);

  const updateCursor = useCallback(() => {
    const cursor = cursorRef.current;
    cursor.x += (cursor.targetX - cursor.x) * 0.1;
    cursor.y += (cursor.targetY - cursor.y) * 0.1;

    const dx = cursor.x - cursor.lastX;
    const dy = cursor.y - cursor.lastY;
    const moveDist = Math.hypot(dx, dy);
    cursor.isMoving = moveDist > 0.4;
    cursor.lastX = cursor.x;
    cursor.lastY = cursor.y;

    if (Date.now() - cursor.moveTimer > 60) {
      cursor.isMoving = false;
    }
  }, []);

  const getColorForDistance = (dist: number): string => {
    const normalized = Math.min(dist / CONFIG.cursorRadius, 1);
    if (normalized >= 1) return CONFIG.idleColor;

    const colors = CONFIG.centerLineColors;
    const segment = (1 - normalized) * (colors.length - 1);
    const index = Math.floor(segment);
    const nextIndex = Math.min(index + 1, colors.length - 1);
    const localT = segment - index;

    const [r1, g1, b1] = parseHex(colors[index]);
    const [r2, g2, b2] = parseHex(colors[nextIndex]);
    const r = Math.round(r1 + (r2 - r1) * localT);
    const g = Math.round(g1 + (g2 - g1) * localT);
    const b = Math.round(b1 + (b2 - b1) * localT);
    const alpha = 0.25 + (1 - normalized) * 0.65;

    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const updateDots = useCallback(() => {
    const {
      cursorRadius, cursorRepelForce, cursorRepelMax,
      springStiffness, springDamping, colorTransitionSpeed,
      radiusTransitionSpeed, glowTransitionSpeed, maxGlow,
      maxRadius, baseRadius, deadZone, maxInfluence
    } = CONFIG;

    const cursor = cursorRef.current;
    const dots = dotsRef.current;

    dots.forEach(dot => {
      // Use BASE position for distance calculation — prevents feedback loop
      const dx = cursor.x - dot.baseX;
      const dy = cursor.y - dot.baseY;
      const dist = Math.hypot(dx, dy);

      if (dist < cursorRadius && dist > 0.5) {
        // Smooth falloff with dead zone
        const rawInfluence = 1 - dist / cursorRadius;
        // Apply dead zone: no extra force very close to cursor
        const influence = dist < deadZone
          ? 0
          : Math.min(maxInfluence, smoothstep(deadZone, cursorRadius * 0.15, dist) * rawInfluence / (1 - deadZone / cursorRadius));

        if (influence > 0.02) {
          const force = cursorRepelForce * influence * cursorRepelMax;
          const angle = Math.atan2(dy, dx);
          dot.vx -= Math.cos(angle) * force * 6;
          dot.vy -= Math.sin(angle) * force * 6;

          // Subtle shake ONLY when cursor is actively moving
          if (cursor.isMoving) {
            const shakePhase = timeRef.current * 0.05 + dot.baseX * 0.003;
            const shakeX = Math.sin(shakePhase) * 0.3 * influence;
            const shakeY = Math.cos(shakePhase * 1.1) * 0.3 * influence;
            dot.vx += shakeX;
            dot.vy += shakeY;
          }

          dot.targetRadius = baseRadius + influence * (maxRadius - baseRadius);
          dot.targetColor = getColorForDistance(dist);
          dot.targetGlow = maxGlow * influence;
        } else {
          // Inside dead zone: just return to base calmly
          dot.targetRadius = baseRadius;
          dot.targetColor = CONFIG.idleColor;
          dot.targetGlow = 0;
        }
      } else {
        dot.targetRadius = baseRadius;
        dot.targetColor = CONFIG.idleColor;
        dot.targetGlow = 0;
      }

      // Spring back to base position
      const springX = (dot.baseX - dot.x) * springStiffness;
      const springY = (dot.baseY - dot.y) * springStiffness;
      dot.vx += springX;
      dot.vy += springY;
      dot.vx *= springDamping;
      dot.vy *= springDamping;
      dot.x += dot.vx;
      dot.y += dot.vy;

      // Very subtle idle breathing ONLY when cursor is far away
      const cursorDistToDot = Math.hypot(cursor.x - dot.baseX, cursor.y - dot.baseY);
      if (cursorDistToDot > cursorRadius && !cursor.isMoving) {
        const idleOffset = Math.sin(timeRef.current * 0.0004 + dot.baseX * 0.002) * 0.12;
        dot.x += idleOffset * 0.15;
        dot.y += idleOffset * 0.1;
      }

      dot.radius += (dot.targetRadius - dot.radius) * radiusTransitionSpeed;
      dot.color = lerpColor(dot.color, dot.targetColor, colorTransitionSpeed);
      dot.glow += (dot.targetGlow - dot.glow) * glowTransitionSpeed;
    });
  }, []);

  const render = useCallback((now: number) => {
    const ctx = ctxRef.current;
    if (!ctx || !isInitializedRef.current) {
      animationRef.current = requestAnimationFrame(render);
      return;
    }

    const dt = Math.min((now - lastFrameRef.current) / 1000, 1/30);
    lastFrameRef.current = now;
    timeRef.current = now;

    ctx.fillStyle = CONFIG.backgroundColor;
    ctx.fillRect(0, 0, widthRef.current, heightRef.current);

    updateCursor();
    updateDots();

    const dots = dotsRef.current;

    for (const dot of dots) {
      if (dot.glow > 0.5) {
        ctx.shadowBlur = dot.glow;
        ctx.shadowColor = dot.color;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.fillStyle = dot.color;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    animationRef.current = requestAnimationFrame(render);
  }, [updateCursor, updateDots]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    initializeCanvas();

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('resize', resize);

    lastFrameRef.current = performance.now();
    animationRef.current = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', resize);
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      isInitializedRef.current = false;
    };
  }, [initializeCanvas, handlePointerMove, handlePointerDown, resize, render]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 0,
        pointerEvents: 'none',
      }}
      aria-hidden="true"
      data-testid="interactive-dot-grid"
    />
  );
}

export default InteractiveDotGrid;