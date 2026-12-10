# HUMAN-VALIDATION-REPORT — Registro Oficial de Validação Humana (Categoria D)

> **Metodologia:** testes unitários (Cat. A), de integração (Cat. B) e *Test Playback* sintético (Cat. C) **nunca** substituem validação física com webcam real e movimentos humanos (Cat. D). Este documento registra estritamente o que foi efetivamente confirmado pelo usuário com hardware físico.

## Resumo Atual (2026-12-10)

- **Checkpoint de referência:** `veritas-h01-checkpoint` (branch `fix/operation-veritas`, commit `be9c9d5`)
- **Hardware de referência:** Intel Core i5-1335U, Intel Iris Xe Graphics, ~8 GB RAM, Windows 11, Chromium, webcam convencional.
- **Resultado confirmado:** o usuário abriu a aplicação localmente em `http://localhost:5173/`, ativou a webcam física e confirmou presencialmente que **o sistema identifica sua mão real ao vivo** (após a correção do `importScripts()` em Module Worker e hospedagem local de WASM + `hand_landmarker.task`).

## Matriz de Testes Humanos (H01–H20)

| Código | Teste | Status Real (Cat. D) | Observações |
| --- | --- | --- | --- |
| **H01** | Camera Initialization & Live Inference | **CONFIRMADO (Presencial)** | Webcam física inicializada + inferência real ativa no localhost |
| **H02** | Single Hand Detection (21 landmarks) | **CONFIRMADO (Presencial)** | Usuário confirmou detecção real da mão física |
| **H03** | Two Hand Detection (42 landmarks) | **PENDENTE** | A validar na sessão guiada |
| **H04** | Spatial Coverage | **PENDENTE** | A validar na sessão guiada |
| **H05** | Distance Variation | **PENDENTE** | A validar na sessão guiada |
| **H06** | Handedness & Mirroring | **PENDENTE** | A validar na sessão guiada |
| **H07** | Pinch (Histerese) | **PENDENTE** | A validar em Telekinesis / Perception Lab |
| **H08** | Point (Spatial Cursor) | **PENDENTE** | A validar em Telekinesis / Perception Lab |
| **H09** | Open Palm | **PENDENTE** | A validar em Telekinesis / Genesis Field |
| **H10** | Grab & Release | **PENDENTE** | A validar em Telekinesis |
| **H11** | Swipe | **PENDENTE** | A validar em Telekinesis / Genesis Field |
| **H12** | Two-Hand Scale | **PENDENTE** | A validar em Telekinesis / Genesis Field |
| **H13** | Two-Hand Rotation | **PENDENTE** | A validar em Telekinesis / Genesis Field |
| **H14** | Tracking Loss & Recovery | **PENDENTE** | A validar em Telekinesis / Perception Lab |
| **H15** | Object Manipulation / Telekinesis | **PENDENTE** | Próxima validação prioritária (TRANSCENDENCE 01) |
| **H16** | Particle Field | **PENDENTE** | A validar |
| **H17** | Energy Sphere / Genesis Field | **PENDENTE** | Próxima validação prioritária (TRANSCENDENCE 01) |
| **H18** | Gravity Laboratory | **PENDENTE** | A validar |
| **H19** | Orbital System | **PENDENTE** | A validar |
| **H20** | Session Stability (Contínua) | **PENDENTE** | A validar em localhost e Vercel HTTPS |
