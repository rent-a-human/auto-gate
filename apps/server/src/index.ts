import { loadConfig, saveConfig, CalibrationConfig } from './config';
import { ControllerManager } from './controller';

// Catch unhandled errors to prevent silent crashes
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
});
import { WSServer, TelemetryData } from './websocket';
import { SerialManager } from './serial';
import { CameraStreamer } from './camera';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';

interface FaceEntry {
  id: string;
  name: string;
  phash_hex: string;
  crop_b64: string;
  first_seen: string;
  samples?: FaceSample[];
}

interface FaceSample {
  phash_hex: string;
  crop_b64: string;
  seen_at?: string;
}

interface PlateEntry {
  id: string;
  name: string;
  phash_hex: string;
  crop_b64: string;
  first_seen: string;
  samples?: PlateSample[];
}

interface PlateSample {
  phash_hex: string;
  crop_b64: string;
  seen_at?: string;
}

interface AllowedVehicleEntry {
  plateNumber: string;
  isEnabled: boolean;
  houseNumber: string;
}

const FACES_DB_PATH = path.join(__dirname, '../config/faces_db.json');
const PLATES_DB_PATH = path.join(__dirname, '../config/plates_db.json');
const ALLOWED_VEHICLES_PATH = path.join(__dirname, '../config/allowed_vehicles.json');
const UNKNOWN_FACE_NAME = 'UNKNOWN PERSON';
const DISMISSED_FACE_NAME = '__DISMISSED__';
const MAX_FACE_SAMPLES = 24;

function ensureFacesDb(): void {
  const dir = path.dirname(FACES_DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(FACES_DB_PATH)) {
    fs.writeFileSync(FACES_DB_PATH, '[]', 'utf8');
  }
}

function ensurePlatesDb(): void {
  const dir = path.dirname(PLATES_DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(PLATES_DB_PATH)) {
    fs.writeFileSync(PLATES_DB_PATH, '[]', 'utf8');
  }
}

function ensureAllowedVehiclesDb(): void {
  const dir = path.dirname(ALLOWED_VEHICLES_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(ALLOWED_VEHICLES_PATH)) {
    fs.writeFileSync(
      ALLOWED_VEHICLES_PATH,
      JSON.stringify([
        { plateNumber: 'OMG650', isEnabled: true, houseNumber: '12A' },
        { plateNumber: 'ABC123', isEnabled: false, houseNumber: '9B' },
        { plateNumber: 'XYZ789', isEnabled: true, houseNumber: '21' },
      ], null, 2),
      'utf8'
    );
  }
}

