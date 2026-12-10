import type { GestureEventPayload, HandState, NexusFrame, PerformanceProfile } from '../core/contracts';

export type LabViewMode =
  | 'LIVE_CAMERA'
  | 'SKELETON'
  | 'GHOST_HAND'
  | 'HYBRID'
  | 'DEVELOPER'
  | 'TEST_PLAYBACK';

export interface VirtualArtifactState {
  x: number;
  y: number;
  scale: number;
  rotationRad: number;
  selected: boolean;
  grabbedByTrackId: string | null;
  color: string;
  vx: number;
  vy: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
}

interface SwipeTrail {
  x: number;
  y: number;
  dx: number;
  dy: number;
  createdAtMs: number;
}

export const HAND_CONNECTIONS: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export function computeFittedVideoRect(
  canvasW: number,
  canvasH: number,
  videoW: number,
  videoH: number
): { x: number; y: number; w: number; h: number } {
  const safeVW = videoW > 0 ? videoW : 640;
  const safeVH = videoH > 0 ? videoH : 360;
  const scale = Math.min(canvasW / safeVW, canvasH / safeVH);
  const w = safeVW * scale;
  const h = safeVH * scale;
  return { x: (canvasW - w) / 2, y: (canvasH - h) / 2, w, h };
}

export class ManipulationStage {
  readonly artifact: VirtualArtifactState = {
    x: 0,
    y: 0,
    scale: 1,
    rotationRad: 0,
    selected: false,
    grabbedByTrackId: null,
    color: '#00E5FF',
    vx: 0,
    vy: 0,
  };

  private particles: Particle[] = [];
  private swipeTrails: SwipeTrail[] = [];
  private initialTwoHandDist: number | null = null;
  private initialTwoHandScale = 1;
  private initialTwoHandAngle: number | null = null;
  private initialTwoHandRot = 0;
  private activeGesturesByHand = new Map<string, Set<string>>();

  constructor(maxParticles = 300) {
    this.resizeParticles(Math.min(maxParticles, 300));
  }

  resizeParticles(count: number): void {
    const target = Math.max(40, Math.min(count, 1200));
    while (this.particles.length < target) {
      this.particles.push({
        x: Math.random() * 2 - 1,
        y: Math.random() * 2 - 1,
        vx: (Math.random() - 0.5) * 0.08,
        vy: (Math.random() - 0.5) * 0.08,
        alpha: 0.35 + Math.random() * 0.45,
      });
    }
    if (this.particles.length > target) {
      this.particles.length = target;
    }
  }

  clearInteractionState(): void {
    this.activeGesturesByHand.clear();
    this.artifact.grabbedByTrackId = null;
    this.artifact.selected = false;
    this.artifact.vx = 0;
    this.artifact.vy = 0;
    this.initialTwoHandDist = null;
    this.initialTwoHandAngle = null;
  }

  resetArtifact(): void {
    this.artifact.x = 0;
    this.artifact.y = 0;
    this.artifact.scale = 1;
    this.artifact.rotationRad = 0;
    this.clearInteractionState();
  }

