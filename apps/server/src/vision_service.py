import cv2
import numpy as np
import requests
import time
import json
import uuid
import base64
from datetime import datetime, timezone
from pathlib import Path
from PIL import Image
import imagehash
import io

# Configuration
STREAM_URL = "http://127.0.0.1:8081/stream"
API_URL = "http://127.0.0.1:8082/detections"
FPS_LIMIT = 12           # Reduced to 12 as requested
DETECTIONS_POST_TIMEOUT = 1.0
CONFIRM_FRAMES = 2      # Frames needed to reveal a new object
MAX_MISSING_TIME = 2.0  # Reduced to quickly clear stale records on refresh
SMOOTHING_FACTOR = 0.5   # Coordinate smoothing (0-1, lower is smoother)
FACE_DB_PATH = Path(__file__).resolve().parent.parent / "config" / "faces_db.json"
FACE_HASH_THRESHOLD = 12
FACE_DB_RELOAD_SECONDS = 1
UNKNOWN_FACE_NAME = "UNKNOWN PERSON"
DISMISSED_FACE_NAME = "__DISMISSED__"
FACE_SAMPLE_STACK_DISTANCE = 3
MAX_FACE_SAMPLES = 24

# Plate deduplication
PLATE_HASH_THRESHOLD = 8   # Max Hamming distance to consider plates "the same"
_last_plate_hash = None    # imagehash of the last plate crop we sent

# Padding (pixels) added around the detected plate bounding box before cropping
PLATE_PAD_H = 40   # horizontal — extra width to capture full plate numbers
PLATE_PAD_V = 10   # vertical   — small buffer top/bottom


