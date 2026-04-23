import React, { useEffect, useMemo, useState } from 'react';

export interface Detection {
  id: string;
  label: string;
  confidence: number;
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  text?: string;
  /** Base64-encoded JPEG of the cropped plate region */
  plate_crop?: string;
  /** False when the plate is visually identical to the previous frame (dedup) */
  plate_changed?: boolean;
  plate_id?: string;
  plate_name?: string;
  plate_allowed?: boolean;
  plate_house_number?: string;
  plate_registry_match?: boolean;
  face_id?: string;
  face_name?: string;
  face_crop?: string;
  face_changed?: boolean;
}

interface DetectionOverlayProps {
  detections: Detection[];
  faceNameOverrides?: Record<string, string>;
  hiddenFaceIds?: string[];
  plateNameOverrides?: Record<string, string>;
}

interface PersistedKnownFace {
  key: string;
  label: string;
  confidence: number;
  box: Detection['box'];
  lastSeenAt: number;
}

const UNKNOWN_FACE_NAME = 'UNKNOWN PERSON';
const UNKNOWN_PLATE_NAME = 'UNKNOWNPLATE';
const KNOWN_FACE_TTL_MS = 4000;
const FACE_UNKNOWN_STROKE = '#00ff88';
const FACE_UNKNOWN_BG = 'rgba(0, 50, 20, 0.8)';
const FACE_KNOWN_STROKE = '#4da3ff';
const FACE_KNOWN_BG = 'rgba(15, 55, 120, 0.82)';
const PLATE_UNKNOWN_STROKE = '#FFD700';
const PLATE_UNKNOWN_BG = 'rgba(100, 80, 0, 0.8)';
const PLATE_KNOWN_STROKE = '#ff9f1a';
const PLATE_KNOWN_BG = 'rgba(110, 48, 0, 0.84)';
const PLATE_ALLOWED_STROKE = '#38d66b';
const PLATE_ALLOWED_BG = 'rgba(12, 84, 28, 0.84)';
const PLATE_DENIED_STROKE = '#ff4d4f';
const PLATE_DENIED_BG = 'rgba(110, 12, 16, 0.84)';