  handleGestureEvent(evt: GestureEventPayload): void {
    const key = `${evt.hand}`;
    let set = this.activeGesturesByHand.get(key);
    if (!set) {
      set = new Set();
      this.activeGesturesByHand.set(key, set);
    }

    if (evt.phase === 'START' || evt.phase === 'UPDATE') {
      set.add(evt.type);
    } else {
      set.delete(evt.type);
    }

    if (evt.type === 'PINCH' || evt.type === 'GRAB') {
      if (evt.phase === 'START' && evt.position) {
        const dist = Math.hypot(evt.position.x - this.artifact.x, evt.position.y - this.artifact.y);
        if (dist <= 0.32 * this.artifact.scale + 0.14) {
          this.artifact.selected = true;
          this.artifact.grabbedByTrackId = evt.trackId;
          this.artifact.vx = 0;
          this.artifact.vy = 0;
        }
      } else if (
        evt.phase === 'UPDATE' &&
        evt.position &&
        this.artifact.grabbedByTrackId &&
        this.artifact.grabbedByTrackId === evt.trackId
      ) {
        this.artifact.vx = (evt.position.x - this.artifact.x) * 8;
        this.artifact.vy = (evt.position.y - this.artifact.y) * 8;
        this.artifact.x = Math.max(-0.92, Math.min(0.92, evt.position.x));
        this.artifact.y = Math.max(-0.88, Math.min(0.88, evt.position.y));
      } else if (
        (evt.phase === 'END' || evt.phase === 'CANCEL') &&
        this.artifact.grabbedByTrackId === evt.trackId
      ) {
        this.artifact.grabbedByTrackId = null;
        if (evt.phase === 'CANCEL') {
          this.artifact.vx = 0;
          this.artifact.vy = 0;
          this.artifact.selected = false;
        }
      }
    }

    if (evt.type === 'TWO_HAND_SCALE') {
      if (evt.phase === 'START' && typeof evt.value === 'number' && evt.value > 0.02) {
        this.initialTwoHandDist = evt.value;
        this.initialTwoHandScale = this.artifact.scale;
        this.artifact.selected = true;
      } else if (evt.phase === 'UPDATE' && this.initialTwoHandDist && typeof evt.value === 'number') {
        const ratio = evt.value / this.initialTwoHandDist;
        this.artifact.scale = Math.max(0.45, Math.min(2.6, this.initialTwoHandScale * ratio));
      } else if (evt.phase === 'END' || evt.phase === 'CANCEL') {
        this.initialTwoHandDist = null;
      }
    }

    if (evt.type === 'TWO_HAND_ROTATE') {
      if (evt.phase === 'START' && typeof evt.value === 'number') {
        this.initialTwoHandAngle = evt.value;
        this.initialTwoHandRot = this.artifact.rotationRad;
      } else if (evt.phase === 'UPDATE' && this.initialTwoHandAngle !== null && typeof evt.value === 'number') {
        this.artifact.rotationRad = this.initialTwoHandRot + (evt.value - this.initialTwoHandAngle);
      } else if (evt.phase === 'END' || evt.phase === 'CANCEL') {
        this.initialTwoHandAngle = null;
      }
    }

    if (evt.type === 'SWIPE' && evt.phase === 'START' && evt.position && evt.vector) {
      this.swipeTrails.push({
        x: evt.position.x,
        y: evt.position.y,
        dx: evt.vector.x,
        dy: evt.vector.y,
        createdAtMs: performance.now(),
      });
    }
  }

  stepPhysics(dtSec: number, frame: NexusFrame | null): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    if (!this.artifact.grabbedByTrackId) {
      this.artifact.x += this.artifact.vx * dt;
      this.artifact.y += this.artifact.vy * dt;
      this.artifact.vx *= Math.pow(0.08, dt);
      this.artifact.vy *= Math.pow(0.08, dt);

      if (Math.abs(this.artifact.x) > 0.92) {
        this.artifact.x = Math.sign(this.artifact.x) * 0.92;
        this.artifact.vx *= -0.5;
      }
      if (Math.abs(this.artifact.y) > 0.88) {
        this.artifact.y = Math.sign(this.artifact.y) * 0.88;
        this.artifact.vy *= -0.5;
      }
    }

    if (!this.artifact.grabbedByTrackId && frame && frame.hands.list.length > 0) {
      let near = false;
      for (const h of frame.hands.list) {
        const d = Math.hypot(
          h.palmCenterInteraction.x - this.artifact.x,
          h.palmCenterInteraction.y - this.artifact.y
        );
        if (d < 0.34 * this.artifact.scale) near = true;
      }
      this.artifact.selected = near;
    }

    const hands = frame?.hands.list ?? [];
    for (const p of this.particles) {
      for (const h of hands) {
        const dx = p.x - h.palmCenterInteraction.x;
        const dy = p.y - h.palmCenterInteraction.y;
        const d2 = dx * dx + dy * dy + 0.004;
        if (d2 < 0.22) {
          const force = h.pinchStrength > 0.65 ? -0.32 : 0.24;
          p.vx += ((dx / Math.sqrt(d2)) * force + h.velocity.x * 0.08) * dt;
          p.vy += ((dy / Math.sqrt(d2)) * force + h.velocity.y * 0.08) * dt;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.25, dt);
      p.vy *= Math.pow(0.25, dt);

      if (p.x < -1) p.x = 1;
      if (p.x > 1) p.x = -1;
      if (p.y < -1) p.y = 1;
      if (p.y > 1) p.y = -1;
    }

    const now = performance.now();
    this.swipeTrails = this.swipeTrails.filter((t) => now - t.createdAtMs < 650);
  }

