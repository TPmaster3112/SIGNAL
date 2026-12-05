'use client';

import { useEffect, useRef, useCallback, useState } from 'react';

const CONFIG = {
  // Canvas
  backgroundColor: '#09090B',
  gridSize: 48,
  gridLineColor: 'rgba(255, 255, 255, 0.04)',
  gridDotColor: 'rgba(255, 255, 255, 0.08)',
  gridDotRadius: 1.5,
  gridDotRadiusHover: 3,

  // Cursor
  cursorLerp: 0.15,
  cursorGlowRadius: 220,
  cursorMagneticRadius: 160,
  cursorMaxDisplacement: 6,
  cursorSpring: 0.12,
  cursorDamping: 0.85,

  // Center Waveform
  waveLineWidth: 2.5,
  waveGlowBlur: 18,
  waveGradientStops: [
    { stop: 0, color: '#00F3FF' },
    { stop: 0.4, color: '#A855F7' },
    { stop: 1, color: '#FACC15' },
  ],
  waveIdleAmplitude: 2,
  waveIdleFrequency: 0.0015,
  waveIdlePhaseSpeed: 0.8,
  wavePointsCount: 180,
  waveDamping: 0.988,
  waveStiffness: 0.006,
  waveImpulseStrength: 55,
  waveImpulseWidth: 90,
  waveSettleTime: 1800,

  // Click Shockwave
  shockwaveSpeed: 2.2,
  shockwaveMaxRadius: 420,
  shockwaveDuration: 1600,
  shockwaveLineWidth: 2,
  shockwaveColorStart: '#FACC15',
  shockwaveColorEnd: '#00F3FF',

  // Waveform-Cursor attraction
  waveAttractionRadius: 180,
  waveAttractionStrength: 0.35,
  waveGlowBoost: 1.8,

  // Performance
  maxDPR: 2,
  prefersReducedMotion: false,
} as const;

interface WavePoint {
  x: number;
  y: number;
  baseY: number;
  velocity: number;
  amplitude: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  opacity: number;
  progress: number;
  startTime: number;
}

interface GridVertex {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
  displacement: number;
}

interface CursorState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  isNearCenter: boolean;
}

