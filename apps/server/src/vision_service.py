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
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

try:
    import pytesseract
except Exception:
    pytesseract = None

XAI_API_KEY = os.getenv("XAI_API_KEY")

# Configuration
STREAM_URL = "http://127.0.0.1:8081/stream"
API_URL = "http://127.0.0.1:8082/detections"
FPS_LIMIT = 12           # Reduced to 12 as requested
DETECTIONS_POST_TIMEOUT = 1.0
VISION_MODE = "all"
CONFIRM_FRAMES = 2      # Frames needed to reveal a new object
MAX_MISSING_TIME = 2.0  # Reduced to quickly clear stale records on refresh
SMOOTHING_FACTOR = 0.5   # Coordinate smoothing (0-1, lower is smoother)
FACE_DB_PATH = Path(__file__).resolve().parent.parent / "config" / "faces_db.json"
PLATE_DB_PATH = Path(__file__).resolve().parent.parent / "config" / "plates_db.json"
FACE_HASH_THRESHOLD = 12
FACE_DB_RELOAD_SECONDS = 1
UNKNOWN_FACE_NAME = "UNKNOWN PERSON"
DISMISSED_FACE_NAME = "__DISMISSED__"
FACE_SAMPLE_STACK_DISTANCE = 3
MAX_FACE_SAMPLES = 24
PLATE_DB_RELOAD_SECONDS = 1
PLATE_IDENTITY_THRESHOLD = 12
MIN_PLATE_CHARS = 4
UNKNOWN_PLATE_NAME = "UNKNOWN PLATE"
PLATE_SAMPLE_STACK_DISTANCE = 4

# Plate deduplication
PLATE_HASH_THRESHOLD = 8   # Max Hamming distance to consider plates "the same"
_last_plate_hash = None    # imagehash of the last plate crop we sent
_grok_requests_count = 0   # Total Grok API calls made

# Padding (pixels) added around the detected plate bounding box before cropping
PLATE_PAD_H = 40   # horizontal — extra width to capture full plate numbers
PLATE_PAD_V = 10   # vertical   — small buffer top/bottom