function readFacesDb(): FaceEntry[] {
  ensureFacesDb();
  try {
    const raw = fs.readFileSync(FACES_DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((entry) => normalizeFaceName(entry?.name) !== DISMISSED_FACE_NAME)
      : [];
  } catch (error) {
    console.error('Failed to read faces DB:', error);
    return [];
  }
}

function writeFacesDb(entries: FaceEntry[]): void {
  ensureFacesDb();
  const nextEntries = entries
    .map(syncFaceFromSamples)
    .filter((entry) => entry.name !== DISMISSED_FACE_NAME);
  fs.writeFileSync(FACES_DB_PATH, JSON.stringify(nextEntries, null, 2), 'utf8');
}

function normalizePlateName(name: unknown): string {
  return String(name ?? '')
    .toUpperCase()
    .split('')
    .filter((char) => /[A-Z0-9]/.test(char))
    .join('');
}

function readPlatesDb(): PlateEntry[] {
  ensurePlatesDb();
  try {
    const raw = fs.readFileSync(PLATES_DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((entry) => normalizePlateName(entry?.name))
      : [];
  } catch (error) {
    console.error('Failed to read plates DB:', error);
    return [];
  }
}

function getPlateSamples(plate: PlateEntry): PlateSample[] {
  const samples = Array.isArray(plate.samples)
    ? plate.samples.filter((sample) => sample?.phash_hex && sample?.crop_b64)
    : [];

  if (plate.phash_hex && plate.crop_b64 && !samples.some((sample) => sample.phash_hex === plate.phash_hex)) {
    samples.push({
      phash_hex: plate.phash_hex,
      crop_b64: plate.crop_b64,
      seen_at: plate.first_seen,
    });
  }

  return samples.slice(-MAX_FACE_SAMPLES);
}

function mergePlateSamples(primary: PlateEntry, secondary: PlateEntry): PlateSample[] {
  const merged = [...getPlateSamples(primary), ...getPlateSamples(secondary)];
  const deduped = new Map<string, PlateSample>();

  for (const sample of merged) {
    deduped.set(sample.phash_hex, sample);
  }

  return Array.from(deduped.values()).slice(-MAX_FACE_SAMPLES);
}

function syncPlateFromSamples(plate: PlateEntry): PlateEntry {
  const samples = getPlateSamples(plate);
  const latest = samples[samples.length - 1];

  return {
    ...plate,
    name: normalizePlateName(plate.name),
    samples,
    phash_hex: latest?.phash_hex ?? plate.phash_hex,
    crop_b64: latest?.crop_b64 ?? plate.crop_b64,
  };
}

function writePlatesDb(entries: PlateEntry[]): void {
  ensurePlatesDb();
  const nextEntries = entries
    .map(syncPlateFromSamples)
    .filter((entry) => normalizePlateName(entry.name));
  fs.writeFileSync(PLATES_DB_PATH, JSON.stringify(nextEntries, null, 2), 'utf8');
}

function readAllowedVehicles(): AllowedVehicleEntry[] {
  ensureAllowedVehiclesDb();
  try {
    const raw = fs.readFileSync(ALLOWED_VEHICLES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry) => ({
        plateNumber: normalizePlateName((entry as AllowedVehicleEntry).plateNumber),
        isEnabled: Boolean((entry as AllowedVehicleEntry).isEnabled),
        houseNumber: String((entry as AllowedVehicleEntry).houseNumber ?? '').trim(),
      }))
      .filter((entry) => Boolean(entry.plateNumber));
  } catch (error) {
    console.error('Failed to read allowed vehicles DB:', error);
    return [];
  }
}

function normalizeFaceName(name: unknown): string {
  const normalized = String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

  return normalized || UNKNOWN_FACE_NAME;
}

function getFaceSamples(face: FaceEntry): FaceSample[] {
  const samples = Array.isArray(face.samples)
    ? face.samples.filter((sample) => sample?.phash_hex && sample?.crop_b64)
    : [];

  if (face.phash_hex && face.crop_b64 && !samples.some((sample) => sample.phash_hex === face.phash_hex)) {
    samples.push({
      phash_hex: face.phash_hex,
      crop_b64: face.crop_b64,
      seen_at: face.first_seen,
    });
  }

  return samples.slice(-MAX_FACE_SAMPLES);
}

function mergeFaceSamples(primary: FaceEntry, secondary: FaceEntry): FaceSample[] {
  const merged = [...getFaceSamples(primary), ...getFaceSamples(secondary)];
  const deduped = new Map<string, FaceSample>();

  for (const sample of merged) {
    deduped.set(sample.phash_hex, sample);
  }

  return Array.from(deduped.values()).slice(-MAX_FACE_SAMPLES);
}

function syncFaceFromSamples(face: FaceEntry): FaceEntry {
  const samples = getFaceSamples(face);
  const latest = samples[samples.length - 1];

  return {
    ...face,
    name: normalizeFaceName(face.name),
    samples,
    phash_hex: latest?.phash_hex ?? face.phash_hex,
    crop_b64: latest?.crop_b64 ?? face.crop_b64,
  };
}

function enrichDetections(rawDetections: unknown): any[] {
  const detections = Array.isArray(rawDetections) ? rawDetections : [];

  try {
    const facesById = new Map(
      readFacesDb()
        .map(syncFaceFromSamples)
        .map((face) => [face.id, face] as const)
    );
    const platesById = new Map(
      readPlatesDb()
        .map(syncPlateFromSamples)
        .map((plate) => [plate.id, plate] as const)
    );
    const allowedVehiclesByPlate = new Map(
      readAllowedVehicles()
        .map((entry) => [entry.plateNumber, entry] as const)
    );

    return detections.flatMap((det: any) => {
      if (!det || typeof det !== 'object') {
        return [];
      }

      if (det?.label?.toLowerCase?.() === 'person (face)' && det.face_id) {
        const face = facesById.get(det.face_id);
        if (!face) {
          return [det];
        }

        if (face.name === DISMISSED_FACE_NAME) {
          return [];
        }

        return [{
          ...det,
          face_name: face.name,
        }];
      }

      if (det?.label?.toLowerCase?.() === 'license plate') {
        const plate = det.plate_id ? platesById.get(det.plate_id) : undefined;
        const resolvedPlateName = normalizePlateName(plate?.name ?? det.plate_name);
        const allowedVehicle = resolvedPlateName ? allowedVehiclesByPlate.get(resolvedPlateName) : undefined;

        return [{
          ...det,
          plate_name: resolvedPlateName || det.plate_name,
          plate_allowed: allowedVehicle ? allowedVehicle.isEnabled : false,
          plate_house_number: allowedVehicle?.houseNumber,
          plate_registry_match: Boolean(allowedVehicle),
        }];
      }

      return [det];
    });
  } catch (error) {
    console.error('Failed to enrich detections, broadcasting raw payload:', error);
    return detections as any[];
  }
}

async function main() {
  console.log('Main started, loading config...');
  const config = loadConfig();
  console.log('Config loaded.');
  
  console.log('Initializing Controller...');
  const controller = new ControllerManager(config);
  controller.connect();
  console.log('Controller initialized.');

  console.log('Initializing Serial...');
  const serial = new SerialManager(config.serialPort);
  console.log('Serial initialized.');

  console.log('Initializing Camera...');
  const camera = new CameraStreamer(config);
  console.log('Camera initialized.');

  let emergencyStop = false;
  let lastCommandTime = Date.now();
  let currentDetectionFps = config.detectionFps ?? 12;
  let currentFaceMatchThreshold = config.faceMatchThreshold ?? 12;
  let currentVisionMode = config.visionMode ?? 'all';

  console.log('Starting WebSocket server on 8080...');
  const ws = new WSServer(8080, (cmd) => {
    switch (cmd.type) {
      case 'set_detection_fps':
        currentDetectionFps = cmd.value;
        saveConfig({ detectionFps: cmd.value });
        console.log('Detection FPS updated to:', cmd.value);
        break;
      case 'set_face_match_threshold':
        currentFaceMatchThreshold = cmd.value;
        saveConfig({ faceMatchThreshold: cmd.value });
        console.log('Face match threshold updated to:', cmd.value);
        break;
      case 'set_vision_mode':
        if (cmd.value === 'ingreso') {
          currentVisionMode = 'ingreso';
        } else {
          currentVisionMode = cmd.value === 'plates' ? 'plates' : 'all';
        }
        saveConfig({ visionMode: currentVisionMode });
        console.log('Vision mode updated to:', currentVisionMode);
        break;
      case 'emergency_stop':
        emergencyStop = true;
        console.log('EMERGENCY STOP triggered from UI');
        break;
      case 'set_calibration':
        saveConfig(cmd);
        controller.updateConfig(loadConfig());
        console.log('Config updated:', cmd);
        break;
      case 'connect_controller':
        controller.connect();
        break;
    }
  });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  app.post('/detections', (req, res) => {
    const detections = enrichDetections(req.body?.detections);

    ws.broadcast({
      type: 'detections',
      detections,
      stats: req.body?.stats
    });
    res.json({
      detection_fps: currentDetectionFps,
      face_match_threshold: currentFaceMatchThreshold,
      vision_mode: currentVisionMode,
    });
  });

  app.get('/api/faces', (_req, res) => {
    res.json(readFacesDb().map(syncFaceFromSamples));
  });

  app.get('/api/plates', (_req, res) => {
    res.json(readPlatesDb().map(syncPlateFromSamples));
  });

  app.post('/api/faces/:id/name', (req, res) => {
    const faceId = req.params.id;
    const nextName = normalizeFaceName(req.body?.name);
    const faces = readFacesDb().map(syncFaceFromSamples);
    const sourceIndex = faces.findIndex((entry) => entry.id === faceId);

    if (sourceIndex < 0) {
      res.status(404).json({ ok: false, error: 'Face not found' });
      return;
    }

    const sourceFace = faces[sourceIndex];

    if (nextName === UNKNOWN_FACE_NAME) {
      sourceFace.name = UNKNOWN_FACE_NAME;
      writeFacesDb(faces);
      res.json({ ok: true, merged: false, face: syncFaceFromSamples(sourceFace) });
      return;
    }

    const targetIndex = faces.findIndex(
      (entry, index) => index !== sourceIndex && normalizeFaceName(entry.name) === nextName
    );

    if (targetIndex >= 0) {
      const targetFace = faces[targetIndex];
      targetFace.name = nextName;
      targetFace.samples = mergeFaceSamples(targetFace, sourceFace);
      targetFace.phash_hex = sourceFace.phash_hex || targetFace.phash_hex;
      targetFace.crop_b64 = sourceFace.crop_b64 || targetFace.crop_b64;
      targetFace.first_seen = targetFace.first_seen || sourceFace.first_seen;
      faces.splice(sourceIndex, 1);
      const normalizedTarget = syncFaceFromSamples(targetFace);
      writeFacesDb(faces);
      res.json({ ok: true, merged: true, removedFaceId: faceId, face: normalizedTarget });
      return;
    }

    sourceFace.name = nextName;
    writeFacesDb(faces);
    res.json({ ok: true, merged: false, face: syncFaceFromSamples(sourceFace) });
  });

  app.delete('/api/faces/:id', (req, res) => {
    const faceId = req.params.id;
    const faces = readFacesDb().map(syncFaceFromSamples);
    const nextFaces = faces.filter((entry) => entry.id !== faceId);

    if (nextFaces.length === faces.length) {
      res.status(404).json({ ok: false, error: 'Face not found' });
      return;
    }

    writeFacesDb(nextFaces);
    res.json({ ok: true });
  });

  app.post('/api/plates/:id/name', (req, res) => {
    const plateId = req.params.id;
    const nextName = normalizePlateName(req.body?.name);
    const plates = readPlatesDb().map(syncPlateFromSamples);
    const sourceIndex = plates.findIndex((entry) => entry.id === plateId);

    if (sourceIndex < 0) {
      res.status(404).json({ ok: false, error: 'Plate not found' });
      return;
    }

    if (!nextName) {
      res.status(400).json({ ok: false, error: 'Plate name required' });
      return;
    }

    const sourcePlate = plates[sourceIndex];
    const targetIndex = plates.findIndex(
      (entry, index) => index !== sourceIndex && normalizePlateName(entry.name) === nextName
    );

    if (targetIndex >= 0) {
      const targetPlate = plates[targetIndex];
      targetPlate.name = nextName;
      targetPlate.samples = mergePlateSamples(targetPlate, sourcePlate);
      targetPlate.phash_hex = sourcePlate.phash_hex || targetPlate.phash_hex;
      targetPlate.crop_b64 = sourcePlate.crop_b64 || targetPlate.crop_b64;
      targetPlate.first_seen = targetPlate.first_seen || sourcePlate.first_seen;
      plates.splice(sourceIndex, 1);
      const normalizedTarget = syncPlateFromSamples(targetPlate);
      writePlatesDb(plates);
      res.json({ ok: true, merged: true, removedPlateId: plateId, plate: normalizedTarget });
      return;
    }

    sourcePlate.name = nextName;
    writePlatesDb(plates);
    res.json({ ok: true, merged: false, plate: syncPlateFromSamples(sourcePlate) });
  });

  app.delete('/api/plates/:id', (req, res) => {
    const plateId = req.params.id;
    const plates = readPlatesDb().map(syncPlateFromSamples);
    const nextPlates = plates.filter((entry) => entry.id !== plateId);

    if (nextPlates.length === plates.length) {
      res.status(404).json({ ok: false, error: 'Plate not found' });
      return;
    }

    writePlatesDb(nextPlates);
    res.json({ ok: true });
  });

  app.listen(8082, '0.0.0.0', () => {
    console.log('Detection API running on port 8082');
  });

  // Main loop: Send data to Serial every 50ms
  setInterval(() => {
    const ctrlState = controller.getState();
    
    // Auto-emergency stop if no controller input for 500ms
    // Note: in a real dualsense scenario, 'on' events are frequent. 
    // We'll use a simpler check: if controller disconnects, stop.
    if (!ctrlState.connected) {
      emergencyStop = true;
    }

    if (ctrlState.optionsPressed) {
      emergencyStop = true;
      console.log('EMERGENCY STOP triggered from Controller');
    }

    serial.send(ctrlState.throttle, ctrlState.steering, emergencyStop);
  }, 50);

  // Broadcast telemetry every 100ms
  setInterval(() => {
    const ctrlState = controller.getState();
    const telemetry: TelemetryData = {
      type: 'telemetry',
      throttle: ctrlState.throttle,
      steering: ctrlState.steering,
      controllerConnected: ctrlState.connected,
      serialConnected: serial.isConnected(),
      batteryVoltage: serial.getVoltage(),
      emergencyStop: emergencyStop,
      fps: currentDetectionFps,
      faceMatchThreshold: currentFaceMatchThreshold,
      visionMode: currentVisionMode,
      proximity: serial.getProximity(),
    };
    ws.broadcast(telemetry);
  }, 100);
}

main().catch(console.error);
