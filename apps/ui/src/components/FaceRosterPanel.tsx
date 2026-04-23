import React, { useEffect, useState } from 'react';
import type { Detection } from './DetectionOverlay';

interface FaceRosterPanelProps {
  detections: Detection[];
  faceNameOverrides?: Record<string, string>;
  onFaceNamed?: (faceId: string, faceName: string) => void;
  hiddenFaceIds?: string[];
  onFaceDismissed?: (faceId: string) => void;
}

interface FaceEntry {
  id: string;
  name: string;
  crop_b64?: string;
  first_seen?: string;
}

interface FaceCard {
  id: string;
  name: string;
  crop: string | null;
  firstSeen: string | null;
}

const FACE_API_BASE = 'http://127.0.0.1:8082/api/faces';
const MAX_FACE_CARDS = 6;
const UNKNOWN_FACE_NAME = 'UNKNOWN PERSON';

interface SaveFaceResponse {
  ok: boolean;
  merged?: boolean;
  removedFaceId?: string;
  face?: {
    id: string;
    name: string;
  };
}

function mergeFaceCards(current: FaceCard[], incoming: FaceCard[]): FaceCard[] {
  if (incoming.length === 0) {
    return current;
  }

  const next = [...current];

  for (const face of incoming) {
    const existingIndex = next.findIndex((entry) => entry.id === face.id);
    const mergedFace = existingIndex >= 0
      ? {
          ...next[existingIndex],
          ...face,
          crop: face.crop ?? next[existingIndex].crop,
          firstSeen: next[existingIndex].firstSeen ?? face.firstSeen,
        }
      : face;

    if (existingIndex >= 0) {
      next.splice(existingIndex, 1);
    }
    next.unshift(mergedFace);
  }

  return next.slice(0, MAX_FACE_CARDS);
}

function normalizeFaceName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toUpperCase();
}