  render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    mode: LabViewMode,
    video: HTMLVideoElement | null,
    frame: NexusFrame | null,
    profile: PerformanceProfile
  ): void {
    this.resizeParticles(Math.min(profile.maxParticles, 600));

    ctx.fillStyle = '#080B10';
    ctx.fillRect(0, 0, width, height);

    const vw = frame?.hands.list[0]?.sourceImageWidth ?? video?.videoWidth ?? 640;
    const vh = frame?.hands.list[0]?.sourceImageHeight ?? video?.videoHeight ?? 360;
    const rect = computeFittedVideoRect(width, height, vw, vh);

    const showVideo =
      (mode === 'LIVE_CAMERA' || mode === 'HYBRID' || mode === 'DEVELOPER') &&
      video !== null &&
      video.readyState >= 2 &&
      video.videoWidth > 0;

    if (showVideo) {
      ctx.save();
      ctx.globalAlpha = mode === 'HYBRID' ? 0.55 : mode === 'DEVELOPER' ? 0.72 : 0.92;
      ctx.translate(rect.x + rect.w, rect.y);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, rect.w, rect.h);
      ctx.restore();
    } else {
      this.drawSpatialGrid(ctx, rect);
    }

    if (mode !== 'SKELETON') {
      for (const p of this.particles) {
        const px = rect.x + ((p.x + 1) / 2) * rect.w;
        const py = rect.y + ((1 - p.y) / 2) * rect.h;
        ctx.fillStyle = `rgba(0, 229, 255, ${p.alpha.toFixed(2)})`;
        ctx.fillRect(px - 1, py - 1, 2.2, 2.2);
      }
    }

    this.drawArtifact(ctx, rect);

    if (frame) {
      for (const hand of frame.hands.list) {
        this.drawHandOverlay(ctx, rect, hand, mode);
      }
      if (frame.hands.relation) {
        this.drawTwoHandFeedback(ctx, rect, frame);
      }
    }

    for (const trail of this.swipeTrails) {
      const alpha = Math.max(0, 1 - (performance.now() - trail.createdAtMs) / 650);
      const sx = rect.x + ((trail.x + 1) / 2) * rect.w;
      const sy = rect.y + ((1 - trail.y) / 2) * rect.h;
      ctx.save();
      ctx.strokeStyle = `rgba(139, 92, 246, ${alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + trail.dx * 35, sy - trail.dy * 35);
      ctx.stroke();
      ctx.restore();
    }

    if (frame?.tracking.isTestPlayback || mode === 'TEST_PLAYBACK') {
      ctx.save();
      ctx.fillStyle = 'rgba(139, 92, 246, 0.22)';
      ctx.strokeStyle = '#8B5CF6';
      ctx.lineWidth = 1;
      ctx.fillRect(rect.x + 14, rect.y + 14, 290, 28);
      ctx.strokeRect(rect.x + 14, rect.y + 14, 290, 28);
      ctx.fillStyle = '#E8F4FF';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText('TEST PLAYBACK — DADOS SINTÉTICOS', rect.x + 24, rect.y + 32);
      ctx.restore();
    }
  }

  private drawSpatialGrid(ctx: CanvasRenderingContext2D, rect: { x: number; y: number; w: number; h: number }): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.07)';
    ctx.lineWidth = 1;
    const step = 42;
    for (let x = rect.x; x <= rect.x + rect.w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, rect.y);
      ctx.lineTo(x, rect.y + rect.h);
      ctx.stroke();
    }
    for (let y = rect.y; y <= rect.y + rect.h; y += step) {
      ctx.beginPath();
      ctx.moveTo(rect.x, y);
      ctx.lineTo(rect.x + rect.w, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawArtifact(ctx: CanvasRenderingContext2D, rect: { x: number; y: number; w: number; h: number }): void {
    const cx = rect.x + ((this.artifact.x + 1) / 2) * rect.w;
    const cy = rect.y + ((1 - this.artifact.y) / 2) * rect.h;
    const radius = Math.min(rect.w, rect.h) * 0.095 * this.artifact.scale;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.artifact.rotationRad);

    if (this.artifact.selected || this.artifact.grabbedByTrackId) {
      ctx.strokeStyle = this.artifact.grabbedByTrackId ? '#00E5FF' : '#8B5CF6';
      ctx.lineWidth = this.artifact.grabbedByTrackId ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.28, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = this.artifact.grabbedByTrackId
      ? 'rgba(0, 229, 255, 0.24)'
      : 'rgba(21, 27, 38, 0.72)';
    ctx.strokeStyle = this.artifact.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(232, 244, 255, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(radius * 0.78, 0);
    ctx.stroke();

    ctx.fillStyle = '#E8F4FF';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      this.artifact.grabbedByTrackId ? 'GRABBED' : `SCALE ${this.artifact.scale.toFixed(2)}x`,
      0,
      radius + 16
    );
    ctx.restore();
  }

  private drawHandOverlay(
    ctx: CanvasRenderingContext2D,
    rect: { x: number; y: number; w: number; h: number },
    hand: HandState,
    mode: LabViewMode
  ): void {
    const lm = hand.landmarksDisplay;
    const accent = hand.handedness === 'right' ? '#00E5FF' : '#8B5CF6';
    const isExtrap = hand.provenance === 'extrapolated';

    const toPx = (idx: number) => ({
      x: rect.x + lm[idx * 3] * rect.w,
      y: rect.y + lm[idx * 3 + 1] * rect.h,
    });

    ctx.save();
    ctx.globalAlpha = isExtrap ? 0.45 : 1;

    ctx.strokeStyle = mode === 'GHOST_HAND' ? 'rgba(0, 229, 255, 0.85)' : accent;
    ctx.lineWidth = mode === 'GHOST_HAND' ? 3 : 2;
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = toPx(a);
      const pb = toPx(b);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    for (let i = 0; i < 21; i++) {
      const p = toPx(i);
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.fillStyle = isTip ? '#E8F4FF' : accent;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isTip ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const palmPx = {
      x: rect.x + hand.palmCenterDisplay.x * rect.w,
      y: rect.y + hand.palmCenterDisplay.y * rect.h,
    };
    ctx.strokeStyle = '#E8F4FF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(palmPx.x, palmPx.y, 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(palmPx.x, palmPx.y);
    ctx.lineTo(palmPx.x + hand.palmNormal.x * 32, palmPx.y + hand.palmNormal.y * 32);
    ctx.stroke();

    const gestures = this.activeGesturesByHand.get(hand.handedness);
    const thumbPx = toPx(4);
    const indexPx = toPx(8);

    ctx.strokeStyle = gestures?.has('PINCH') ? '#00E5FF' : 'rgba(232,244,255,0.28)';
    ctx.lineWidth = gestures?.has('PINCH') ? 2.5 : 1;
    ctx.beginPath();
    ctx.moveTo(thumbPx.x, thumbPx.y);
    ctx.lineTo(indexPx.x, indexPx.y);
    ctx.stroke();

    if (gestures?.has('PINCH')) {
      const mx = (thumbPx.x + indexPx.x) / 2;
      const my = (thumbPx.y + indexPx.y) / 2;
      ctx.strokeStyle = '#00E5FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 16, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (gestures?.has('GRAB')) {
      ctx.strokeStyle = '#8B5CF6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(palmPx.x, palmPx.y, 34, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (gestures?.has('OPEN_PALM')) {
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(palmPx.x, palmPx.y, 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (gestures?.has('POINT')) {
      ctx.fillStyle = '#00E5FF';
      ctx.beginPath();
      ctx.arc(indexPx.x, indexPx.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#E8F4FF';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(
      `${hand.handedness.toUpperCase()} [${hand.trackId.slice(-1)}] pinch:${hand.pinchRatioNormalized.toFixed(2)} q:${hand.trackingQuality.value.toFixed(2)}`,
      palmPx.x + 12,
      palmPx.y - 12
    );
    ctx.restore();
  }

  private drawTwoHandFeedback(
    ctx: CanvasRenderingContext2D,
    rect: { x: number; y: number; w: number; h: number },
    frame: NexusFrame
  ): void {
    const rel = frame.hands.relation;
    if (!rel || frame.hands.list.length < 2) return;
    const a = frame.hands.list[0].palmCenterDisplay;
    const b = frame.hands.list[1].palmCenterDisplay;
    const ax = rect.x + a.x * rect.w;
    const ay = rect.y + a.y * rect.h;
    const bx = rect.x + b.x * rect.w;
    const by = rect.y + b.y * rect.h;

    const bothGestures = this.activeGesturesByHand.get('both');
    const active = bothGestures?.has('TWO_HAND_SCALE') || bothGestures?.has('TWO_HAND_ROTATE');
    if (!active) return;

    ctx.save();
    ctx.strokeStyle = '#00E5FF';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);

    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    ctx.fillStyle = '#E8F4FF';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(
      `SCALE ${this.artifact.scale.toFixed(2)}x | ROT ${Math.round((this.artifact.rotationRad * 180) / Math.PI)}°`,
      mx - 65,
      my - 12
    );
    ctx.restore();
  }
}
