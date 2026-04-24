import fs from 'fs';
import path from 'path';

export interface CalibrationConfig {
  deadzone: number;
  maxThrottle: number;
  steeringInvert: boolean;
  throttleInvert: boolean;
  serialPort: string;
  cameraDevice: string;
  cameraWidth: number;
  cameraHeight: number;
  cameraFps: number;
  detectionFps: number;
  faceMatchThreshold: number;
  visionMode: 'all' | 'plates' | 'ingreso';
}

const CONFIG_PATH = path.join(__dirname, '../config/calibration.json');

export function loadConfig(): CalibrationConfig {
  try {
    const data = fs.readFileSync(CONFIG_PATH, 'utf8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Error loading config, using defaults:', error);
    return {
      deadzone: 0.1,
      maxThrottle: 1.0,
      steeringInvert: false,
      throttleInvert: false,
      serialPort: 'auto',
      cameraDevice: '/dev/video0',
      cameraWidth: 640,
      cameraHeight: 480,
      cameraFps: 30,
      detectionFps: 12,
      faceMatchThreshold: 12,
      visionMode: 'all',
    };
  }
}

export function saveConfig(config: Partial<CalibrationConfig>): void {
  const currentConfig = loadConfig();
  const newConfig = { ...currentConfig, ...config };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(newConfig, null, 2));
}
