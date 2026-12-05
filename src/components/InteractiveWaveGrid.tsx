'use client';

import { useEffect, useRef, useCallback, useState } from 'react';

interface WavePoint {
  x: number;
  amplitude: number;
  velocity: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  opacity: number;
  createdAt: number;
}

interface GridVertex {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
}

const CANVAS_CONFIG = {
  gridSize: 40,
  gridColor: 'rgba(255, 255, 255, 0.05)',
  gridColorBright: 'rgba(0, 243, 255, 0.6)',
  gridColorDim: 'rgba(188, 19, 254, 0.4)',
  backgroundColor: '#050508',
  lineColorStart: '#00f3ff',
  lineColorEnd: '#bc13fe',
  lineWidth: 3,
  glowBlur: 30,
  glowColor: 'rgba(0, 243, 255, 0.8)',
  glowColorAlt: 'rgba(188, 19, 254, 0.6)',
  wavePointsCount: 200,
  waveDamping: 0.985,
  waveStiffness: 0.008,
  impulseStrength: 45,
  impulseWidth: 80,
  shockwaveSpeed: 1.8,
  shockwaveMaxRadius: 350,
  shockwaveDuration: 1800,
  cursorGlowRadius: 180,
  cursorMagneticStrength: 0.15,
  cursorLerp: 0.12,
  vertexMagneticRadius: 120,
  vertexMagneticStrength: 0.08,
  vertexSpring: 0.06,
  vertexDamping: 0.92,
  idleAmplitude: 0.8,
  idleFrequency: 0.003,
  lineAttractionRadius: 100,
  lineAttractionStrength: 0.3,
};

