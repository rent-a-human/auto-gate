import { SerialPort } from 'serialport';
import { ReadlineParser } from '@serialport/parser-readline';

export interface ArduinoData {
  v: number; // voltage
  p?: number[]; // proximity sensors [front, back, left, right]
}

export class SerialManager {
  private port: SerialPort | null = null;
  private parser: ReadlineParser | null = null;
  private connected = false;
  private voltage: number | null = null;
  private proximity: number[] = [0, 0, 0, 0];

  constructor(path: string = 'auto') {
    this.init(path);
  }

  private async init(path: string) {
    let portPath = path;
    if (path === 'auto') {
      const ports = await SerialPort.list();
      const arduinoPort = ports.find(p => p.path.includes('USB') || p.path.includes('ACM'));
      if (arduinoPort) {
        portPath = arduinoPort.path;
      } else {
        console.error('No Arduino found on auto-detect');
        return;
      }
    }

    console.log(`Connecting to serial port: ${portPath}`);
    this.port = new SerialPort({ path: portPath, baudRate: 115200 });
    this.parser = this.port.pipe(new ReadlineParser({ delimiter: '\r\n' }));

    this.port.on('open', () => {
      console.log('Serial port opened at 115200 baud');
      this.connected = true;
    });

    this.port.on('error', (err) => {
      console.error('Serial Port Error:', err.message);
      this.connected = false;
    });

    this.port.on('close', () => {
      console.log('Serial port closed');
      this.connected = false;
    });

    this.parser.on('data', (line) => {
      console.log('RAW SERIAL:', line);
      require('fs').appendFileSync('/tmp/serial_log.txt', line + '\\n');
      try {
        const data: ArduinoData = JSON.parse(line);
        if (data.v !== undefined) {
          this.voltage = data.v;
        }
        if (data.p && Array.isArray(data.p)) {
          this.proximity = data.p;
        }
      } catch (error) {
        console.warn('Failed to parse serial data:', line);
      }
    });
  }

  public send(throttle: number, steering: number, emergency: boolean) {
    if (!this.connected || !this.port) return;
    const payload = JSON.stringify({ t: throttle, s: steering, e: emergency });
    this.port.write(payload + '\n');
  }

  public isConnected() {
    return this.connected;
  }

  public getVoltage() {
    return this.voltage;
  }

  public getProximity() {
    return this.proximity;
  }
}
