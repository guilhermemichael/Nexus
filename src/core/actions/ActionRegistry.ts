import type {
  ActionAuditEntry,
  ActionDefinition,
  ActionExecutionResult,
  ActionRegistry as IActionRegistry,
} from '../contracts';
import { sharedClock } from '../time/Clock';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const OBJECT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export class ActionRegistry implements IActionRegistry {
  private readonly definitions = new Map<string, ActionDefinition>();
  private readonly auditLog: ActionAuditEntry[] = [];
  private readonly executionTimestamps: number[] = [];
  private readonly maxAuditEntries = 100;
  private readonly maxExecutionsPer10s: number;
  private readonly onExecuted?: (entry: ActionAuditEntry) => void;

  constructor(options?: {
    onExecuted?: (entry: ActionAuditEntry) => void;
    maxExecutionsPer10s?: number;
  }) {
    this.onExecuted = options?.onExecuted;
    this.maxExecutionsPer10s = options?.maxExecutionsPer10s ?? 30;
  }

  register<TArgs extends Record<string, unknown>>(definition: ActionDefinition<TArgs>): void {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(definition.name)) {
      throw new Error(`Nome de ação inválido: "${definition.name}"`);
    }
    if (this.definitions.has(definition.name)) {
      throw new Error(`Ação duplicada já registrada: "${definition.name}"`);
    }
    const safeParams = Object.create(null) as Record<string, ActionDefinition['parameters'][string]>;
    for (const [k, v] of Object.entries(definition.parameters)) {
      if (FORBIDDEN_KEYS.has(k)) {
        throw new Error(`Nome de parâmetro proibido: "${k}"`);
      }
      safeParams[k] = { ...v };
    }
    this.definitions.set(definition.name, {
      ...(definition as ActionDefinition),
      parameters: safeParams,
    });
  }

  unregister(name: string): void {
    this.definitions.delete(name);
  }

  unregisterByModule(moduleId: string): void {
    for (const [name, def] of this.definitions.entries()) {
      if (def.moduleId === moduleId) {
        this.definitions.delete(name);
      }
    }
  }

  listDefinitions(activeModuleId?: string | null): readonly Omit<ActionDefinition, 'execute'>[] {
    const out: Omit<ActionDefinition, 'execute'>[] = [];
    for (const def of this.definitions.values()) {
      if (def.moduleId && activeModuleId && def.moduleId !== activeModuleId) continue;
      out.push({
        name: def.name,
        moduleId: def.moduleId,
        description: def.description,
        timeoutMs: def.timeoutMs,
        parameters: def.parameters,
      });
    }
    return out;
  }

  validateArgs(
    name: string,
    rawArgs: unknown
  ): { valid: boolean; errors: string[]; sanitized: Record<string, unknown> } {
    const def = this.definitions.get(name);
    const sanitized = Object.create(null) as Record<string, unknown>;
    if (!def) {
      return { valid: false, errors: [`Ferramenta não registrada: "${name}"`], sanitized };
    }
    if (!isPlainRecord(rawArgs)) {
      return { valid: false, errors: ['Argumentos devem ser um objeto simples válido.'], sanitized };
    }

    const errors: string[] = [];

    for (const key of Object.keys(rawArgs)) {
      if (FORBIDDEN_KEYS.has(key) || !Object.hasOwn(def.parameters, key)) {
        errors.push(`Parâmetro desconhecido ou proibido: "${key}"`);
      }
    }

    for (const paramName of Object.keys(def.parameters)) {
      const schema = def.parameters[paramName];
      const hasValue = Object.hasOwn(rawArgs, paramName);
      const value = hasValue ? rawArgs[paramName] : undefined;

      if (value === undefined || value === null) {
        if (schema.required) errors.push(`Parâmetro obrigatório ausente: "${paramName}"`);
        continue;
      }

      switch (schema.type) {
        case 'string': {
          if (typeof value !== 'string') {
            errors.push(`"${paramName}" deve ser string.`);
          } else {
            const trimmed = value.trim();
            const maxLen = schema.maxLength ?? 128;
            if (trimmed.length > maxLen) {
              errors.push(`"${paramName}" excede limite de ${maxLen} caracteres.`);
            } else {
              sanitized[paramName] = trimmed;
            }
          }
          break;
        }
        case 'color': {
          if (typeof value !== 'string' || !HEX_COLOR_RE.test(value.trim())) {
            errors.push(`"${paramName}" deve ser cor hexadecimal válida (#RGB ou #RRGGBB).`);
          } else {
            sanitized[paramName] = value.trim().toUpperCase();
          }
          break;
        }
        case 'objectId': {
          if (typeof value !== 'string' || !OBJECT_ID_RE.test(value.trim())) {
            errors.push(`"${paramName}" deve ser um identificador de objeto válido.`);
          } else {
            sanitized[paramName] = value.trim();
          }
          break;
        }
        case 'boolean': {
          if (typeof value !== 'boolean') errors.push(`"${paramName}" deve ser boolean.`);
          else sanitized[paramName] = value;
          break;
        }
        case 'number': {
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            errors.push(`"${paramName}" deve ser número finito.`);
          } else if (schema.min !== undefined && value < schema.min) {
            errors.push(`"${paramName}" (${value}) < mínimo (${schema.min}).`);
          } else if (schema.max !== undefined && value > schema.max) {
            errors.push(`"${paramName}" (${value}) > máximo (${schema.max}).`);
          } else {
            sanitized[paramName] = value;
          }
          break;
        }
        case 'enum': {
          if (typeof value !== 'string' || !schema.enumValues?.includes(value)) {
            errors.push(`"${paramName}" deve ser um de: [${schema.enumValues?.join(', ') ?? ''}]`);
          } else {
            sanitized[paramName] = value;
          }
          break;
        }
      }
    }

    return { valid: errors.length === 0, errors, sanitized };
  }

  async execute(
    name: string,
    rawArgs: unknown,
    source: ActionAuditEntry['source'],
    context?: { activeModuleId?: string | null }
  ): Promise<ActionExecutionResult> {
    const now = sharedClock.nowEpochMs();
    const def = this.definitions.get(name);

    while (this.executionTimestamps.length > 0 && now - this.executionTimestamps[0] > 10_000) {
      this.executionTimestamps.shift();
    }

    let result: ActionExecutionResult;
    const validation = this.validateArgs(name, rawArgs);

    if (this.executionTimestamps.length >= this.maxExecutionsPer10s) {
      result = { ok: false, message: 'Limite de taxa de execução de ações atingido.' };
    } else if (def?.moduleId && context?.activeModuleId && def.moduleId !== context.activeModuleId) {
      result = {
        ok: false,
        message: `Ação "${name}" pertence ao módulo "${def.moduleId}", não autorizada em "${context.activeModuleId}".`,
      };
    } else if (!validation.valid || !def) {
      result = {
        ok: false,
        message: `Validação falhou para "${name}": ${validation.errors.join(' ')}`,
      };
    } else {
      this.executionTimestamps.push(now);
      const timeoutMs = def.timeoutMs ?? 5000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        result = await Promise.race([
          Promise.resolve(def.execute(validation.sanitized)),
          new Promise<ActionExecutionResult>((resolve) => {
            timer = setTimeout(
              () => resolve({ ok: false, message: `Timeout (${timeoutMs}ms) ao executar "${name}".` }),
              timeoutMs
            );
          }),
        ]);
      } catch (err) {
        result = {
          ok: false,
          message: `Erro ao executar "${name}": ${err instanceof Error ? err.message : String(err)}`,
        };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }

    const entry: ActionAuditEntry = {
      id: `${Math.floor(now)}-${Math.random().toString(36).slice(2, 7)}`,
      timestampEpochMs: now,
      source,
      actionName: name,
      moduleId: def?.moduleId ?? null,
      args: validation.valid ? { ...validation.sanitized } : {},
      result,
    };

    this.auditLog.push(entry);
    if (this.auditLog.length > this.maxAuditEntries) this.auditLog.shift();
    this.onExecuted?.(entry);
    return result;
  }

  getAuditLog(): readonly ActionAuditEntry[] {
    return [...this.auditLog];
  }
}