function normalizeFaceName(name: string | undefined): string {
  return (name ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function resolveFaceName(det: Detection, faceNameOverrides: Record<string, string>): string | undefined {
  if (det.face_id && faceNameOverrides[det.face_id]) {
    return faceNameOverrides[det.face_id];
  }
  return det.face_name;
}

function resolvePlateName(det: Detection, plateNameOverrides: Record<string, string>): string | undefined {
  if (det.plate_id && plateNameOverrides[det.plate_id]) {
    return plateNameOverrides[det.plate_id];
  }
  return det.plate_name;
}

function normalizePlateName(name: string | undefined): string {
  return (name ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const DetectionOverlay: React.FC<DetectionOverlayProps> = ({
  detections,
  faceNameOverrides = {},
  hiddenFaceIds = [],
  plateNameOverrides = {},
}) => {
  const [persistedKnownFaces, setPersistedKnownFaces] = useState<Record<string, PersistedKnownFace>>({});
  const hiddenFaceIdSet = useMemo(() => new Set(hiddenFaceIds), [hiddenFaceIds]);

  useEffect(() => {
    const now = Date.now();
    const currentKnownFaces = detections
      .filter((det) => det.label.toLowerCase() === 'person (face)' && (!det.face_id || !hiddenFaceIdSet.has(det.face_id)))
      .map((det) => {
        const faceName = normalizeFaceName(resolveFaceName(det, faceNameOverrides));
        if (!faceName || faceName === UNKNOWN_FACE_NAME) {
          return null;
        }

        return {
          key: det.face_id ?? faceName,
          label: faceName,
          confidence: det.confidence,
          box: det.box,
          lastSeenAt: now,
        };
      })
      .filter((face): face is PersistedKnownFace => Boolean(face));

    setPersistedKnownFaces((current) => {
      const next: Record<string, PersistedKnownFace> = {};

      for (const [key, face] of Object.entries(current)) {
        if ((now - face.lastSeenAt) <= KNOWN_FACE_TTL_MS) {
          next[key] = face;
        }
      }

      for (const face of currentKnownFaces) {
        next[face.key] = face;
      }

      return next;
    });
  }, [detections, faceNameOverrides, hiddenFaceIdSet]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      setPersistedKnownFaces((current) => {
        const nextEntries = Object.entries(current).filter(([, face]) => (now - face.lastSeenAt) <= KNOWN_FACE_TTL_MS);
        if (nextEntries.length === Object.keys(current).length) {
          return current;
        }
        return Object.fromEntries(nextEntries);
      });
    }, 500);

    return () => window.clearInterval(intervalId);
  }, []);

  const renderedDetections = useMemo(() => {
    const now = Date.now();
    const items: Array<{
      key: string;
      label: string;
      confidence: number;
      box: Detection['box'];
      strokeColor: string;
      bgColor: string;
    }> = [];

    for (const det of detections) {
      const normalizedLabel = det.label.toLowerCase();
      if (!['potential plate', 'potential person/animal', 'rectangle', 'person (face)', 'license plate'].includes(normalizedLabel)) {
        continue;
      }

      if (det.face_id && hiddenFaceIdSet.has(det.face_id)) {
        continue;
      }

      if (normalizedLabel === 'person (face)') {
        const faceName = normalizeFaceName(resolveFaceName(det, faceNameOverrides)) || UNKNOWN_FACE_NAME;

        if (faceName === UNKNOWN_FACE_NAME) {
          items.push({
            key: det.id,
            label: faceName,
            confidence: det.confidence,
            box: det.box,
            strokeColor: FACE_UNKNOWN_STROKE,
            bgColor: FACE_UNKNOWN_BG,
          });
          continue;
        }

        items.push({
          key: `live-known-${det.face_id ?? det.id}`,
          label: faceName,
          confidence: det.confidence,
          box: det.box,
          strokeColor: FACE_KNOWN_STROKE,
          bgColor: FACE_KNOWN_BG,
        });
        continue;
      }

      const isPlate = normalizedLabel === 'license plate';
      const resolvedPlateName = isPlate ? resolvePlateName(det, plateNameOverrides) : undefined;
      const normalizedPlateName = normalizePlateName(resolvedPlateName);
      const isKnownPlate = isPlate && Boolean(normalizedPlateName) && normalizedPlateName !== UNKNOWN_PLATE_NAME;
      const plateLabel = isPlate ? (resolvedPlateName ?? det.label) : det.label;
      const plateStrokeColor = !isPlate
        ? FACE_UNKNOWN_STROKE
        : !isKnownPlate
          ? PLATE_UNKNOWN_STROKE
          : det.plate_allowed === true
            ? PLATE_ALLOWED_STROKE
            : det.plate_allowed === false
              ? PLATE_DENIED_STROKE
              : PLATE_KNOWN_STROKE;
      const plateBgColor = !isPlate
        ? FACE_UNKNOWN_BG
        : !isKnownPlate
          ? PLATE_UNKNOWN_BG
          : det.plate_allowed === true
            ? PLATE_ALLOWED_BG
            : det.plate_allowed === false
              ? PLATE_DENIED_BG
              : PLATE_KNOWN_BG;
      items.push({
        key: det.id,
        label: plateLabel,
        confidence: det.confidence,
        box: det.box,
        strokeColor: plateStrokeColor,
        bgColor: plateBgColor,
      });
    }

    for (const [key, face] of Object.entries(persistedKnownFaces)) {
      if ((now - face.lastSeenAt) > KNOWN_FACE_TTL_MS) {
        continue;
      }
      items.push({
        key: `known-${key}`,
        label: face.label,
        confidence: face.confidence,
        box: face.box,
        strokeColor: FACE_KNOWN_STROKE,
        bgColor: FACE_KNOWN_BG,
      });
    }

    return items;
  }, [detections, faceNameOverrides, hiddenFaceIdSet, persistedKnownFaces, plateNameOverrides]);

  return (
    <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full"
      >
        {renderedDetections.map((det) => {
            const displayLabel = det.label;

            return (
              <g key={det.key}>
                {/* Bounding Box */}
                <rect
                  x={det.box.x}
                  y={det.box.y}
                  width={det.box.width}
                  height={det.box.height}
                  fill="none"
                  stroke={det.strokeColor}
                  strokeWidth="0.5"
                  className="transition-all duration-300 ease-out"
                  style={{ filter: `drop-shadow(0 0 4px ${det.strokeColor})` }}
                />
                
                {/* Corners/Brackets feel more "techy" */}
                <path
                  d={`M ${det.box.x} ${det.box.y + 2} V ${det.box.y} H ${det.box.x + 2}`}
                  fill="none"
                  stroke={det.strokeColor}
                  strokeWidth="1"
                />
                <path
                  d={`M ${det.box.x + det.box.width - 2} ${det.box.y} H ${det.box.x + det.box.width} V ${det.box.y + 2}`}
                  fill="none"
                  stroke={det.strokeColor}
                  strokeWidth="1"
                />
                <path
                  d={`M ${det.box.x} ${det.box.y + det.box.height - 2} V ${det.box.y + det.box.height} H ${det.box.x + 2}`}
                  fill="none"
                  stroke={det.strokeColor}
                  strokeWidth="1"
                />
                <path
                  d={`M ${det.box.x + det.box.width - 2} ${det.box.y + det.box.height} H ${det.box.x + det.box.width} V ${det.box.y + det.box.height - 2}`}
                  fill="none"
                  stroke={det.strokeColor}
                  strokeWidth="1"
                />

                {/* Label Background */}
                <rect
                  x={det.box.x}
                  y={det.box.y - 4}
                  width={Math.min(34, (displayLabel.length + 5) * 1.5)}
                  height="3.5"
                  fill={det.bgColor}
                  stroke={det.strokeColor}
                  strokeWidth="0.2"
                  rx="0.5"
                />

                {/* Label Text */}
                <text
                  x={det.box.x + 1}
                  y={det.box.y - 1.5}
                  fill={det.strokeColor}
                  fontSize="2.2"
                  fontFamily="monospace"
                  fontWeight="bold"
                  style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}
                >
                  {displayLabel} {(det.confidence * 100).toFixed(0)}%
                </text>
              </g>
            );
          })}
      </svg>
    </div>
  );
};
