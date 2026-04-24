import express from 'express';
import cors from 'cors';
import { spawn, ChildProcess } from 'child_process';
import { CalibrationConfig } from './config';
import { EventEmitter } from 'events';

// JPEG frame markers
const JPEG_SOI = Buffer.from([0xff, 0xd8]); // Start of Image
const JPEG_EOI = Buffer.from([0xff, 0xd9]); // End of Image

export class CameraStreamer {
  private app = express();
  private port = 8081;
  private config: CalibrationConfig;
  private ffmpegProcess: ChildProcess | null = null;
  private frameEmitter = new EventEmitter();
  private clientCount = 0;

  constructor(config: CalibrationConfig) {
    this.config = config;
    this.setupRoutes();
  }

  private startFfmpeg() {
    if (this.ffmpegProcess) return;

    console.log('Starting shared ffmpeg process...');
    const isMac = process.platform === 'darwin';
    const ffmpegArgs = isMac 
      ? [
          '-f', 'avfoundation',
          '-framerate', '30',
          '-video_size', `${this.config.cameraWidth}x${this.config.cameraHeight}`,
          '-i', this.config.cameraDevice,
          '-f', 'mjpeg',
          '-q:v', '5',
          '-an',
          'pipe:1'
        ]
      : [
          '-f', 'v4l2',
          '-framerate', '30',
          '-video_size', `${this.config.cameraWidth}x${this.config.cameraHeight}`,
          '-i', this.config.cameraDevice,
          '-f', 'mjpeg',
          '-q:v', '5',
          '-an',
          'pipe:1'
        ];

    console.log(`Starting shared ffmpeg process with args: ${ffmpegArgs.join(' ')}`);
    const ffmpeg = spawn('ffmpeg', ffmpegArgs);

    this.ffmpegProcess = ffmpeg;

    ffmpeg.on('error', (err) => {
      console.error('Failed to start ffmpeg:', err.message);
      this.stopFfmpeg();
    });

    ffmpeg.on('exit', (code, signal) => {
      console.log(`ffmpeg exited (code=${code}, signal=${signal})`);
      this.ffmpegProcess = null;
    });

    let buffer = Buffer.alloc(0);

    ffmpeg.stdout!.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);

      while (true) {
        const soiIndex = buffer.indexOf(JPEG_SOI);
        if (soiIndex === -1) {
          buffer = Buffer.alloc(0);
          break;
        }

        if (soiIndex > 0) {
          buffer = buffer.subarray(soiIndex);
        }

        const eoiIndex = buffer.indexOf(JPEG_EOI, 2);
        if (eoiIndex === -1) {
          break;
        }

        const frame = buffer.subarray(0, eoiIndex + 2);
        buffer = buffer.subarray(eoiIndex + 2);

        // Emit the frame to all listening sessions
        this.frameEmitter.emit('frame', frame);
      }
    });

    ffmpeg.stderr!.on('data', (data: Buffer) => {
      // console.log(`ffmpeg: ${data.toString()}`);
    });
  }

  private stopFfmpeg() {
    if (this.ffmpegProcess) {
      console.log('Stopping shared ffmpeg process...');
      this.ffmpegProcess.kill('SIGTERM');
      this.ffmpegProcess = null;
    }
  }

  private setupRoutes() {
    this.app.use(cors());

    this.app.get('/stream', (req, res) => {
      res.writeHead(200, {
        'Content-Type': 'multipart/x-mixed-replace; boundary=--frame',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Connection': 'keep-alive',
        'Pragma': 'no-cache',
        'Access-Control-Allow-Origin': '*',
      });

      this.clientCount++;
      this.startFfmpeg();

      const onFrame = (frame: Buffer) => {
        if (res.writable) {
          res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
          res.write(frame);
          res.write('\r\n');
        }
      };

      this.frameEmitter.on('frame', onFrame);

      req.on('close', () => {
        this.clientCount--;
        this.frameEmitter.removeListener('frame', onFrame);
        console.log(`Camera client disconnected. Clients remaining: ${this.clientCount}`);
        
        if (this.clientCount <= 0) {
          this.stopFfmpeg();
        }
      });
    });

    this.app.listen(this.port, '0.0.0.0', () => {
      console.log(`Camera stream server running on port ${this.port}`);
    });
  }

  public isStreaming() {
    return this.ffmpegProcess !== null;
  }
}
