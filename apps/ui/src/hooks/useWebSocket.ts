import { useState, useEffect, useRef, useCallback } from 'react';
import { Detection } from '../components/DetectionOverlay';

export interface Telemetry {
  throttle: number;
  steering: number;
  controllerConnected: boolean;
  serialConnected: boolean;
  batteryVoltage: number | null;
  emergencyStop: boolean;
  fps: number;
  faceMatchThreshold: number;
  visionMode: 'all' | 'plates';
  proximity: number[];
}

export const useWebSocket = (url: string) => {
  const [telemetry, setTelemetry] = useState<Telemetry>({
    throttle: 0,
    steering: 0,
    controllerConnected: false,
    serialConnected: false,
    batteryVoltage: null,
    emergencyStop: false,
    fps: 0,
    faceMatchThreshold: 12,
    visionMode: 'all',
    proximity: [0, 0, 0, 0],
  });
  const [detections, setDetections] = useState<Detection[]>([]);
  const [stats, setStats] = useState<any>({});
  const [connected, setConnected] = useState(false);
  const ws = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      ws.current = new WebSocket(url);

      ws.current.onopen = () => {
        console.log('WS Connected');
        setConnected(true);
      };

      ws.current.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type === 'telemetry') {
          setTelemetry(data);
        } else if (data.type === 'detections') {
          setDetections(data.detections);
          if (data.stats) setStats(data.stats);
        }
      };

      ws.current.onclose = () => {
        console.log('WS Disconnected');
        setConnected(false);
        if (!disposed) {
          setTimeout(connect, 2000);
        }
      };

      ws.current.onerror = (error) => {
        console.error('WS Error:', error);
      };
    };

    connect();

    return () => {
      disposed = true;
      ws.current?.close();
    };
  }, [url]);

  const sendCommand = useCallback((cmd: any) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(cmd));
    }
  }, []);

  return { telemetry, detections, stats, connected, sendCommand };
};
