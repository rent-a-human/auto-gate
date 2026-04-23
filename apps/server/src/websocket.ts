import { WebSocketServer, WebSocket } from 'ws';
import { CalibrationConfig, saveConfig } from './config';

export interface TelemetryData {
  type: 'telemetry';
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
  detections?: any[]; // Keep it simple for now, can be shaped in UI
}

export class WSServer {
  private wss: WebSocketServer;
  private clients: Set<WebSocket> = new Set();
  private onCommand: (cmd: any) => void;

  constructor(port: number, onCommand: (cmd: any) => void) {
    this.wss = new WebSocketServer({ port, host: '0.0.0.0' });
    this.onCommand = onCommand;

    this.wss.on('connection', (ws) => {
      console.log('UI client connected');
      this.clients.add(ws);

      ws.on('message', (message) => {
        try {
          const data = JSON.parse(message.toString());
          this.onCommand(data);
        } catch (error) {
          console.error('Failed to parse WS message:', error);
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });
    });

    console.log(`WebSocket server running on port ${port}`);
  }

  public broadcast(data: any) {
    const message = JSON.stringify(data);
    this.clients.forEach((client) => {
      try {
        if (client.readyState === WebSocket.OPEN) {
          client.send(message);
        }
      } catch (error) {
        console.error('Failed to send WS message to client:', error);
        this.clients.delete(client);
      }
    });
  }
}
