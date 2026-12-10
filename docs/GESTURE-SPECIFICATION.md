# GESTURE-SPECIFICATION — Máquina de Estados e Arbitragem

## 1. Ciclo de Estados (FSM)

```text
IDLE ──(score >= activationThreshold && canInitiate)──► CANDIDATE
CANDIDATE ──(mantido >= minActivationMs)──────────────► ACTIVE   [emite START]
CANDIDATE ──(score < deactivationThreshold || inválido)► IDLE
ACTIVE ──(score >= deactivationThreshold)─────────────► ACTIVE   [emite UPDATE]
ACTIVE ──(score < deactivationThreshold)──────────────► COOLDOWN [emite END]
ACTIVE ──(tracking perdido / preempt / watchdog)──────► IDLE     [emite CANCEL]
COOLDOWN ──(tempo >= cooldownMs)──────────────────────► IDLE
```

## 2. Regras Anti-Falso Positivo

- **Histerese:** `deactivationThreshold < activationThreshold` evita tremor de borda (flickering) ao segurar objetos.
- **Bloqueio de extrapolação:** quando `hand.provenance === 'extrapolated'`, `canInitiate = false`. Dados extrapolados podem manter brevemente um gesto já ativo, mas **jamais iniciam** um novo gesto.
- **Timeline determinística:** transições usam `frame.temporal.inferenceEndEpochMs` para manter consistência entre tempo real, playback e testes unitários.
- **Watchdog independente:** `InteractionEngine.checkWatchdog(nowEpochMs)` roda no loop de renderização (60 Hz). Se nenhum frame novo chegar após `watchdogTimeoutMs` (padrão 450 ms), todos os gestos ativos recebem `CANCEL` com `reason: 'watchdog-timeout'`, impedindo objetos permanentemente presos.

## 3. Catálogo de Gestos (v0.1)

| Gesto | Prioridade | Ativação / Desativação | Debounce / Cooldown | Sinal base |
| --- | --- | --- | --- | --- |
| `TWO_HAND_SCALE` | 100 | 0.72 / 0.45 | 70 ms / 140 ms | `min(pinchL, pinchR)` + distância entre palmas |
| `TWO_HAND_ROTATE` | 95 | 0.72 / 0.45 | 70 ms / 140 ms | `min(pinchL, pinchR)` + ângulo entre palmas |
| `PINCH` | 80 | 0.72 / 0.48 | 55 ms / 110 ms | `pinchStrength` normalizado pela escala da palma |
| `GRAB` | 70 | 0.78 / 0.52 | 85 ms / 140 ms | média da flexão dos 4 dedos (`index..pinky`) |
| `RELEASE` | 65 | 0.75 / 0.45 | 40 ms / 250 ms | transição de `PINCH`/`GRAB` para `openness > 0.75` |
| `SWIPE` | 60 | 1.80 / 0.70 | 35 ms / 420 ms | módulo da velocidade linear da palma |
| `POINT` | 50 | 0.75 / 0.50 | 75 ms / 90 ms | indicador estendido + demais dedos flexionados |
| `OPEN_PALM` | 40 | 0.78 / 0.55 | 80 ms / 100 ms | `openness` da mão |

## 4. Arbitragem de Conflitos

- Gestos bimanuais ativos (`TWO_HAND_SCALE` / `TWO_HAND_ROTATE`) preemptam `PINCH`, `GRAB` e `POINT` unimanuais (`reason: 'preempted'`).
- Na mesma mão, `PINCH`, `GRAB`, `POINT` e `OPEN_PALM` formam grupo mutuamente exclusivo resolvido por ordem decrescente de `priority`.
