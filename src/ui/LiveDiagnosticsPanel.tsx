import React, { useState } from 'react';
import type {
  LiveDiagnosticsSnapshot,
  PipelineStageStatus,
} from '@core/diagnostics/LiveDiagnostics';
import type {
  CalibrationProfileId,
  HumanCalibrationSettings,
} from '@core/calibration/HumanCalibration';
import type { NexusSessionController } from './NexusSessionController';

function statusBadgeClass(status: PipelineStageStatus): string {
  switch (status) {
    case 'PROCESSING':
      return 'stage-processing';
    case 'READY':
      return 'stage-ready';
    case 'INITIALIZING':
      return 'stage-init';
    case 'DEGRADED':
    case 'STALE':
      return 'stage-warn';
    case 'ERROR':
      return 'stage-error';
    case 'OFFLINE':
    default:
      return 'stage-offline';
  }
}

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface LiveDiagnosticsPanelProps {
  session: NexusSessionController;
  diagnostics: LiveDiagnosticsSnapshot;
}

export const LiveDiagnosticsPanel: React.FC<LiveDiagnosticsPanelProps> = ({
  session,
  diagnostics,
}) => {
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [runtimeTestFeedback, setRuntimeTestFeedback] = useState<string | null>(null);
  const [testingRuntime, setTestingRuntime] = useState(false);
  const [calibSettings, setCalibSettings] = useState<HumanCalibrationSettings>(
    session.calibration.getSettings()
  );

  const workerDiag = session.getWorkerDiagnostics();
  const sensorStatus = session.getSensorStatus();
  const telemetry = session.core.telemetry.getSnapshot();

  const handleExport = (format: 'json' | 'csv' | 'md' | 'copy-md') => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    if (format === 'json') {
      downloadText(
        `nexus-diagnostics-${stamp}.json`,
        session.diagnostics.exportJSON(diagnostics),
        'application/json'
      );
      setExportFeedback('JSON exportado.');
    } else if (format === 'csv') {
      downloadText(
        `nexus-diagnostics-${stamp}.csv`,
        session.diagnostics.exportCSV(),
        'text/csv'
      );
      setExportFeedback('CSV exportado.');
    } else if (format === 'md') {
      downloadText(
        `nexus-diagnostics-${stamp}.md`,
        session.diagnostics.exportMarkdownReport(diagnostics),
        'text/markdown'
      );
      setExportFeedback('Relatório .md exportado.');
    } else if (format === 'copy-md') {
      const md = session.diagnostics.exportMarkdownReport(diagnostics);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(md);
        setExportFeedback('Relatório copiado para a área de transferência.');
      } else {
        setExportFeedback('Clipboard indisponível; use o botão .MD.');
      }
    }
  };

  const handleSelectProfile = (id: CalibrationProfileId) => {
    setCalibSettings(session.selectCalibrationProfile(id));
  };

  const handleUpdateCalib = (partial: Partial<HumanCalibrationSettings>) => {
    setCalibSettings(session.updateCalibration(partial));
  };

  const fmtStat = (v: number | null, suffix = '') => (v === null ? 'N/A' : `${v}${suffix}`);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Erro explícito de etapa, nunca silencioso */}
      {diagnostics.activeErrorStage && (
        <div className="nexus-error-card">
          <div className="nexus-kv">
            <strong style={{ color: '#fda4af' }}>
              ERRO NA ETAPA: {diagnostics.activeErrorStage.label}
            </strong>
            <span className="nexus-pill stage-error">
              {diagnostics.activeErrorStage.errorCode ?? 'ERROR'}
            </span>
          </div>
          <div className="nexus-mono" style={{ color: '#ffe4e6' }}>
            {diagnostics.activeErrorStage.detail}
          </div>
          {diagnostics.activeErrorStage.possibleCause && (
            <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
              Causa: {diagnostics.activeErrorStage.possibleCause}
            </div>
          )}
          {diagnostics.activeErrorStage.recommendedAction && (
            <div className="nexus-mono" style={{ color: 'var(--nexus-cyan)' }}>
              Ação: {diagnostics.activeErrorStage.recommendedAction}
            </div>
          )}
          <button
            className="nexus-btn primary"
            onClick={() => void session.reinitializePipeline()}
          >
            Reinicializar Pipeline (Câmera + Worker)
          </button>
        </div>
      )}

      {/* Pipeline Visual de 9 Etapas em Tempo Real */}
      <div className="nexus-section">
        <div className="nexus-kv">
          <div className="nexus-section-title">Pipeline em Tempo Real (9 Etapas)</div>
          <span className={`nexus-pill ${statusBadgeClass(diagnostics.overallStatus)}`}>
            {diagnostics.overallStatus}
          </span>
        </div>
        <div className="nexus-pipeline-list">
          {diagnostics.stages.map((st) => (
            <div className="nexus-pipeline-row" key={st.id}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span className="nexus-mono" style={{ color: 'var(--nexus-ice)', fontWeight: 600 }}>
                  {st.label}
                </span>
                <span
                  className="nexus-mono"
                  style={{ color: 'var(--nexus-muted)', fontSize: 10, wordBreak: 'break-word' }}
                >
                  {st.detail}
                </span>
              </div>
              <span className={`nexus-pill ${statusBadgeClass(st.status)}`}>{st.status}</span>
            </div>
          ))}
        </div>
      </div>

      {/* NEXUS LIVE DIAGNOSTICS — 6 domínios + estatísticas */}
      <div className="nexus-section">
        <div className="nexus-section-title">NEXUS Live Diagnostics (Real)</div>
        <div className="nexus-kv">
          <span>Fonte Ativa</span>
          <strong
            style={{
              color:
                diagnostics.sourceDisplayLabel === 'LIVE WEBCAM'
                  ? 'var(--nexus-cyan)'
                  : diagnostics.sourceDisplayLabel === 'TEST PLAYBACK'
                    ? 'var(--nexus-violet)'
                    : undefined,
            }}
          >
            {diagnostics.sourceDisplayLabel}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Camera / Permissão</span>
          <strong>
            {sensorStatus.cameraActive ? 'ACTIVE' : sensorStatus.cameraPhase} /{' '}
            {sensorStatus.cameraPermission}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>MediaPipe / Delegate</span>
          <strong>
            v{workerDiag.runtimeVersion} ({workerDiag.delegateUsed ?? 'N/A'} / req:{' '}
            {workerDiag.delegateRequested ?? 'N/A'})
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Worker Gen / Rec / Proc / Drop</span>
          <strong>
            #{workerDiag.generation} / {workerDiag.framesReceived} / {workerDiag.framesProcessed} /{' '}
            {workerDiag.framesDropped}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Mãos / Landmarks</span>
          <strong>
            {telemetry.handsDetected} / {telemetry.landmarksCount}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Render FPS (méd / p95)</span>
          <strong>
            {fmtStat(diagnostics.stats.renderFps.mean)} / {fmtStat(diagnostics.stats.renderFps.p95)}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Inference FPS (méd / p95)</span>
          <strong>
            {fmtStat(diagnostics.stats.inferenceFps.mean)} /{' '}
            {fmtStat(diagnostics.stats.inferenceFps.p95)}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Inf Latency (méd / p95)</span>
          <strong>
            {fmtStat(diagnostics.stats.inferenceLatencyMs.mean, 'ms')} /{' '}
            {fmtStat(diagnostics.stats.inferenceLatencyMs.p95, 'ms')}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Fusion Latency (méd)</span>
          <strong>{fmtStat(diagnostics.stats.fusionLatencyMs.mean, 'ms')}</strong>
        </div>
        <button
          className="nexus-btn primary"
          disabled={testingRuntime}
          onClick={async () => {
            setTestingRuntime(true);
            setRuntimeTestFeedback('Executando teste real do Worker + WASM + modelo...');
            const res = await session.verifyMediaPipeRuntime();
            setRuntimeTestFeedback(res.message);
            setTestingRuntime(false);
          }}
        >
          {testingRuntime ? 'Testando MediaPipe...' : 'Testar Runtime MediaPipe (WASM + Modelo)'}
        </button>
        {runtimeTestFeedback && (
          <div className="nexus-mono" style={{ color: 'var(--nexus-cyan)' }}>
            {runtimeTestFeedback}
          </div>
        )}
      </div>

      {/* EXPORT DIAGNOSTIC REPORT */}
      <div className="nexus-section">
        <div className="nexus-section-title">
          Export Diagnostic Report ({diagnostics.recordedSamplesCount} amostras)
        </div>
        <label className="nexus-kv" style={{ cursor: 'pointer' }}>
          <span>Incluir landmarks detalhados (opt-in)</span>
          <input
            type="checkbox"
            checked={diagnostics.includeDetailedLandmarks}
            onChange={(e) => session.diagnostics.setIncludeDetailedLandmarks(e.target.checked)}
          />
        </label>
        <div className="nexus-btn-row">
          <button className="nexus-btn primary" onClick={() => handleExport('copy-md')}>
            Copiar Relatório
          </button>
          <button className="nexus-btn" onClick={() => handleExport('md')}>
            .MD
          </button>
          <button className="nexus-btn" onClick={() => handleExport('json')}>
            .JSON
          </button>
          <button className="nexus-btn" onClick={() => handleExport('csv')}>
            .CSV
          </button>
        </div>
        {exportFeedback && (
          <div className="nexus-mono" style={{ color: 'var(--nexus-cyan)' }}>
            {exportFeedback}
          </div>
        )}
      </div>

      {/* NEXUS HUMAN CALIBRATION */}
      <div className="nexus-section">
        <div className="nexus-kv">
          <div className="nexus-section-title">NEXUS Human Calibration</div>
          <span className="nexus-pill">{calibSettings.profileId.toUpperCase()}</span>
        </div>
        <div className="nexus-btn-row">
          {(['default', 'precision', 'responsive', 'stable'] as CalibrationProfileId[]).map((id) => (
            <button
              key={id}
              className={`nexus-btn ${calibSettings.profileId === id ? 'active' : ''}`}
              onClick={() => handleSelectProfile(id)}
            >
              {id}
            </button>
          ))}
        </div>

        <div className="nexus-kv">
          <span>Pinch Ativação / Desativação</span>
          <strong>
            {calibSettings.pinchActivationThreshold.toFixed(2)} /{' '}
            {calibSettings.pinchDeactivationThreshold.toFixed(2)}
          </strong>
        </div>
        <input
          type="range"
          min={0.45}
          max={0.9}
          step={0.02}
          value={calibSettings.pinchActivationThreshold}
          onChange={(e) =>
            handleUpdateCalib({ pinchActivationThreshold: Number(e.target.value) })
          }
        />

        <div className="nexus-kv">
          <span>Suavização 1€ (minCutoff)</span>
          <strong>{calibSettings.minCutoff.toFixed(2)}</strong>
        </div>
        <input
          type="range"
          min={0.5}
          max={3.5}
          step={0.1}
          value={calibSettings.minCutoff}
          onChange={(e) => handleUpdateCalib({ minCutoff: Number(e.target.value) })}
        />

        <div className="nexus-kv">
          <span>Escala Palma Ref.</span>
          <strong>{calibSettings.referencePalmScale.toFixed(2)}</strong>
        </div>
        <input
          type="range"
          min={0.08}
          max={0.3}
          step={0.01}
          value={calibSettings.referencePalmScale}
          onChange={(e) => handleUpdateCalib({ referencePalmScale: Number(e.target.value) })}
        />

        <div className="nexus-kv">
          <span>Swipe Vel. Mín.</span>
          <strong>{calibSettings.swipeMinVelocity.toFixed(2)}</strong>
        </div>
        <input
          type="range"
          min={1.0}
          max={3.5}
          step={0.1}
          value={calibSettings.swipeMinVelocity}
          onChange={(e) => handleUpdateCalib({ swipeMinVelocity: Number(e.target.value) })}
        />

        <button
          className="nexus-btn"
          onClick={() => setCalibSettings(session.resetCalibration())}
        >
          Restaurar Calibração Padrão
        </button>
      </div>

      {/* NEXUS SENSOR MATRIX (Perception Engine 2.0) */}
      <div className="nexus-section">
        <div className="nexus-section-title">NEXUS Sensor Matrix (Multimodal)</div>
        <div className="nexus-pipeline-list">
          {session.getSensorMatrix().map((row) => (
            <div className="nexus-pipeline-row" key={row.modality}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span className="nexus-mono" style={{ color: 'var(--nexus-ice)', fontWeight: 600 }}>
                  {row.label}
                </span>
                <span className="nexus-mono" style={{ color: 'var(--nexus-muted)', fontSize: 10 }}>
                  {row.modelName} • {row.targetPhase}
                  {row.frequencyHz !== null ? ` • ${row.frequencyHz}Hz` : ''}
                  {row.delegate ? ` (${row.delegate})` : ''}
                </span>
              </div>
              <span
                className={`nexus-pill ${
                  row.state === 'producing' || row.state === 'active'
                    ? 'stage-processing'
                    : row.state === 'error'
                      ? 'stage-error'
                      : 'stage-offline'
                }`}
              >
                {row.state.toUpperCase()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