def normalize_plate_crop(crop_bgr):
    if crop_bgr is None or crop_bgr.size == 0:
        return None

    crop = crop_bgr.copy()
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    yellow_mask = cv2.inRange(hsv, np.array([10, 35, 55]), np.array([45, 255, 255]))
    yellow_mask = cv2.morphologyEx(yellow_mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))

    coords = cv2.findNonZero(yellow_mask)
    if coords is not None:
        x, y, w, h = cv2.boundingRect(coords)
        if w > 20 and h > 10:
            crop = crop[y:y+h, x:x+w]
            hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
            yellow_mask = cv2.inRange(hsv, np.array([10, 35, 55]), np.array([45, 255, 255]))
            yellow_mask = cv2.morphologyEx(yellow_mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (3, 3), 0)
    gray = cv2.equalizeHist(gray)
    gray = cv2.resize(gray, (192, 64), interpolation=cv2.INTER_CUBIC)
    yellow_mask = cv2.resize(yellow_mask, (192, 64), interpolation=cv2.INTER_NEAREST)

    letter_mask = cv2.adaptiveThreshold(
        gray,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV,
        31,
        12,
    )
    yellow_mask = cv2.dilate(yellow_mask, np.ones((3, 3), np.uint8), iterations=1)
    if cv2.countNonZero(yellow_mask) > 0:
        letter_mask = cv2.bitwise_and(letter_mask, yellow_mask)

    letter_mask = cv2.morphologyEx(letter_mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    letter_mask = cv2.morphologyEx(letter_mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    return letter_mask


def compute_plate_hash(crop_bgr):
    normalized = normalize_plate_crop(crop_bgr)
    if normalized is None or normalized.size == 0:
        return None
    return imagehash.average_hash(Image.fromarray(normalized))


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


class PlateDatabase:
    def __init__(self, db_path):
        self.db_path = Path(db_path)
        self.entries = []
        self.last_reload_at = 0.0
        self._load(force=True)

    def _ensure_file(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.db_path.exists():
            self.db_path.write_text("[]", encoding="utf-8")

    def _normalize_name(self, name):
        normalized = "".join(ch for ch in str(name or "").upper() if ch.isalnum())
        return normalized

    def _rehash_crop(self, crop_b64, fallback_hash_hex=None):
        if not crop_b64:
            return fallback_hash_hex
        try:
            crop_bytes = base64.b64decode(crop_b64)
            crop_array = np.frombuffer(crop_bytes, np.uint8)
            crop = cv2.imdecode(crop_array, cv2.IMREAD_COLOR)
            if crop is None or crop.size == 0:
                return fallback_hash_hex
            phash = compute_plate_hash(crop)
            return str(phash) if phash is not None else fallback_hash_hex
        except Exception:
            return fallback_hash_hex

    def _sample_from_fields(self, entry):
        phash_hex = self._rehash_crop(entry.get("crop_b64"), entry.get("phash_hex"))
        crop_b64 = entry.get("crop_b64")
        if not phash_hex or not crop_b64:
            return None
        return {
            "phash_hex": phash_hex,
            "crop_b64": crop_b64,
            "seen_at": entry.get("first_seen"),
        }

    def _get_samples(self, entry):
        samples = []
        if isinstance(entry.get("samples"), list):
            for sample in entry["samples"]:
                if not isinstance(sample, dict):
                    continue
                phash_hex = self._rehash_crop(sample.get("crop_b64"), sample.get("phash_hex"))
                crop_b64 = sample.get("crop_b64")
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
        first_seen = entry.get("first_seen") or (
            samples[0].get("seen_at") if samples else datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        )
        normalized_name = self._normalize_name(entry.get("name"))
        return {
            "id": entry.get("id") or str(uuid.uuid4())[:8],
            "name": normalized_name,
            "first_seen": first_seen,
            "samples": samples,
            "phash_hex": latest_sample["phash_hex"] if latest_sample else entry.get("phash_hex"),
            "crop_b64": latest_sample["crop_b64"] if latest_sample else entry.get("crop_b64"),
        }

    def _load(self, force=False):
        now = time.time()
        if not force and (now - self.last_reload_at) < PLATE_DB_RELOAD_SECONDS:
            return
        self._ensure_file()
        try:
            raw = json.loads(self.db_path.read_text(encoding="utf-8"))
            if not isinstance(raw, list):
                raw = []
        except Exception as exc:
            print(f"Plate DB read error: {exc}")
            raw = []
        self.entries = [
            self._normalize_entry(entry)
            for entry in raw
            if isinstance(entry, dict) and self._normalize_name(entry.get("name"))
        ]
        self.last_reload_at = now

    def save(self):
        self.entries = [
            self._normalize_entry(entry)
            for entry in self.entries
            if self._normalize_name(entry.get("name"))
        ]
        self._ensure_file()
        self.db_path.write_text(json.dumps(self.entries, indent=2), encoding="utf-8")
        self.last_reload_at = time.time()

    def find_by_name(self, plate_name):
        normalized_name = self._normalize_name(plate_name)
        for entry in self.entries:
            if entry.get("name") == normalized_name:
                return entry
        return None

    def find_match(self, phash):
        self._load()
        best_entry = None
        best_distance = None
        for entry in self.entries:
            for sample in self._get_samples(entry):
                try:
                    distance = phash - imagehash.hex_to_hash(sample["phash_hex"])
                except Exception:
                    continue
                if best_distance is None or distance < best_distance:
                    best_entry = entry
                    best_distance = distance

        if best_entry is None or best_distance is None or best_distance > PLATE_IDENTITY_THRESHOLD:
            return None, best_distance

        return best_entry, best_distance

    def append_sample(self, plate_id, plate_name, phash, crop_b64):
        self._load(force=True)
        normalized_name = self._normalize_name(plate_name)
        phash_hex = str(phash)
        seen_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

        for entry in self.entries:
            if entry.get("id") != plate_id:
                continue
            if normalized_name:
                entry["name"] = normalized_name
            samples = self._get_samples(entry)
            for sample in samples:
                try:
                    if phash - imagehash.hex_to_hash(sample["phash_hex"]) <= PLATE_SAMPLE_STACK_DISTANCE:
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

    def register_or_merge(self, plate_name, phash, crop_b64):
        self._load(force=True)
        normalized_name = self._normalize_name(plate_name)
        if len(normalized_name) < MIN_PLATE_CHARS:
            return None

        existing = self.find_by_name(normalized_name)
        if existing:
            return self.append_sample(existing["id"], normalized_name, phash, crop_b64)

        first_seen = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        entry = {
            "id": str(uuid.uuid4())[:8],
            "name": normalized_name,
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


def encode_plate_crop(frame_bgr, x, y, w, h):
    crop = frame_bgr[y:y+h, x:x+w]
    if crop.size == 0:
        return None, None
    ok, buf = cv2.imencode('.jpg', crop, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        return None, None
    b64 = base64.b64encode(buf.tobytes()).decode('utf-8')
    phash = compute_plate_hash(crop)
    return b64, phash


def extract_plate_text_grok(image_b64):
    global _grok_requests_count
    if not XAI_API_KEY:
        print("XAI_API_KEY not found in environment")
        return None, None

    _grok_requests_count += 1

    headers = {
        "Authorization": f"Bearer {XAI_API_KEY}",
        "Content-Type": "application/json"
    }

    payload = {
        "model": "grok-vision-beta",
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "What is the license plate number in this image? Return ONLY the alphanumeric characters, nothing else. If you are not sure, try your best but keep it concise."},
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:image/jpeg;base64,{image_b64}"
                        }
                    }
                ]
            }
        ],
        "temperature": 0
    }

    try:
        response = requests.post("https://api.x.ai/v1/chat/completions", headers=headers, json=payload, timeout=8)
        if response.status_code == 200:
            result = response.json()
            text = result['choices'][0]['message']['content'].strip().upper()
            # Basic validation: remove whitespace and non-alphanumeric
            text = "".join(ch for ch in text if ch.isalnum())
            if len(text) >= MIN_PLATE_CHARS:
                print(f"Grok OCR success: {text}")
                return text, 0.95
        else:
            print(f"Grok API error: {response.status_code} {response.text}")
    except Exception as e:
        print(f"Grok API failed: {e}")

    return None, None