export const FaceRosterPanel: React.FC<FaceRosterPanelProps> = ({
  detections,
  faceNameOverrides = {},
  onFaceNamed,
  hiddenFaceIds = [],
  onFaceDismissed,
}) => {
  const [faces, setFaces] = useState<FaceCard[]>([]);
  const [editingFaceId, setEditingFaceId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  useEffect(() => {
    let cancelled = false;

    const loadFaces = async () => {
      try {
        const response = await fetch(FACE_API_BASE);
        if (!response.ok) {
          throw new Error(`Failed to load faces: ${response.status}`);
        }

        const data: FaceEntry[] = await response.json();
        if (cancelled) {
          return;
        }

        const initialCards = data
          .filter((face) => !hiddenFaceIds.includes(face.id))
          .filter((face) => (faceNameOverrides[face.id] ?? face.name ?? UNKNOWN_FACE_NAME) === UNKNOWN_FACE_NAME)
          .slice(-MAX_FACE_CARDS)
          .map((face) => ({
            id: face.id,
            name: face.name || UNKNOWN_FACE_NAME,
            crop: face.crop_b64 ?? null,
            firstSeen: face.first_seen ?? null,
          }));

        setFaces((current) => mergeFaceCards(current, initialCards));
      } catch (error) {
        console.error(error);
      }
    };

    loadFaces();

    return () => {
      cancelled = true;
    };
  }, [faceNameOverrides, hiddenFaceIds]);

  useEffect(() => {
    const faceDetections = detections
      .filter((det) => det.face_id)
      .map((det) => ({
        id: det.face_id as string,
        name: faceNameOverrides[det.face_id as string] ?? det.face_name ?? UNKNOWN_FACE_NAME,
        crop: det.face_crop ?? null,
        firstSeen: null,
      }))
      .filter((det) => !hiddenFaceIds.includes(det.id))
      .filter((det) => det.name === UNKNOWN_FACE_NAME);

    if (faceDetections.length === 0) {
      return;
    }

    setFaces((current) => mergeFaceCards(current, faceDetections));
  }, [detections, faceNameOverrides, hiddenFaceIds]);

  useEffect(() => {
    if (Object.keys(faceNameOverrides).length === 0) {
      return;
    }

    setFaces((current) => current.filter((face) => !faceNameOverrides[face.id]));
  }, [faceNameOverrides]);

  useEffect(() => {
    if (hiddenFaceIds.length === 0) {
      return;
    }

    setFaces((current) => current.filter((face) => !hiddenFaceIds.includes(face.id)));
  }, [hiddenFaceIds]);

  const saveFaceName = async (faceId: string, rawName: string) => {
    const normalizedName = normalizeFaceName(rawName);
    setEditingFaceId(null);
    setDraftName('');

    if (!normalizedName || normalizedName === UNKNOWN_FACE_NAME) {
      return;
    }

    try {
      const response = await fetch(`${FACE_API_BASE}/${faceId}/name`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: normalizedName }),
      });

      if (!response.ok) {
        throw new Error(`Failed to save face name: ${response.status}`);
      }

      const data: SaveFaceResponse = await response.json();
      setFaces((current) => current.filter((face) => face.id !== faceId && face.id !== data.removedFaceId));
      onFaceNamed?.(faceId, data.face?.name ?? normalizedName);
    } catch (error) {
      console.error(error);
    }
  };

  const dismissFace = async (faceId: string) => {
    setEditingFaceId(null);
    setDraftName('');
    setFaces((current) => current.filter((face) => face.id !== faceId));
    onFaceDismissed?.(faceId);

    try {
      const response = await fetch(`${FACE_API_BASE}/${faceId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error(`Failed to delete face: ${response.status}`);
      }
    } catch (error) {
      console.error(error);
    }
  };

  if (faces.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none absolute bottom-56 right-4 z-30 w-72 max-w-[calc(100vw-2rem)]">
      <div className="glass-panel pointer-events-auto flex flex-col gap-2 !rounded-xl !p-3">
        <div className="flex items-center justify-between">
          <span className="panel-title !mb-0">Face Roster</span>
          <span className="data-mono text-[10px] text-white/35">{faces.length}/6</span>
        </div>

        <div className="flex flex-col gap-2">
          {faces.map((face) => {
            const isUnknown = face.name === UNKNOWN_FACE_NAME;
            const isEditing = editingFaceId === face.id;

            return (
              <div
                key={face.id}
                role="button"
                tabIndex={0}
                className="relative flex w-full items-center gap-3 rounded-xl border border-white/10 bg-black/35 p-2 text-left transition hover:border-[var(--glass-border-hover)] hover:bg-black/50"
                onClick={() => {
                  if (isEditing) {
                    return;
                  }
                  setEditingFaceId(face.id);
                  setDraftName(face.name);
                }}
                onKeyDown={(event) => {
                  if (isEditing) {
                    return;
                  }
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setEditingFaceId(face.id);
                    setDraftName(face.name);
                  }
                }}
              >
                <button
                  type="button"
                  aria-label={`Dismiss ${face.id}`}
                  className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-red-400/40 bg-black/60 text-xs font-bold text-red-300 transition hover:bg-red-500/20 hover:text-red-100"
                  onClick={(event) => {
                    event.stopPropagation();
                    void dismissFace(face.id);
                  }}
                >
                  X
                </button>
                <div className="h-[60px] w-[60px] overflow-hidden rounded-lg border border-white/10 bg-black/60">
                  {face.crop ? (
                    <img
                      src={`data:image/jpeg;base64,${face.crop}`}
                      alt={face.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center data-mono text-[10px] text-white/25">
                      NO IMG
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <input
                      autoFocus
                      value={draftName}
                      onChange={(event) => setDraftName(event.target.value)}
                      onBlur={() => void saveFaceName(face.id, draftName)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.currentTarget.blur();
                        } else if (event.key === 'Escape') {
                          setEditingFaceId(null);
                          setDraftName('');
                        }
                      }}
                      className="w-full rounded-md border border-white/15 bg-black/60 px-2 py-1 text-sm text-white outline-none transition focus:border-[var(--accent-green)]"
                    />
                  ) : (
                    <>
                      <div
                        className={`truncate text-sm font-semibold ${isUnknown ? 'italic text-white/45' : 'text-white'}`}
                      >
                        {face.name}
                      </div>
                      <div className="data-mono mt-1 text-[10px] uppercase tracking-[0.16em] text-white/28">
                        ID {face.id}
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
