import type { ActionRegistry } from '@core/contracts';
import { sharedClock } from '@core/time/Clock';
import type {
  ParticleBehaviorMode,
  SpatialGeometryKind,
  SpatialMaterialPreset,
} from '../../spatial/types';
import type { SpatialEngineContext } from './contracts';

const GEOMETRIES = ['sphere', 'box', 'torus', 'icosahedron', 'octahedron', 'cylinder'] as const;
const MATERIALS = [
  'glass',
  'metal',
  'emissive',
  'wireframe',
  'obsidian-matte',
  'fresnel-energy',
] as const;
const BEHAVIORS = ['attract', 'repel', 'vortex', 'turbulence', 'orbital'] as const;
const FORCE_MODES = ['impulse', 'continuous'] as const;

export function registerRealSpatialActions(
  registry: ActionRegistry,
  moduleId: string,
  ctx: SpatialEngineContext,
  options: {
    isDisposed: () => boolean;
    onResetScene: () => void;
  }
): void {
  const guardActive = () => {
    if (options.isDisposed() || !ctx.physics.isReady()) {
      return { ok: false, message: 'Motor espacial inativo ou já descartado.' };
    }
    return null;
  };

  registry.register({
    name: 'spawnObject',
    moduleId,
    description: 'Cria um objeto tridimensional com corpo rígido real no SceneManager e PhysicsWorld.',
    parameters: {
      geometry: { type: 'enum', description: 'Geometria 3D', required: true, enumValues: GEOMETRIES },
      material: { type: 'enum', description: 'Preset de material', required: false, enumValues: MATERIALS },
      color: { type: 'color', description: 'Cor hexadecimal (#RRGGBB)', required: false },
      scale: { type: 'number', description: 'Escala uniforme [0.35..2.6]', required: false, min: 0.35, max: 2.6 },
      x: { type: 'number', description: 'Posição X (m)', required: false, min: -4.8, max: 4.8 },
      y: { type: 'number', description: 'Posição Y (m)', required: false, min: 0.6, max: 5.8 },
      z: { type: 'number', description: 'Posição Z (m)', required: false, min: -3.8, max: 3.8 },
      mass: { type: 'number', description: 'Massa (kg)', required: false, min: 0.2, max: 40 },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const obj = ctx.sceneManager.spawnObject({
        geometry: args.geometry as SpatialGeometryKind,
        material: (args.material as SpatialMaterialPreset | undefined) ?? 'glass',
        color: (args.color as string | undefined) ?? '#00E5FF',
        scale: (args.scale as number | undefined) ?? 1.0,
        position: {
          x: (args.x as number | undefined) ?? 0,
          y: (args.y as number | undefined) ?? 3.2,
          z: (args.z as number | undefined) ?? 0,
        },
        bodyKind: 'dynamic',
        mass: (args.mass as number | undefined) ?? 1.5,
      });
      return { ok: true, message: `Objeto ${obj.id} criado.`, data: { objectId: obj.id } };
    },
  });

  registry.register({
    name: 'removeObject',
    moduleId,
    description: 'Remove um objeto 3D, cancela sessões ativas e libera recursos WebGL/Rapier.',
    parameters: {
      objectId: { type: 'objectId', description: 'ID do objeto', required: true },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const id = args.objectId as string;
      const removed = ctx.sceneManager.removeObject(id);
      if (removed && ctx.selection.getSelectedId() === id) ctx.selection.select(null);
      return {
        ok: removed,
        message: removed ? `Objeto ${id} removido.` : `Objeto não encontrado: ${id}`,
      };
    },
  });

  registry.register({
    name: 'setMaterial',
    moduleId,
    description: 'Altera o material de um objeto 3D existente.',
    parameters: {
      objectId: { type: 'objectId', description: 'ID do objeto', required: true },
      material: { type: 'enum', description: 'Preset de material', required: true, enumValues: MATERIALS },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const ok = ctx.sceneManager.setObjectMaterial(
        args.objectId as string,
        args.material as SpatialMaterialPreset
      );
      return { ok, message: ok ? 'Material atualizado.' : 'Objeto não encontrado.' };
    },
  });

  registry.register({
    name: 'setObjectColor',
    moduleId,
    description: 'Altera a cor hexadecimal de um objeto 3D.',
    parameters: {
      objectId: { type: 'objectId', description: 'ID do objeto', required: true },
      color: { type: 'color', description: 'Cor hexadecimal', required: true },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const ok = ctx.sceneManager.setObjectColor(args.objectId as string, args.color as string);
      return { ok, message: ok ? 'Cor atualizada.' : 'Objeto não encontrado.' };
    },
  });

  registry.register({
    name: 'setObjectScale',
    moduleId,
    description: 'Altera a escala de um objeto 3D e atualiza seu colisor físico.',
    parameters: {
      objectId: { type: 'objectId', description: 'ID do objeto', required: true },
      scale: { type: 'number', description: 'Escala [0.35..2.6]', required: true, min: 0.35, max: 2.6 },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const id = args.objectId as string;
      if (ctx.transform.arbitrator.isObjectLocked(id)) {
        return { ok: false, message: `Objeto ${id} está bloqueado por uma transformação ativa.` };
      }
      const ok = ctx.sceneManager.setObjectScale(id, args.scale as number, true);
      return { ok, message: ok ? 'Escala atualizada.' : 'Objeto não encontrado.' };
    },
  });

  registry.register({
    name: 'setGravity',
    moduleId,
    description: 'Define o vetor de aceleração gravitacional (m/s²).',
    parameters: {
      x: { type: 'number', description: 'Componente X (m/s²)', required: false, min: -25, max: 25 },
      y: { type: 'number', description: 'Componente Y (m/s²)', required: true, min: -25, max: 25 },
      z: { type: 'number', description: 'Componente Z (m/s²)', required: false, min: -25, max: 25 },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      ctx.physics.setGravity({
        x: (args.x as number | undefined) ?? 0,
        y: args.y as number,
        z: (args.z as number | undefined) ?? 0,
      });
      return { ok: true, message: `Gravidade definida para y=${args.y} m/s².` };
    },
  });

  registry.register({
    name: 'setLightColor',
    moduleId,
    description: 'Altera a cor da iluminação principal da cena.',
    parameters: {
      color: { type: 'color', description: 'Cor hexadecimal', required: true },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      ctx.sceneManager.lighting.setKeyLightColor(args.color as string);
      return { ok: true, message: `Luz principal alterada para ${args.color}.` };
    },
  });

  registry.register({
    name: 'spawnParticles',
    moduleId,
    description: 'Emite pulso de partículas respeitando o limite do PerformanceProfile.',
    parameters: {
      count: { type: 'number', description: 'Quantidade de partículas', required: false, min: 20, max: 2000 },
      color: { type: 'color', description: 'Cor hexadecimal', required: false },
      x: { type: 'number', description: 'Centro X', required: false, min: -4.5, max: 4.5 },
      y: { type: 'number', description: 'Centro Y', required: false, min: 0.5, max: 5.5 },
      z: { type: 'number', description: 'Centro Z', required: false, min: -3.5, max: 3.5 },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const cap = ctx.core.getPerformanceProfile().maxParticles;
      const count = Math.min(cap, (args.count as number | undefined) ?? 250);
      ctx.particles.setVisible(true);
      ctx.particles.spawnBurst(
        {
          x: (args.x as number | undefined) ?? 0,
          y: (args.y as number | undefined) ?? 2.4,
          z: (args.z as number | undefined) ?? 0,
        },
        count,
        args.color as string | undefined
      );
      return { ok: true, message: `${count} partículas emitidas.` };
    },
  });

  registry.register({
    name: 'setParticleBehavior',
    moduleId,
    description: 'Define o modo comportamental do campo de partículas.',
    parameters: {
      behavior: { type: 'enum', description: 'Comportamento', required: true, enumValues: BEHAVIORS },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      ctx.particles.setBehavior(args.behavior as ParticleBehaviorMode);
      return { ok: true, message: `Comportamento de partículas: ${args.behavior}.` };
    },
  });

  registry.register({
    name: 'applyForce',
    moduleId,
    description:
      'Aplica impulso instantâneo (mode="impulse", em N·s) OU força contínua (mode="continuous", em N integrada no fixed timestep durante durationMs).',
    parameters: {
      objectId: { type: 'objectId', description: 'ID do objeto alvo', required: true },
      mode: {
        type: 'enum',
        description: 'impulse (N·s) ou continuous (N)',
        required: false,
        enumValues: FORCE_MODES,
      },
      fx: { type: 'number', description: 'Componente X', required: true, min: -40, max: 40 },
      fy: { type: 'number', description: 'Componente Y', required: true, min: -40, max: 40 },
      fz: { type: 'number', description: 'Componente Z', required: true, min: -40, max: 40 },
      durationMs: {
        type: 'number',
        description: 'Duração (ms) para mode="continuous"',
        required: false,
        min: 50,
        max: 5000,
      },
    },
    execute: (args) => {
      const blocked = guardActive();
      if (blocked) return blocked;
      const id = args.objectId as string;
      if (!ctx.sceneManager.registry.get(id)) {
        return { ok: false, message: `Objeto não encontrado: ${id}` };
      }
      if (ctx.transform.arbitrator.isObjectLocked(id)) {
        return { ok: false, message: `Objeto ${id} bloqueado por transformação ativa.` };
      }
      const mode = (args.mode as 'impulse' | 'continuous' | undefined) ?? 'impulse';
      const vec = { x: args.fx as number, y: args.fy as number, z: args.fz as number };

      if (mode === 'continuous') {
        const dur = (args.durationMs as number | undefined) ?? 600;
        ctx.physics.forceFields.upsertField({
          id: `action-force-${id}`,
          kind: 'directional-body',
          targetBodyId: id,
          forceVec: vec,
          expiresAtEpochMs: sharedClock.nowEpochMs() + dur,
        });
        return { ok: true, message: `Força contínua aplicada a ${id} por ${dur}ms.` };
      }

      const applied = ctx.physics.applyImpulse(id, vec);
      return {
        ok: applied,
        message: applied ? `Impulso instantâneo aplicado a ${id}.` : 'Corpo não dinâmico.',
      };
    },
  });

  registry.register({
    name: 'resetScene',
    moduleId,
    description: 'Cancela sessões ativas e restaura a experiência atual ao estado inicial.',
    parameters: {},
    execute: () => {
      const blocked = guardActive();
      if (blocked) return blocked;
      options.onResetScene();
      return { ok: true, message: 'Cena restaurada.' };
    },
  });
}
