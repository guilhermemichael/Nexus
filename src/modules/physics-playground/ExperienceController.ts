import type { GestureEventPayload, NexusFrame } from '@core/contracts';
import type {
  PlaygroundExperienceId,
  SpatialEngineContext,
  SpatialExperience,
} from './contracts';

export class ExperienceRegistry {
  private readonly experiences = new Map<PlaygroundExperienceId, SpatialExperience>();

  register(exp: SpatialExperience): void {
    this.experiences.set(exp.id, exp);
  }

  get(id: PlaygroundExperienceId): SpatialExperience | null {
    return this.experiences.get(id) ?? null;
  }

  list(): readonly SpatialExperience[] {
    return Array.from(this.experiences.values());
  }
}

export class ExperienceController {
  readonly registry = new ExperienceRegistry();
  private activeId: PlaygroundExperienceId | null = null;
  private switching = false;

  constructor(private readonly ctx: SpatialEngineContext) {}

  getActiveId(): PlaygroundExperienceId | null {
    return this.activeId;
  }

  getActive(): SpatialExperience | null {
    return this.activeId ? this.registry.get(this.activeId) : null;
  }

  async switchTo(id: PlaygroundExperienceId): Promise<void> {
    if (this.switching) throw new Error('Troca de experiência concorrente bloqueada.');
    if (this.activeId === id) return;
    const next = this.registry.get(id);
    if (!next) throw new Error(`Experiência não registrada: ${id}`);

    this.switching = true;
    try {
      this.ctx.transform.cancelAllSessions('experience-switch');
      this.ctx.physics.forceFields.clear();
      this.ctx.selection.select(null);
      this.ctx.audio.procedural.stopEnergyHum();

      const prev = this.getActive();
      if (prev) {
        await prev.deactivate(this.ctx);
      }

      if (next.getState() === 'idle') {
        await next.initialize(this.ctx);
      }
      await next.activate(this.ctx);
      this.activeId = id;
    } finally {
      this.switching = false;
    }
  }

  update(dtSec: number, frame: NexusFrame | null): void {
    this.getActive()?.update(dtSec, frame, this.ctx);
  }

  handleGesture(evt: GestureEventPayload): void {
    this.getActive()?.onGestureEvent(evt, this.ctx);
  }

  resetActive(): void {
    this.ctx.transform.cancelAllSessions('scene-reset');
    this.ctx.physics.forceFields.clear();
    this.getActive()?.reset(this.ctx);
  }

  async deactivateActive(): Promise<void> {
    this.ctx.transform.cancelAllSessions('experience-switch');
    this.ctx.physics.forceFields.clear();
    this.ctx.selection.select(null);
    this.ctx.audio.procedural.stopEnergyHum();
    const prev = this.getActive();
    if (prev) {
      await prev.deactivate(this.ctx);
    }
    this.activeId = null;
  }

  disposeAll(): void {
    this.ctx.transform.cancelAllSessions('module-dispose');
    this.ctx.physics.forceFields.clear();
    this.ctx.audio.procedural.stopEnergyHum();
    for (const exp of this.registry.list()) {
      try {
        exp.dispose(this.ctx);
      } catch {
        // garante descarte completo
      }
    }
    this.activeId = null;
  }
}
