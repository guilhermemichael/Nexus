/**
 * Relógio compartilhado entre Main Thread e Web Workers.
 * performance.now() é relativo à criação de cada contexto (window vs worker) e NÃO
 * deve ser comparado entre threads sem ancoragem em performance.timeOrigin.
 */
export interface StageTimestamps {
  /** Instante em que o navegador disponibilizou o frame de vídeo (epoch ms). NÃO é a captura física no CMOS. */
  readonly browserFrameAcquiredEpochMs: number;
  readonly inferenceStartEpochMs: number;
  readonly inferenceEndEpochMs: number;
  readonly fusionCompleteEpochMs: number;
}

export class SharedClock {
  private lastEpochMs = 0;

  /** Retorna timestamp monotônico em milissegundos ancorado em timeOrigin (comparável entre threads). */
  nowEpochMs(): number {
    const raw =
      typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number'
        ? performance.timeOrigin + performance.now()
        : Date.now();
    if (!Number.isFinite(raw)) {
      return this.lastEpochMs;
    }
    if (raw < this.lastEpochMs) {
      return this.lastEpochMs;
    }
    this.lastEpochMs = raw;
    return raw;
  }

  /** Converte um timestamp local performance.now() do contexto atual para epoch compartilhado. */
  localPerfToEpochMs(localPerfNowMs: number): number {
    if (!Number.isFinite(localPerfNowMs)) return this.nowEpochMs();
    const origin =
      typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number'
        ? performance.timeOrigin
        : Date.now() - localPerfNowMs;
    return origin + localPerfNowMs;
  }
}

export const sharedClock = new SharedClock();