export function SignSpeakBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(0);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const dprRef = useRef(1);
  const widthRef = useRef(0);
  const heightRef = useRef(0);
  const centerYRef = useRef(0);

  const wavePointsRef = useRef<WavePoint[]>([]);
  const shockwavesRef = useRef<Shockwave[]>([]);
  const gridVerticesRef = useRef<GridVertex[]>([]);
  const cursorRef = useRef<CursorState>({
    x: -1000,
    y: -1000,
    targetX: -1000,
    targetY: -1000,
    isNearCenter: false,
  });
  const timeRef = useRef(0);
  const lastFrameRef = useRef(0);
  const isInitializedRef = useRef(false);
  const reducedMotionRef = useRef(false);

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
    centerYRef.current = heightRef.current / 2;

    canvas.width = widthRef.current * dprRef.current;
    canvas.height = heightRef.current * dprRef.current;
    canvas.style.width = `${widthRef.current}px`;
    canvas.style.height = `${heightRef.current}px`;

    ctx.scale(dprRef.current, dprRef.current);

    reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    initializeWavePoints();
    initializeGridVertices();

    isInitializedRef.current = true;
  }, []);

  const initializeWavePoints = useCallback(() => {
    const count = CONFIG.wavePointsCount;
    const spacing = widthRef.current / count;
    wavePointsRef.current = Array.from({ length: count + 1 }, (_, i) => ({
      x: i * spacing,
      y: centerYRef.current,
      baseY: centerYRef.current,
      velocity: 0,
      amplitude: 0,
    }));
  }, []);

  const initializeGridVertices = useCallback(() => {
    const { gridSize } = CONFIG;
    const cols = Math.ceil(widthRef.current / gridSize) + 1;
    const rows = Math.ceil(heightRef.current / gridSize) + 1;

    gridVerticesRef.current = [];
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const x = col * gridSize;
        const y = row * gridSize;
        gridVerticesRef.current.push({
          x,
          y,
          baseX: x,
          baseY: y,
          vx: 0,
          vy: 0,
          displacement: 0,
        });
      }
    }
  }, []);

  const resize = useCallback(() => {
    if (!canvasRef.current) return;
    initializeCanvas();
  }, [initializeCanvas]);

  const spawnWaveImpulse = useCallback((clientX: number, clientY: number) => {
    if (!isInitializedRef.current) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const { wavePointsCount, waveImpulseStrength, waveImpulseWidth } = CONFIG;
    const spacing = widthRef.current / wavePointsCount;
    const centerIndex = Math.round(x / spacing);
    const influenceRadius = Math.round(waveImpulseWidth / spacing);

    for (let i = Math.max(0, centerIndex - influenceRadius);
         i <= Math.min(wavePointsCount, centerIndex + influenceRadius);
         i++) {
      const dist = Math.abs(i - centerIndex);
      const falloff = Math.cos((dist / influenceRadius) * (Math.PI / 2));
      const strength = waveImpulseStrength * falloff * falloff;
      wavePointsRef.current[i].velocity -= strength;
    }

    shockwavesRef.current.push({
      x,
      y,
      radius: 0,
      maxRadius: CONFIG.shockwaveMaxRadius,
      opacity: 1,
      progress: 0,
      startTime: performance.now(),
    });
  }, []);

  const handlePointerDown = useCallback((e: PointerEvent) => {
    spawnWaveImpulse(e.clientX, e.clientY);
  }, [spawnWaveImpulse]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    const cursor = cursorRef.current;
    cursor.targetX = e.clientX;
    cursor.targetY = e.clientY;
    cursor.isNearCenter = Math.abs(e.clientY - centerYRef.current) < CONFIG.waveAttractionRadius;
  }, []);

  const updateCursor = useCallback(() => {
    const cursor = cursorRef.current;
    const lerp = CONFIG.cursorLerp;
    cursor.x += (cursor.targetX - cursor.x) * lerp;
    cursor.y += (cursor.targetY - cursor.y) * lerp;
  }, []);

  const updateWavePhysics = useCallback((dt: number) => {
    const points = wavePointsRef.current;
    const { waveDamping, waveStiffness, waveIdleAmplitude, waveIdleFrequency, waveIdlePhaseSpeed } = CONFIG;
    const count = points.length - 1;
    const time = timeRef.current;
    const cursor = cursorRef.current;
    const centerY = centerYRef.current;

    for (let i = 1; i < count; i++) {
      const point = points[i];
      const left = points[i - 1];
      const right = points[i + 1];

      const springForce = (left.amplitude + right.amplitude - 2 * point.amplitude) * waveStiffness;
      point.velocity += springForce;
      point.velocity *= waveDamping;
      point.amplitude += point.velocity * dt * 60;

      if (reducedMotionRef.current) {
        point.amplitude *= 0.92;
        point.velocity *= 0.92;
      }
    }

    if (!reducedMotionRef.current) {
      for (let i = 0; i <= count; i++) {
        const phase = time * waveIdleFrequency + i * 0.12;
        const idleWave = Math.sin(phase * waveIdlePhaseSpeed) * waveIdleAmplitude * 0.6;
        const idleWave2 = Math.sin(phase * 0.7 + 2.1) * waveIdleAmplitude * 0.35;
        points[i].amplitude += idleWave + idleWave2;
      }
    }

    if (cursor.isNearCenter && !reducedMotionRef.current) {
      const cursorDy = cursor.y - centerY;
      const attraction = Math.max(0, 1 - Math.abs(cursorDy) / CONFIG.waveAttractionRadius);
      const centerIndex = Math.round(count / 2);
      const influenceWidth = Math.round(count * 0.15);

      for (let i = Math.max(0, centerIndex - influenceWidth);
           i <= Math.min(count, centerIndex + influenceWidth);
           i++) {
        const distFromCenter = Math.abs(i - centerIndex);
        const falloff = Math.cos((distFromCenter / influenceWidth) * (Math.PI / 2));
        points[i].amplitude += cursorDy * attraction * falloff * CONFIG.waveAttractionStrength * 0.5;
      }
    }

    points[0].amplitude = 0;
    points[0].velocity = 0;
    points[count].amplitude = 0;
    points[count].velocity = 0;

    for (let i = 0; i <= count; i++) {
      points[i].y = points[i].baseY + points[i].amplitude;
    }
  }, []);

  const updateShockwaves = useCallback((now: number) => {
    const { shockwaveDuration } = CONFIG;
    shockwavesRef.current = shockwavesRef.current.filter((sw) => {
      const elapsed = now - sw.startTime;
      if (elapsed > shockwaveDuration) return false;

      sw.progress = elapsed / shockwaveDuration;
      sw.radius = sw.progress * sw.maxRadius;
      sw.opacity = (1 - sw.progress) * (1 - sw.progress * 0.5);
      return true;
    });
  }, []);

  const updateGridVertices = useCallback(() => {
    const {
      cursorMagneticRadius, cursorMaxDisplacement, cursorSpring, cursorDamping,
      cursorGlowRadius,
    } = CONFIG;
    const cursor = cursorRef.current;
    const centerY = centerYRef.current;

    gridVerticesRef.current.forEach((vertex) => {
      const dx = vertex.baseX - vertex.x;
      const dy = vertex.baseY - vertex.y;
      vertex.vx += dx * cursorSpring;
      vertex.vy += dy * cursorSpring;

      const cursorDx = cursor.x - vertex.x;
      const cursorDy = cursor.y - vertex.y;
      const cursorDist = Math.hypot(cursorDx, cursorDy);

      if (cursorDist < cursorMagneticRadius && cursorDist > 1) {
        const force = (1 - cursorDist / cursorMagneticRadius) * cursorMaxDisplacement;
        const angle = Math.atan2(cursorDy, cursorDx);
        vertex.vx -= Math.cos(angle) * force * 0.8;
        vertex.vy -= Math.sin(angle) * force * 0.8;
        vertex.displacement = force;
      } else {
        vertex.displacement *= 0.9;
      }

      vertex.vx *= cursorDamping;
      vertex.vy *= cursorDamping;
      vertex.x += vertex.vx;
      vertex.y += vertex.vy;
    });
  }, []);

  const createWaveGradient = useCallback((ctx: CanvasRenderingContext2D) => {
    const gradient = ctx.createLinearGradient(0, 0, widthRef.current, 0);
    CONFIG.waveGradientStops.forEach(({ stop, color }) => {
      gradient.addColorStop(stop, color);
    });
    return gradient;
  }, []);

  const createShockwaveGradient = useCallback((ctx: CanvasRenderingContext2D, sw: Shockwave) => {
    const gradient = ctx.createRadialGradient(
      sw.x, sw.y, Math.max(0, sw.radius - 25),
      sw.x, sw.y, sw.radius + 25
    );
    gradient.addColorStop(0, 'rgba(250, 204, 21, 0)');
    gradient.addColorStop(0.4, `rgba(250, 204, 21, ${sw.opacity * 0.6})`);
    gradient.addColorStop(0.5, `rgba(0, 243, 255, ${sw.opacity})`);
    gradient.addColorStop(0.6, `rgba(168, 85, 247, ${sw.opacity * 0.7})`);
    gradient.addColorStop(1, 'rgba(168, 85, 247, 0)');
    return gradient;
  }, []);

  const drawGrid = useCallback((ctx: CanvasRenderingContext2D) => {
    const { gridSize, gridLineColor, gridDotColor, gridDotRadius, cursorGlowRadius } = CONFIG;
    const cursor = cursorRef.current;
    const shockwaves = shockwavesRef.current;
    const vertices = gridVerticesRef.current;

    const cols = Math.ceil(widthRef.current / gridSize);
    const rows = Math.ceil(heightRef.current / gridSize);

    ctx.lineWidth = 1;
    ctx.strokeStyle = gridLineColor;
    ctx.globalAlpha = 1;

    ctx.beginPath();

    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const idx = row * (cols + 1) + col;
        if (idx >= vertices.length) continue;

        const v = vertices[idx];
        const rightIdx = col < cols ? idx + 1 : -1;
        const downIdx = row < rows ? idx + cols + 1 : -1;

        const rightV = rightIdx >= 0 ? vertices[rightIdx] : null;
        const downV = downIdx >= 0 ? vertices[downIdx] : null;

        if (rightV) {
          const midX = (v.x + rightV.x) * 0.5;
          const midY = (v.y + rightV.y) * 0.5;
          const cursorDist = Math.hypot(midX - cursor.x, midY - cursor.y);

          let shockwaveBoost = 0;
          for (const sw of shockwaves) {
            const swDist = Math.abs(Math.hypot(midX - sw.x, midY - sw.y) - sw.radius);
            if (swDist < 50) {
              shockwaveBoost = Math.max(shockwaveBoost, (1 - swDist / 50) * sw.opacity);
            }
          }

          const glowIntensity = Math.max(
            cursorDist < cursorGlowRadius ? (1 - cursorDist / cursorGlowRadius) : 0,
            shockwaveBoost
          );

          if (glowIntensity > 0.05) {
            const intensity = Math.min(glowIntensity, 1);
            const r = Math.round(250 * intensity + 0 * (1 - intensity));
            const g = Math.round(204 * intensity + 243 * (1 - intensity) * 0.5);
            const b = Math.round(21 * intensity + 255 * (1 - intensity) * 0.3);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.2 + intensity * 0.6})`;
          } else {
            ctx.strokeStyle = gridLineColor;
          }

          ctx.moveTo(v.x, v.y);
          ctx.lineTo(rightV.x, rightV.y);
        }

        if (downV) {
          const midX = (v.x + downV.x) * 0.5;
          const midY = (v.y + downV.y) * 0.5;
          const cursorDist = Math.hypot(midX - cursor.x, midY - cursor.y);

          let shockwaveBoost = 0;
          for (const sw of shockwaves) {
            const swDist = Math.abs(Math.hypot(midX - sw.x, midY - sw.y) - sw.radius);
            if (swDist < 50) {
              shockwaveBoost = Math.max(shockwaveBoost, (1 - swDist / 50) * sw.opacity);
            }
          }

          const glowIntensity = Math.max(
            cursorDist < cursorGlowRadius ? (1 - cursorDist / cursorGlowRadius) : 0,
            shockwaveBoost
          );

          if (glowIntensity > 0.05) {
            const intensity = Math.min(glowIntensity, 1);
            const r = Math.round(250 * intensity + 0 * (1 - intensity));
            const g = Math.round(204 * intensity + 243 * (1 - intensity) * 0.5);
            const b = Math.round(21 * intensity + 255 * (1 - intensity) * 0.3);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.2 + intensity * 0.6})`;
          } else {
            ctx.strokeStyle = gridLineColor;
          }

          ctx.moveTo(v.x, v.y);
          ctx.lineTo(downV.x, downV.y);
        }
      }
    }
    ctx.stroke();

    ctx.fillStyle = gridDotColor;
    for (const v of vertices) {
      const cursorDist = Math.hypot(v.x - cursor.x, v.y - cursor.y);

      let shockwaveBoost = 0;
      for (const sw of shockwaves) {
        const swDist = Math.abs(Math.hypot(v.x - sw.x, v.y - sw.y) - sw.radius);
        if (swDist < 40) {
          shockwaveBoost = Math.max(shockwaveBoost, (1 - swDist / 40) * sw.opacity);
        }
      }

      const glowIntensity = Math.max(
        cursorDist < cursorGlowRadius ? (1 - cursorDist / cursorGlowRadius) : 0,
        shockwaveBoost
      );

      const radius = CONFIG.gridDotRadius + glowIntensity * (CONFIG.gridDotRadiusHover - CONFIG.gridDotRadius);
      const alpha = Math.min(0.08 + glowIntensity * 0.8, 0.95);

      if (glowIntensity > 0.1) {
        const intensity = Math.min(glowIntensity, 1);
        const r = Math.round(250 * intensity + 255 * (1 - intensity));
        const g = Math.round(204 * intensity + 255 * (1 - intensity));
        const b = Math.round(21 * intensity + 255 * (1 - intensity));
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
      } else {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.08 * (1 - glowIntensity)})`;
      }

      ctx.beginPath();
      ctx.arc(v.x, v.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }, []);

  const drawCenterWaveform = useCallback((ctx: CanvasRenderingContext2D) => {
    const points = wavePointsRef.current;
    if (points.length < 2) return;

    const gradient = createWaveGradient(ctx);
    const cursor = cursorRef.current;
    const centerY = centerYRef.current;

    const maxAmp = Math.max(...points.map(p => Math.abs(p.amplitude)));
    const glowBoost = cursor.isNearCenter ? CONFIG.waveGlowBoost : 1;
    const finalGlowBlur = CONFIG.waveGlowBlur * (1 + Math.min(maxAmp / 40, 1) * 0.8) * glowBoost;

    ctx.save();
    ctx.strokeStyle = gradient;
    ctx.lineWidth = CONFIG.waveLineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.shadowBlur = finalGlowBlur;
    ctx.shadowColor = cursor.isNearCenter ? '#FACC15' : '#00F3FF';

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);

    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      const prev = points[i - 1];
      const cpX = (prev.x + p.x) * 0.5;
      ctx.quadraticCurveTo(cpX, prev.y, p.x, p.y);
    }
    ctx.stroke();

    ctx.shadowBlur = finalGlowBlur * 0.4;
    ctx.shadowColor = cursor.isNearCenter ? '#A855F7' : '#00F3FF88';
    ctx.stroke();

    ctx.restore();
  }, [createWaveGradient]);

  const drawShockwaves = useCallback((ctx: CanvasRenderingContext2D) => {
    const shockwaves = shockwavesRef.current;
    if (shockwaves.length === 0) return;

    ctx.save();
    ctx.lineWidth = CONFIG.shockwaveLineWidth;
    ctx.lineCap = 'round';

    for (const sw of shockwaves) {
      const gradient = createShockwaveGradient(ctx, sw);
      ctx.strokeStyle = gradient;
      ctx.globalAlpha = Math.min(sw.opacity, 1);

      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }, [createShockwaveGradient]);

  const drawCursorGlow = useCallback((ctx: CanvasRenderingContext2D) => {
    const cursor = cursorRef.current;
    if (cursor.x < 0 || cursor.y < 0) return;

    const { cursorGlowRadius } = CONFIG;

    const gradient = ctx.createRadialGradient(
      cursor.x, cursor.y, 0,
      cursor.x, cursor.y, cursorGlowRadius
    );
    gradient.addColorStop(0, 'rgba(250, 204, 21, 0.12)');
    gradient.addColorStop(0.25, 'rgba(0, 243, 255, 0.06)');
    gradient.addColorStop(0.5, 'rgba(168, 85, 247, 0.04)');
    gradient.addColorStop(1, 'rgba(168, 85, 247, 0)');

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = gradient;
    ctx.fillRect(
      cursor.x - cursorGlowRadius,
      cursor.y - cursorGlowRadius,
      cursorGlowRadius * 2,
      cursorGlowRadius * 2
    );
    ctx.restore();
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
    updateWavePhysics(dt);
    updateShockwaves(now);
    updateGridVertices();

    drawGrid(ctx);
    drawShockwaves(ctx);
    drawCenterWaveform(ctx);
    drawCursorGlow(ctx);

    animationRef.current = requestAnimationFrame(render);
  }, [
    updateCursor, updateWavePhysics, updateShockwaves, updateGridVertices,
    drawGrid, drawShockwaves, drawCenterWaveform, drawCursorGlow
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    initializeCanvas();

    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('resize', resize);

    lastFrameRef.current = performance.now();
    animationRef.current = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', resize);
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      isInitializedRef.current = false;
    };
  }, [initializeCanvas, handlePointerDown, handlePointerMove, resize, render]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
      }}
      aria-hidden="true"
      data-testid="signspeak-background"
    />
  );
}

export default SignSpeakBackground;