export function InteractiveWaveGrid() {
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
  const cursorRef = useRef({ x: -1000, y: -1000, targetX: -1000, targetY: -1000 });
  const timeRef = useRef(0);
  const lastFrameRef = useRef(0);
  const isInitializedRef = useRef(false);
  const prefersReducedMotion = useRef(false);

  const [isVisible, setIsVisible] = useState(true);

  const initializeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) return;

    ctxRef.current = ctx;
    dprRef.current = Math.min(window.devicePixelRatio || 1, 2);

    const rect = canvas.getBoundingClientRect();
    widthRef.current = rect.width;
    heightRef.current = rect.height;
    centerYRef.current = heightRef.current / 2;

    canvas.width = widthRef.current * dprRef.current;
    canvas.height = heightRef.current * dprRef.current;
    canvas.style.width = `${widthRef.current}px`;
    canvas.style.height = `${heightRef.current}px`;

    ctx.scale(dprRef.current, dprRef.current);

    prefersReducedMotion.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    initializeWavePoints();
    initializeGridVertices();

    isInitializedRef.current = true;
  }, []);

  const initializeWavePoints = useCallback(() => {
    const count = CANVAS_CONFIG.wavePointsCount;
    const spacing = widthRef.current / count;
    wavePointsRef.current = Array.from({ length: count + 1 }, (_, i) => ({
      x: i * spacing,
      amplitude: 0,
      velocity: 0,
    }));
  }, []);

  const initializeGridVertices = useCallback(() => {
    const { gridSize, width: w, height: h } = {
      gridSize: CANVAS_CONFIG.gridSize,
      width: widthRef.current,
      height: heightRef.current
    };
    const cols = Math.ceil(w / gridSize) + 1;
    const rows = Math.ceil(h / gridSize) + 1;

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
        });
      }
    }
  }, []);

  const resize = useCallback(() => {
    if (!canvasRef.current) return;
    initializeCanvas();
  }, [initializeCanvas]);

  const spawnImpulse = useCallback((clientX: number, clientY: number) => {
    if (!isInitializedRef.current) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const { wavePointsCount, impulseStrength, impulseWidth, wavePointsCount: count } = CANVAS_CONFIG;
    const spacing = widthRef.current / count;

    const centerIndex = Math.round(x / spacing);
    const influenceRadius = Math.round(impulseWidth / spacing);

    for (let i = Math.max(0, centerIndex - influenceRadius);
         i <= Math.min(count, centerIndex + influenceRadius);
         i++) {
      const dist = Math.abs(i - centerIndex);
      const falloff = Math.cos((dist / influenceRadius) * (Math.PI / 2));
      const strength = impulseStrength * falloff * falloff;
      wavePointsRef.current[i].velocity -= strength;
    }

    shockwavesRef.current.push({
      x,
      y,
      radius: 0,
      maxRadius: CANVAS_CONFIG.shockwaveMaxRadius,
      opacity: 1,
      createdAt: performance.now(),
    });
  }, []);

  const handlePointerDown = useCallback((e: PointerEvent) => {
    spawnImpulse(e.clientX, e.clientY);
  }, [spawnImpulse]);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    cursorRef.current.targetX = e.clientX;
    cursorRef.current.targetY = e.clientY;
  }, []);

  const updateCursor = useCallback(() => {
    const cursor = cursorRef.current;
    const lerp = CANVAS_CONFIG.cursorLerp;
    cursor.x += (cursor.targetX - cursor.x) * lerp;
    cursor.y += (cursor.targetY - cursor.y) * lerp;
  }, []);

  const updateWavePhysics = useCallback((dt: number) => {
    const points = wavePointsRef.current;
    const { waveDamping, waveStiffness, idleAmplitude, idleFrequency } = CANVAS_CONFIG;
    const count = points.length - 1;
    const time = timeRef.current;

    for (let i = 1; i < count; i++) {
      const point = points[i];
      const left = points[i - 1];
      const right = points[i + 1];

      const springForce = (left.amplitude + right.amplitude - 2 * point.amplitude) * waveStiffness;
      point.velocity += springForce;
      point.velocity *= waveDamping;
      point.amplitude += point.velocity * dt * 60;

      if (prefersReducedMotion.current) {
        point.amplitude *= 0.95;
        point.velocity *= 0.95;
      }
    }

    if (!prefersReducedMotion.current) {
      for (let i = 0; i <= count; i++) {
        const idleWave = Math.sin(time * idleFrequency + i * 0.15) * idleAmplitude * 0.3;
        const idleWave2 = Math.sin(time * idleFrequency * 0.7 + i * 0.08 + 2.5) * idleAmplitude * 0.2;
        points[i].amplitude += idleWave + idleWave2;
      }
    }

    points[0].amplitude = 0;
    points[0].velocity = 0;
    points[count].amplitude = 0;
    points[count].velocity = 0;
  }, []);

  const updateShockwaves = useCallback((now: number) => {
    const { shockwaveSpeed, shockwaveDuration } = CANVAS_CONFIG;
    shockwavesRef.current = shockwavesRef.current.filter((sw) => {
      const elapsed = now - sw.createdAt;
      if (elapsed > shockwaveDuration) return false;

      sw.radius = (elapsed / shockwaveDuration) * sw.maxRadius;
      sw.opacity = 1 - elapsed / shockwaveDuration;
      return true;
    });
  }, []);

  const updateGridVertices = useCallback(() => {
    const { cursorMagneticStrength, vertexMagneticRadius, vertexMagneticStrength, vertexSpring, vertexDamping } = CANVAS_CONFIG;
    const cursor = cursorRef.current;
    const centerY = centerYRef.current;
    const { lineAttractionRadius, lineAttractionStrength } = CANVAS_CONFIG;

    gridVerticesRef.current.forEach((vertex) => {
      const dx = vertex.baseX - vertex.x;
      const dy = vertex.baseY - vertex.y;
      vertex.vx += dx * vertexSpring;
      vertex.vy += dy * vertexSpring;

      const cursorDx = cursor.x - vertex.x;
      const cursorDy = cursor.y - vertex.y;
      const cursorDist = Math.hypot(cursorDx, cursorDy);

      if (cursorDist < vertexMagneticRadius && cursorDist > 0.5) {
        const force = (1 - cursorDist / vertexMagneticRadius) * vertexMagneticStrength;
        vertex.vx -= (cursorDx / cursorDist) * force * 30;
        vertex.vy -= (cursorDy / cursorDist) * force * 30;
      }

      const lineDy = centerY - vertex.y;
      const lineDist = Math.abs(lineDy);
      if (lineDist < lineAttractionRadius && cursorDist < lineAttractionRadius * 1.5) {
        const attraction = (1 - lineDist / lineAttractionRadius) * lineAttractionStrength;
        const cursorInfluence = 1 - cursorDist / (lineAttractionRadius * 1.5);
        vertex.vy += Math.sign(lineDy) * attraction * cursorInfluence * 20;
      }

      vertex.vx *= vertexDamping;
      vertex.vy *= vertexDamping;
      vertex.x += vertex.vx;
      vertex.y += vertex.vy;
    });
  }, []);

  const drawGrid = useCallback((ctx: CanvasRenderingContext2D) => {
    const { gridSize, gridColor, gridColorBright, gridColorDim } = CANVAS_CONFIG;
    const cursor = cursorRef.current;
    const cursorGlowRadius = CANVAS_CONFIG.cursorGlowRadius;
    const shockwaves = shockwavesRef.current;

    const cols = Math.ceil(widthRef.current / gridSize) + 1;
    const rows = Math.ceil(heightRef.current / gridSize) + 1;
    const vertices = gridVerticesRef.current;

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;

    ctx.beginPath();
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const idx = row * (cols + 1) + col;
        if (idx >= vertices.length) continue;

        const v = vertices[idx];
        const nextCol = col < cols ? vertices[idx + 1] : null;
        const nextRow = row < rows ? vertices[idx + cols + 1] : null;

        if (nextCol) {
          const cx = (v.x + nextCol.x) * 0.5;
          const cy = (v.y + nextCol.y) * 0.5;
          const cursorDist = Math.hypot(cx - cursor.x, cy - cursor.y);
          let shockwaveBoost = 0;

          for (const sw of shockwaves) {
            const swDist = Math.abs(Math.hypot(cx - sw.x, cy - sw.y) - sw.radius);
            if (swDist < 40) {
              shockwaveBoost = Math.max(shockwaveBoost, (1 - swDist / 40) * sw.opacity);
            }
          }

          if (cursorDist < cursorGlowRadius || shockwaveBoost > 0) {
            const glowIntensity = Math.max(
              cursorDist < cursorGlowRadius ? (1 - cursorDist / cursorGlowRadius) : 0,
              shockwaveBoost
            );
            const r = Math.round(255 * glowIntensity);
            const g = Math.round(243 * glowIntensity);
            const b = Math.round(255 * (1 - glowIntensity * 0.3) + 19 * glowIntensity * 0.7);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.3 + glowIntensity * 0.7})`;
          } else {
            ctx.strokeStyle = gridColor;
          }

          ctx.moveTo(v.x, v.y);
          ctx.lineTo(nextCol.x, nextCol.y);
        }

        if (nextRow) {
          const cx = (v.x + nextRow.x) * 0.5;
          const cy = (v.y + nextRow.y) * 0.5;
          const cursorDist = Math.hypot(cx - cursor.x, cy - cursor.y);
          let shockwaveBoost = 0;

          for (const sw of shockwaves) {
            const swDist = Math.abs(Math.hypot(cx - sw.x, cy - sw.y) - sw.radius);
            if (swDist < 40) {
              shockwaveBoost = Math.max(shockwaveBoost, (1 - swDist / 40) * sw.opacity);
            }
          }

          if (cursorDist < cursorGlowRadius || shockwaveBoost > 0) {
            const glowIntensity = Math.max(
              cursorDist < cursorGlowRadius ? (1 - cursorDist / cursorGlowRadius) : 0,
              shockwaveBoost
            );
            const r = Math.round(255 * glowIntensity);
            const g = Math.round(243 * glowIntensity);
            const b = Math.round(255 * (1 - glowIntensity * 0.3) + 19 * glowIntensity * 0.7);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.3 + glowIntensity * 0.7})`;
          } else {
            ctx.strokeStyle = gridColor;
          }

          ctx.moveTo(v.x, v.y);
          ctx.lineTo(nextRow.x, nextRow.y);
        }
      }
    }
    ctx.stroke();
  }, []);

  const drawCenterLine = useCallback((ctx: CanvasRenderingContext2D) => {
    const points = wavePointsRef.current;
    const centerY = centerYRef.current;
    const { lineColorStart, lineColorEnd, lineWidth, glowBlur, glowColor, glowColorAlt } = CANVAS_CONFIG;

    if (points.length < 2) return;

    const gradient = ctx.createLinearGradient(0, 0, widthRef.current, 0);
    gradient.addColorStop(0, lineColorStart);
    gradient.addColorStop(0.5, '#7c3aed');
    gradient.addColorStop(1, lineColorEnd);

    ctx.save();
    ctx.strokeStyle = gradient;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const maxAmp = Math.max(...points.map(p => Math.abs(p.amplitude)));
    const glowIntensity = Math.min(maxAmp / 30, 1);

    ctx.shadowBlur = glowBlur + glowIntensity * 40;
    ctx.shadowColor = glowIntensity > 0.5 ? glowColorAlt : glowColor;

    ctx.beginPath();
    ctx.moveTo(points[0].x, centerY + points[0].amplitude);

    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      const prev = points[i - 1];
      const cpX = (prev.x + p.x) * 0.5;
      ctx.quadraticCurveTo(cpX, centerY + prev.amplitude, p.x, centerY + p.amplitude);
    }
    ctx.stroke();

    ctx.shadowBlur = glowBlur * 0.5;
    ctx.shadowColor = glowColor;
    ctx.stroke();

    ctx.restore();
  }, []);

  const drawCursorGlow = useCallback((ctx: CanvasRenderingContext2D) => {
    const cursor = cursorRef.current;
    if (cursor.x < 0 || cursor.y < 0) return;

    const { cursorGlowRadius } = CANVAS_CONFIG;
    const gradient = ctx.createRadialGradient(
      cursor.x, cursor.y, 0,
      cursor.x, cursor.y, cursorGlowRadius
    );
    gradient.addColorStop(0, 'rgba(0, 243, 255, 0.15)');
    gradient.addColorStop(0.3, 'rgba(124, 58, 237, 0.08)');
    gradient.addColorStop(1, 'rgba(188, 19, 254, 0)');

    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(
      cursor.x - cursorGlowRadius,
      cursor.y - cursorGlowRadius,
      cursorGlowRadius * 2,
      cursorGlowRadius * 2
    );
    ctx.restore();
  }, []);

  const drawShockwaves = useCallback((ctx: CanvasRenderingContext2D) => {
    const shockwaves = shockwavesRef.current;
    if (shockwaves.length === 0) return;

    ctx.save();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';

    for (const sw of shockwaves) {
      const progress = sw.radius / sw.maxRadius;
      const alpha = sw.opacity * (1 - progress) * 0.6;

      if (alpha < 0.02) continue;

      const gradient = ctx.createRadialGradient(
        sw.x, sw.y, sw.radius - 20,
        sw.x, sw.y, sw.radius + 20
      );
      gradient.addColorStop(0, 'rgba(0, 243, 255, 0)');
      gradient.addColorStop(0.5, `rgba(0, 243, 255, ${alpha})`);
      gradient.addColorStop(1, `rgba(188, 19, 254, 0)`);

      ctx.strokeStyle = gradient;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }, []);

  const render = useCallback((now: number) => {
    const ctx = ctxRef.current;
    if (!ctx || !isInitializedRef.current) {
      animationRef.current = requestAnimationFrame(render);
      return;
    }

    const dt = (now - lastFrameRef.current) / 1000;
    lastFrameRef.current = now;
    timeRef.current = now;

    ctx.clearRect(0, 0, widthRef.current, heightRef.current);
    ctx.fillStyle = CANVAS_CONFIG.backgroundColor;
    ctx.fillRect(0, 0, widthRef.current, heightRef.current);

    updateCursor();
    updateWavePhysics(dt);
    updateShockwaves(now);
    updateGridVertices();

    drawGrid(ctx);
    drawShockwaves(ctx);
    drawCenterLine(ctx);
    drawCursorGlow(ctx);

    animationRef.current = requestAnimationFrame(render);
  }, [
    updateCursor, updateWavePhysics, updateShockwaves, updateGridVertices,
    drawGrid, drawShockwaves, drawCenterLine, drawCursorGlow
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
        display: isVisible ? 'block' : 'none',
      }}
      aria-hidden="true"
      data-testid="interactive-wave-grid"
    />
  );
}

export default InteractiveWaveGrid;