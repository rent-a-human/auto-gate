import { Dualsense } from 'dualsense-ts';
import { CalibrationConfig } from './config';

export interface ControllerState {
  throttle: number; // -1.0 to 1.0
  steering: number; // -1.0 to 1.0
  connected: boolean;
  optionsPressed: boolean;
}

export class ControllerManager {
  private ds: Dualsense | null = null;
  private state: ControllerState = {
    throttle: 0,
    steering: 0,
    connected: false,
    optionsPressed: false,
  };

  private lastThrottle = 0;
  private lastUpdateTime = Date.now();
  private config: CalibrationConfig;

  constructor(config: CalibrationConfig) {
    this.config = config;
  }

  public updateConfig(config: CalibrationConfig) {
    this.config = config;
  }

  public connect() {
    try {
      this.ds = new Dualsense();
      this.state.connected = true;
      console.log('DualSense connected');

      // Left Stick X (Steering)
      this.ds.left.analog.x.on('input', (axis) => {
        this.state.steering = this.applyDeadzone(axis.state) * (this.config.steeringInvert ? -1 : 1);
      });

      // Left Stick Y (Throttle)
      this.ds.left.analog.y.on('input', (axis) => {
        // DualSense stick Y is inverted in HID: up is negative, down is positive
        // The library might already invert it, but let's check the source again.
        // In dualsense_hid.js: ["LY"]: -mapAxis(states[2]) -> so it's already inverted (up is positive)
        // We want up to be positive throttle.
        const rawThrottle = axis.state; 
        const processedThrottle = this.applyDeadzone(rawThrottle) * (this.config.throttleInvert ? -1 : 1);
        this.state.throttle = this.applyThrottleRamp(processedThrottle);
      });

      // Options Button (Emergency Stop)
      this.ds.options.on('press', () => {
        this.state.optionsPressed = true;
      });

      this.ds.options.on('release', () => {
        this.state.optionsPressed = false;
      });

      // Handle disconnection (the library throws on constructor, 
      // but we should check if hid is lost)
      // Note: The library doesn't seem to have a 'disconnected' event on the root object
      // but it does on the HID device. For now, we'll rely on the fact that if it 
      // fails to read, it might log.

    } catch (error) {
      console.error('Failed to connect to DualSense:', error);
    }
  }

  private applyDeadzone(value: number): number {
    const abs = Math.abs(value);
    if (abs < this.config.deadzone) return 0;
    // Rescale value from deadzone to 1.0
    return Math.sign(value) * ((abs - this.config.deadzone) / (1 - this.config.deadzone)) * this.config.maxThrottle;
  }

  private applyThrottleRamp(target: number): number {
    const now = Date.now();
    const dt = now - this.lastUpdateTime;
    this.lastUpdateTime = now;

    // Max 10% change per 100ms -> 1.0 per 1000ms
    const maxChange = (0.1 / 100) * dt; 
    const diff = target - this.lastThrottle;

    if (Math.abs(diff) > maxChange) {
      this.lastThrottle += Math.sign(diff) * maxChange;
    } else {
      this.lastThrottle = target;
    }

    return this.lastThrottle;
  }

  public getState(): ControllerState {
    return { ...this.state };
  }
}
