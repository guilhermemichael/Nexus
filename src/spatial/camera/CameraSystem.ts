import * as THREE from 'three';
import type { Vec3 } from '@core/contracts';

export interface CameraCalibrationConfig {
  readonly fovDeg: number;
  readonly near: number;
  readonly far: number;
  /** Faixa de pseudo-profundidade estimada monocular no corredor espacial (metros virtuais). */
  readonly depthRangeMeters: number;
  readonly defaultManipulationZ: number;
}

export class CameraCalibration {
  private config: CameraCalibrationConfig;

  constructor(initial?: Partial<CameraCalibrationConfig>) {
    this.config = {
      fovDeg: 46,
      near: 0.1,
      far: 120,
      depthRangeMeters: 1.8,
      defaultManipulationZ: 0,
      ...initial,
    };
  }

  getConfig(): CameraCalibrationConfig {
    return { ...this.config };
  }

  update(partial: Partial<CameraCalibrationConfig>): void {
    this.config = { ...this.config, ...partial };
  }
}

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  readonly calibration: CameraCalibration;
  private readonly target = new THREE.Vector3(0, 2.1, 0);
  private readonly defaultPos = new THREE.Vector3(0, 3.2, 8.6);
  private orbitYaw = 0;
  private orbitPitch = 0.14;
  private orbitRadius = 8.7;

  constructor(aspect = 16 / 9, calibration?: CameraCalibration) {
    this.calibration = calibration ?? new CameraCalibration();
    const cfg = this.calibration.getConfig();
    this.camera = new THREE.PerspectiveCamera(cfg.fovDeg, aspect, cfg.near, cfg.far);
    this.camera.position.copy(this.defaultPos);
    this.camera.lookAt(this.target);
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  getOrbit(): { yaw: number; pitch: number; radius: number } {
    return { yaw: this.orbitYaw, pitch: this.orbitPitch, radius: this.orbitRadius };
  }

  setOrbit(yawRad: number, pitchRad: number, radius?: number): void {
    this.orbitYaw = yawRad;
    this.orbitPitch = Math.max(-0.35, Math.min(0.85, pitchRad));
    if (radius !== undefined) {
      this.orbitRadius = Math.max(4.5, Math.min(18, radius));
    }
    const cosP = Math.cos(this.orbitPitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.orbitYaw) * cosP * this.orbitRadius,
      this.target.y + Math.sin(this.orbitPitch) * this.orbitRadius,
      this.target.z + Math.cos(this.orbitYaw) * cosP * this.orbitRadius
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  orbitBy(deltaYawRad: number, deltaPitchRad: number, deltaRadius = 0): void {
    this.setOrbit(
      this.orbitYaw + deltaYawRad,
      this.orbitPitch + deltaPitchRad,
      this.orbitRadius + deltaRadius
    );
  }

  setPresetView(preset: 'front' | 'elevated' | 'orbital'): void {
    if (preset === 'front') this.setOrbit(0, 0.12, 8.6);
    else if (preset === 'elevated') this.setOrbit(0.32, 0.42, 9.8);
    else this.setOrbit(0, 0.55, 11.2);
  }

  reset(): void {
    this.setPresetView('front');
  }
}

/**
 * Converte coordenadas do espaço canônico de interação [-1,1] (monocular) para o espaço 3D da cena
 * projetando sobre um plano de manipulação explícito (voltado para a câmera ou alinhado ao objeto).
 * Nunca trata coordenadas monoculares como reconstruções espaciais métricas exatas.
 */
export class CoordinateMapper {
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tempPlane = new THREE.Plane();
  private readonly tempNormal = new THREE.Vector3();
  private readonly tempHit = new THREE.Vector3();

  constructor(private readonly cameraController: CameraController) {}

  getRayFromInteraction(pos: Vec3): THREE.Ray {
    const x = Number.isFinite(pos.x) ? Math.max(-1.2, Math.min(1.2, pos.x)) : 0;
    const y = Number.isFinite(pos.y) ? Math.max(-1.2, Math.min(1.2, pos.y)) : 0;
    this.ndc.set(x, y);
    this.raycaster.setFromCamera(this.ndc, this.cameraController.camera);
    return this.raycaster.ray.clone();
  }

  projectOntoCameraPlane(pos: Vec3, anchorPoint: THREE.Vector3, pseudoDepthDelta = 0): THREE.Vector3 {
    const cam = this.cameraController.camera;
    const cfg = this.cameraController.calibration.getConfig();
    cam.getWorldDirection(this.tempNormal);

    const safeDelta = Number.isFinite(pseudoDepthDelta) ? pseudoDepthDelta : 0;
    const depthShift = Math.max(
      -cfg.depthRangeMeters,
      Math.min(cfg.depthRangeMeters, safeDelta * cfg.depthRangeMeters)
    );
    const shiftedAnchor = anchorPoint.clone().addScaledVector(this.tempNormal, -depthShift);
    this.tempPlane.setFromNormalAndCoplanarPoint(this.tempNormal, shiftedAnchor);

    const ray = this.getRayFromInteraction(pos);
    const hit = ray.intersectPlane(this.tempPlane, this.tempHit);
    return hit ? hit.clone() : shiftedAnchor;
  }

  projectToDefaultPlane(pos: Vec3): THREE.Vector3 {
    const cfg = this.cameraController.calibration.getConfig();
    const anchor = new THREE.Vector3(0, 2.2, cfg.defaultManipulationZ);
    return this.projectOntoCameraPlane(pos, anchor, Number.isFinite(pos.z) ? pos.z * 0.65 : 0);
  }
}