class FaceDatabase:
    def __init__(self, db_path):
        self.db_path = Path(db_path)
        self.entries = []
        self.last_reload_at = 0.0
        self._load(force=True)

    def _ensure_file(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.db_path.exists():
            self.db_path.write_text("[]", encoding="utf-8")

    def _read_entries(self):
        self._ensure_file()
        try:
            data = json.loads(self.db_path.read_text(encoding="utf-8"))
            if not isinstance(data, list):
                return []
            return [
                self._normalize_entry(entry)
                for entry in data
                if isinstance(entry, dict) and self._normalize_name(entry.get("name")) != DISMISSED_FACE_NAME
            ]
        except Exception as exc:
            print(f"Face DB read error: {exc}")
            return []

    def _normalize_name(self, name):
        normalized = " ".join(str(name or "").strip().upper().split())
        return normalized or UNKNOWN_FACE_NAME

    def _rehash_crop(self, crop_b64, fallback_hash_hex=None):
        if not crop_b64:
            return fallback_hash_hex
        try:
            crop_bytes = base64.b64decode(crop_b64)
            crop_array = np.frombuffer(crop_bytes, np.uint8)
            crop = cv2.imdecode(crop_array, cv2.IMREAD_GRAYSCALE)
            if crop is None or crop.size == 0:
                return fallback_hash_hex
            crop = cv2.resize(crop, (96, 96), interpolation=cv2.INTER_AREA)
            crop = cv2.equalizeHist(crop)
            pil_img = Image.fromarray(crop)
            return str(imagehash.average_hash(pil_img))
        except Exception:
            return fallback_hash_hex

    def _sample_from_fields(self, entry):
        crop_b64 = entry.get("crop_b64")
        seen_at = entry.get("first_seen")
        phash_hex = self._rehash_crop(crop_b64, entry.get("phash_hex"))
        if not phash_hex or not crop_b64:
            return None
        return {
            "phash_hex": phash_hex,
            "crop_b64": crop_b64,
            "seen_at": seen_at,
        }

    def _get_samples(self, entry):
        samples = []
        raw_samples = entry.get("samples")
        if isinstance(raw_samples, list):
            for sample in raw_samples:
                if not isinstance(sample, dict):
                    continue
                phash_hex = sample.get("phash_hex")
                crop_b64 = sample.get("crop_b64")
                phash_hex = self._rehash_crop(crop_b64, phash_hex)
                if not phash_hex or not crop_b64:
                    continue
                samples.append({
                    "phash_hex": phash_hex,
                    "crop_b64": crop_b64,
                    "seen_at": sample.get("seen_at") or entry.get("first_seen"),
                })

        legacy_sample = self._sample_from_fields(entry)
        if legacy_sample and not any(sample["phash_hex"] == legacy_sample["phash_hex"] for sample in samples):
            samples.append(legacy_sample)

        return samples[-MAX_FACE_SAMPLES:]

    def _normalize_entry(self, entry):
        samples = self._get_samples(entry)
        latest_sample = samples[-1] if samples else None
        first_seen = entry.get("first_seen")
        if not first_seen and samples:
            first_seen = samples[0].get("seen_at")

        normalized = {
            "id": entry.get("id") or str(uuid.uuid4())[:8],
            "name": self._normalize_name(entry.get("name")),
            "first_seen": first_seen or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "samples": samples,
        }

        if latest_sample:
            normalized["phash_hex"] = latest_sample["phash_hex"]
            normalized["crop_b64"] = latest_sample["crop_b64"]
        else:
            normalized["phash_hex"] = entry.get("phash_hex")
            normalized["crop_b64"] = entry.get("crop_b64")

        return normalized

    def _load(self, force=False):
        now = time.time()
        if not force and (now - self.last_reload_at) < FACE_DB_RELOAD_SECONDS:
            return
        self.entries = self._read_entries()
        self.last_reload_at = now

    def save(self):
        self.entries = [
            self._normalize_entry(entry)
            for entry in self.entries
            if self._normalize_name(entry.get("name")) != DISMISSED_FACE_NAME
        ]
        self._ensure_file()
        self.db_path.write_text(json.dumps(self.entries, indent=2), encoding="utf-8")
        self.last_reload_at = time.time()

    def find_match(self, phash):
        self._load()
        best_entry = None
        best_distance = None

        for entry in self.entries:
            if entry.get("name") == DISMISSED_FACE_NAME:
                continue
            for sample in self._get_samples(entry):
                hash_hex = sample.get("phash_hex")
                if not hash_hex:
                    continue
                try:
                    distance = phash - imagehash.hex_to_hash(hash_hex)
                except Exception:
                    continue
                if best_distance is None or distance < best_distance:
                    best_entry = entry
                    best_distance = distance

        if best_entry is None or best_distance is None:
            return None, None, None

        if best_distance > FACE_HASH_THRESHOLD:
            return None, best_distance, best_entry

        return best_entry, best_distance, best_entry

    def register_face(self, phash, crop_b64):
        self._load(force=True)
        first_seen = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        entry = {
            "id": str(uuid.uuid4())[:8],
            "name": UNKNOWN_FACE_NAME,
            "phash_hex": str(phash),
            "crop_b64": crop_b64,
            "first_seen": first_seen,
            "samples": [{
                "phash_hex": str(phash),
                "crop_b64": crop_b64,
                "seen_at": first_seen,
            }],
        }
        self.entries.append(entry)
        self.save()
        return entry

    def append_sample(self, face_id, phash, crop_b64):
        self._load(force=True)
        phash_hex = str(phash)
        seen_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

        for entry in self.entries:
            if entry.get("id") != face_id:
                continue

            samples = self._get_samples(entry)
            for sample in samples:
                try:
                    if phash - imagehash.hex_to_hash(sample["phash_hex"]) <= FACE_SAMPLE_STACK_DISTANCE:
                        return entry
                except Exception:
                    continue

            samples.append({
                "phash_hex": phash_hex,
                "crop_b64": crop_b64,
                "seen_at": seen_at,
            })
            entry["samples"] = samples[-MAX_FACE_SAMPLES:]
            entry["phash_hex"] = phash_hex
            entry["crop_b64"] = crop_b64
            self.save()
            return entry
        return None


def get_stream_frames():
    try:
        r = requests.get(STREAM_URL, stream=True, timeout=5)
        bytes_buffer = bytes()
        for chunk in r.iter_content(chunk_size=4096):
            bytes_buffer += chunk
            a = bytes_buffer.find(b'\xff\xd8')
            b = bytes_buffer.find(b'\xff\xd9')
            if a != -1 and b != -1:
                jpg = bytes_buffer[a:b+2]
                bytes_buffer = bytes_buffer[b+2:]
                yield jpg
    except Exception as e:
        print(f"Stream error: {e}")
        time.sleep(2)


def encode_crop(frame_bgr, x, y, w, h):
    """Crop the region, JPEG-encode it and return (base64_str, imagehash)."""
    crop = frame_bgr[y:y+h, x:x+w]
    if crop.size == 0:
        return None, None
    # Encode to JPEG in memory
    ok, buf = cv2.imencode('.jpg', crop, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        return None, None
    b64 = base64.b64encode(buf.tobytes()).decode('utf-8')
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    gray = cv2.resize(gray, (96, 96), interpolation=cv2.INTER_AREA)
    gray = cv2.equalizeHist(gray)
    pil_img = Image.fromarray(gray)
    phash = imagehash.average_hash(pil_img)
    return b64, phash


def compute_face_confidence(distance):
    if distance is None:
        return 0.0
    threshold = max(1, float(FACE_HASH_THRESHOLD))
    confidence = 1.0 - (float(distance) / threshold)
    return max(0.0, min(1.0, confidence))


def main():
    global FPS_LIMIT, FACE_HASH_THRESHOLD, _last_plate_hash
    print("Vision Service starting (v7: Plate Crop + Dedup, no OCR)...")
    face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    face_db = FaceDatabase(FACE_DB_PATH)
    last_process_time = 0

    for frame_bytes in get_stream_frames():
        current_time = time.time()
        if current_time - last_process_time < (1.0 / FPS_LIMIT):
            continue
        last_process_time = current_time

        nparr = np.frombuffer(frame_bytes, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if frame is None: continue

        height, width = frame.shape[:2]

        # Convert to grayscale for face detection
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

        # Detect faces
        faces = face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=6, minSize=(100, 100))

        # Detect yellow license plates using HSV masking
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        lower_yellow = np.array([15, 80, 80])
        upper_yellow = np.array([35, 255, 255])
        yellow_mask = cv2.inRange(hsv, lower_yellow, upper_yellow)

        # Morphological cleanup
        kernel = np.ones((5, 5), np.uint8)
        yellow_mask = cv2.morphologyEx(yellow_mask, cv2.MORPH_OPEN, kernel)
        yellow_mask = cv2.morphologyEx(yellow_mask, cv2.MORPH_CLOSE, kernel)

        contours, _ = cv2.findContours(yellow_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        plates = []
        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area > 1000:
                x, y, w, h = cv2.boundingRect(cnt)
                aspect_ratio = float(w) / h
                # License plates: wider than tall (1.5 to 3.5 aspect ratio)
                if 1.5 < aspect_ratio < 3.5:
                    plates.append((x, y, w, h))

        active = []

        for (x, y, w, h) in faces:
            face_crop_b64, face_hash = encode_crop(frame, x, y, w, h)
            face_id = None
            face_name = UNKNOWN_FACE_NAME
            face_changed = True
            face_confidence = 0.0

            if face_hash is not None and face_crop_b64:
                matched_face, distance, _ = face_db.find_match(face_hash)
                if matched_face:
                    face_id = matched_face["id"]
                    face_name = matched_face.get("name") or UNKNOWN_FACE_NAME
                    face_changed = bool(distance > 0)
                    face_confidence = compute_face_confidence(distance)
                    if face_changed and face_name != UNKNOWN_FACE_NAME:
                        updated_face = face_db.append_sample(face_id, face_hash, face_crop_b64)
                        if updated_face:
                            face_name = updated_face.get("name") or face_name
                else:
                    new_face = face_db.register_face(face_hash, face_crop_b64)
                    face_id = new_face["id"]
                    face_name = new_face["name"]
                    face_changed = True
                    face_confidence = compute_face_confidence(distance)

            active.append({
                "id": str(uuid.uuid4())[:8],
                "label": "person (face)",
                "confidence": face_confidence,
                "face_id": face_id,
                "face_name": face_name,
                "face_changed": bool(face_changed),
                "box": {
                    "x": (x / width) * 100,
                    "y": (y / height) * 100,
                    "width": (w / width) * 100,
                    "height": (h / height) * 100
                },
            })
            if face_crop_b64 and face_changed:
                active[-1]["face_crop"] = face_crop_b64

        for (x, y, w, h) in plates:
            # Expand bounding box by padding, clamped to frame edges
            px1 = max(0, x - PLATE_PAD_H)
            py1 = max(0, y - PLATE_PAD_V)
            px2 = min(width,  x + w + PLATE_PAD_H)
            py2 = min(height, y + h + PLATE_PAD_V)
            pw = px2 - px1
            ph = py2 - py1

            # Crop & hash for deduplication (use padded region)
            b64_crop, phash = encode_crop(frame, px1, py1, pw, ph)

            plate_changed = True
            if phash is not None and _last_plate_hash is not None:
                distance = phash - _last_plate_hash
                if distance <= PLATE_HASH_THRESHOLD:
                    plate_changed = False  # Visually same plate — skip heavy work later

            if phash is not None and plate_changed:
                _last_plate_hash = phash

            det_payload = {
                "id": str(uuid.uuid4())[:8],
                "label": "license plate",
                "confidence": 0.95,
                "box": {
                    "x": (px1 / width) * 100,
                    "y": (py1 / height) * 100,
                    "width": (pw / width) * 100,
                    "height": (ph / height) * 100
                },
                "plate_changed": bool(plate_changed),
            }

            # Always send the crop so the UI can display it;
            # plate_changed=False signals the future text-extraction layer to skip the API call.
            if b64_crop:
                det_payload["plate_crop"] = b64_crop

            active.append(det_payload)

        try:
            r = requests.post(API_URL, json={"detections": active}, timeout=DETECTIONS_POST_TIMEOUT)
            if r.status_code == 200:
                data = r.json()
                if 'detection_fps' in data:
                    FPS_LIMIT = float(data['detection_fps'])
                if 'face_match_threshold' in data:
                    FACE_HASH_THRESHOLD = int(data['face_match_threshold'])
            else:
                print(f"Detection API error: status={r.status_code}")
        except Exception as exc:
            print(f"Detection API post failed: {exc}")

if __name__ == "__main__":
    while True:
        try:
            main()
        except KeyboardInterrupt: break
        except Exception as e:
            print(f"Error: {e}")
            time.sleep(2)
