import * as THREE from 'three';

export class EnvironmentLighting {
  readonly group = new THREE.Group();
  readonly hemiLight: THREE.HemisphereLight;
  readonly rimLight: THREE.PointLight;

  constructor() {
    this.hemiLight = new THREE.HemisphereLight('#E8F4FF', '#080B10', 0.72);
    this.rimLight = new THREE.PointLight('#8B5CF6', 26, 26, 1.5);
    this.rimLight.position.set(-4.8, 4.4, -3.5);
    this.group.add(this.hemiLight, this.rimLight);
  }
}

export class LightingManager {
  readonly group = new THREE.Group();
  readonly environment = new EnvironmentLighting();
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.PointLight;
  private keyColorHex = '#00E5FF';

  constructor() {
    this.keyLight = new THREE.DirectionalLight(this.keyColorHex, 2.35);
    this.keyLight.position.set(4.5, 7.8, 5.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 24;
    this.keyLight.shadow.camera.left = -7;
    this.keyLight.shadow.camera.right = 7;
    this.keyLight.shadow.camera.top = 7;
    this.keyLight.shadow.camera.bottom = -7;
    this.keyLight.shadow.bias = -0.0005;

    this.fillLight = new THREE.PointLight('#E8F4FF', 18, 24, 1.45);
    this.fillLight.position.set(3.8, 3.4, 4.4);

    this.group.add(this.environment.group, this.keyLight, this.fillLight);
  }

  getKeyLightColor(): string {
    return this.keyColorHex;
  }

  setKeyLightColor(hex: string): void {
    this.keyColorHex = hex;
    this.keyLight.color.set(hex);
  }

  setRimLightColor(hex: string): void {
    this.environment.rimLight.color.set(hex);
  }

  applyQuality(options: { shadowsEnabled: boolean; shadowMapSize: 512 | 1024 | 2048 }): void {
    this.keyLight.castShadow = options.shadowsEnabled;
    if (this.keyLight.shadow.mapSize.width !== options.shadowMapSize) {
      this.keyLight.shadow.mapSize.set(options.shadowMapSize, options.shadowMapSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  reset(): void {
    this.setKeyLightColor('#00E5FF');
    this.setRimLightColor('#8B5CF6');
  }
}
