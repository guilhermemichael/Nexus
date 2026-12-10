import React, { useEffect, useRef } from 'react';
import type { PhysicsPlaygroundModule } from '../modules/physics-playground/PhysicsPlaygroundModule';
import type { PlaygroundExperienceId } from '../modules/physics-playground/contracts';

interface SpatialViewportProps {
  module: PhysicsPlaygroundModule;
  activeExperienceId: PlaygroundExperienceId;
  activeExperienceName: string;
  isTestPlayback: boolean;
  isLiveCamera: boolean;
  immersive: boolean;
  onExitImmersive: () => void;
  onSelectionChanged?: () => void;
}

export const SpatialViewport: React.FC<SpatialViewportProps> = ({
  module,
  activeExperienceName,
  isTestPlayback,
  isLiveCamera,
  immersive,
  onExitImmersive,
  onSelectionChanged,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ active: boolean; moved: boolean; lastX: number; lastY: number }>({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    module.mountCanvas(canvas, container);
    return () => {
      module.unmountCanvas();
    };
  }, [module]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, moved: false, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (Math.hypot(dx, dy) > 2) dragRef.current.moved = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    module.camera.orbitBy(-dx * 0.006, dy * 0.005);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.moved && canvasRef.current) {
      // Seleção convencional por clique (raycasting real)
      const rect = canvasRef.current.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      const hit = module.raycaster.pickObject(
        { x: ndcX, y: ndcY, z: 0 },
        module.sceneManager.registry.list()
      );
      if (hit) {
        module.selection.select(hit.object.id);
        module.audio.procedural.playPing(580, 0.07, 0.03);
        onSelectionChanged?.();
      }
    }
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    module.camera.orbitBy(0, 0, e.deltaY * 0.005);
  };

  return (
    <div ref={containerRef} className="nexus-viewport-wrap">
      <canvas
        ref={canvasRef}
        className="nexus-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
      />

      <div className="nexus-viewport-hud-top">
        <div className="nexus-hud-chip">
          <span style={{ color: 'var(--nexus-cyan)' }}>◈</span>
          <span>{activeExperienceName.toUpperCase()}</span>
        </div>

        {isTestPlayback && (
          <div className="nexus-hud-chip playback">
            TEST PLAYBACK — DADOS SINTÉTICOS (NÃO É BENCHMARK MEDIAPIPE)
          </div>
        )}
        {isLiveCamera && !isTestPlayback && (
          <div className="nexus-hud-chip live">
            LIVE WEBCAM — RASTREAMENTO LOCAL ATIVO
          </div>
        )}
      </div>

      <div className="nexus-viewport-hud-bottom nexus-mono">
        <span>Mouse: Arrastar órbita • Scroll zoom • Clique seleciona (controle convencional)</span>
        <span>Gestos: PINCH agarra • TWO_HAND escala/rotaciona • OPEN_PALM repele • SWIPE impulso</span>
      </div>

      {immersive && (
        <button className="nexus-immersive-exit" onClick={onExitImmersive}>
          Sair do Modo Imersivo (ESC)
        </button>
      )}
    </div>
  );
};