def extract_plate_text(frame_bgr, x, y, w, h):
    if pytesseract is None:
        return None, None

    crop = frame_bgr[y:y+h, x:x+w]
    if crop.size == 0:
        return None, None

    letter_mask = normalize_plate_crop(crop)
    if letter_mask is None:
        return None, None

    ocr_img = cv2.bitwise_not(letter_mask)
    ocr_img = cv2.copyMakeBorder(ocr_img, 12, 12, 12, 12, cv2.BORDER_CONSTANT, value=255)
    config = "--psm 7 -c tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    try:
        data = pytesseract.image_to_data(
            ocr_img,
            config=config,
            output_type=pytesseract.Output.DICT,
        )
    except Exception as exc:
        print(f"Plate OCR failed: {exc}")
        return None, None

    text_parts = []
    confidences = []
    for text, conf in zip(data.get("text", []), data.get("conf", [])):
        normalized_text = "".join(ch for ch in str(text).upper() if ch.isalnum())
        if normalized_text:
            text_parts.append(normalized_text)
        try:
            conf_value = float(conf)
        except Exception:
            continue
        if conf_value >= 0:
            confidences.append(conf_value)

    normalized = "".join(text_parts)
    if len(normalized) < MIN_PLATE_CHARS:
        return None, None

    ocr_confidence = (sum(confidences) / len(confidences) / 100.0) if confidences else 0.0
    return normalized, max(0.0, min(1.0, ocr_confidence))


def compute_face_confidence(distance):
    if distance is None:
        return 0.0
    threshold = max(1, float(FACE_HASH_THRESHOLD))
    confidence = 1.0 - (float(distance) / threshold)
    return max(0.0, min(1.0, confidence))


def compute_plate_confidence(distance):
    if distance is None:
        return 0.0
    threshold = max(1, float(PLATE_IDENTITY_THRESHOLD))
    confidence = 1.0 - (float(distance) / threshold)
    return max(0.0, min(1.0, confidence))


def main():
    global FPS_LIMIT, FACE_HASH_THRESHOLD, VISION_MODE, _last_plate_hash
    print("Vision Service starting (v7: Plate Crop + Dedup, no OCR)...")
    face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    face_db = FaceDatabase(FACE_DB_PATH)
    plate_db = PlateDatabase(PLATE_DB_PATH)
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

        faces = []
        if VISION_MODE != "plates":
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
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
            b64_crop, phash = encode_plate_crop(frame, px1, py1, pw, ph)
            plate_id = None
            plate_name = None
            plate_confidence = 0.0

            plate_changed = True
            if phash is not None and _last_plate_hash is not None:
                distance = phash - _last_plate_hash
                if distance <= PLATE_HASH_THRESHOLD:
                    plate_changed = False  # Visually same plate — skip heavy work later

            if phash is not None and plate_changed:
                _last_plate_hash = phash

            if phash is not None and b64_crop:
                matched_plate, distance = plate_db.find_match(phash)
                if matched_plate:
                    plate_id = matched_plate["id"]
                    plate_name = matched_plate["name"]
                    plate_confidence = compute_plate_confidence(distance)
                    if plate_changed:
                        updated_plate = plate_db.append_sample(plate_id, plate_name, phash, b64_crop)
                        if updated_plate:
                            plate_name = updated_plate["name"]
                else:
                    # Choose OCR engine based on Vision Mode
                    if plate_changed:
                        if VISION_MODE == "ingreso":
                            ocr_name, ocr_confidence = extract_plate_text_grok(b64_crop)
                        else:
                            ocr_name, ocr_confidence = extract_plate_text(frame, px1, py1, pw, ph)
                        
                        if ocr_name:
                            new_plate = plate_db.register_or_merge(ocr_name, phash, b64_crop)
                            if new_plate:
                                plate_id = new_plate["id"]
                                plate_name = new_plate["name"]
                                plate_confidence = ocr_confidence

            det_payload = {
                "id": str(uuid.uuid4())[:8],
                "label": "license plate",
                "confidence": plate_confidence if plate_confidence > 0 else 0.45,
                "box": {
                    "x": (px1 / width) * 100,
                    "y": (py1 / height) * 100,
                    "width": (pw / width) * 100,
                    "height": (ph / height) * 100
                },
                "plate_changed": bool(plate_changed),
            }
            if plate_id:
                det_payload["plate_id"] = plate_id
            if plate_name:
                det_payload["plate_name"] = plate_name

            # Always send the crop so the UI can display it;
            # plate_changed=False signals the future text-extraction layer to skip the API call.
            if b64_crop:
                det_payload["plate_crop"] = b64_crop

            active.append(det_payload)

        try:
            payload = {
                "detections": active,
                "stats": {
                    "grok_requests": _grok_requests_count
                }
            }
            r = requests.post(API_URL, json=payload, timeout=DETECTIONS_POST_TIMEOUT)
            if r.status_code == 200:
                data = r.json()
                if 'detection_fps' in data:
                    FPS_LIMIT = float(data['detection_fps'])
                if 'face_match_threshold' in data:
                    FACE_HASH_THRESHOLD = int(data['face_match_threshold'])
                if 'vision_mode' in data:
                    if data['vision_mode'] == 'ingreso':
                        VISION_MODE = 'ingreso'
                    else:
                        VISION_MODE = "plates" if data['vision_mode'] == 'plates' else "all"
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
