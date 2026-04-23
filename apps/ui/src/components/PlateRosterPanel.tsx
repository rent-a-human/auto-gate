import React, { useEffect, useState } from 'react';
import type { Detection } from './DetectionOverlay';

interface PlateRosterPanelProps {
  detections: Detection[];
  plateNameOverrides?: Record<string, string>;
  hiddenPlateIds?: string[];
  onPlateNamed?: (plateIds: string[], plateName: string) => void;
  onPlateDismissed?: (plateId: string) => void;
}

interface PlateEntry {
  id: string;
  name: string;
  crop_b64?: string;
  first_seen?: string;
}

interface PlateCard {
  id: string;
  name: string;
  crop: string | null;
  firstSeen: string | null;
}

interface SavePlateResponse {
  ok: boolean;
  merged?: boolean;
  removedPlateId?: string;
  plate?: {
    id: string;
    name: string;
  };
}

const PLATE_API_BASE = 'http://127.0.0.1:8082/api/plates';
const MAX_PLATE_CARDS = 6;

function normalizePlateName(name: string): string {
  return name.toUpperCase().split('').filter((char) => /[A-Z0-9]/.test(char)).join('');
}

function mergePlateCards(current: PlateCard[], incoming: PlateCard[]): PlateCard[] {
  if (incoming.length === 0) {
    return current;
  }

  const next = [...current];

  for (const plate of incoming) {
    const existingIndex = next.findIndex((entry) => entry.id === plate.id);
    const mergedPlate = existingIndex >= 0
      ? {
          ...next[existingIndex],
          ...plate,
          crop: plate.crop ?? next[existingIndex].crop,
          firstSeen: next[existingIndex].firstSeen ?? plate.firstSeen,
        }
      : plate;

    if (existingIndex >= 0) {
      next.splice(existingIndex, 1);
    }
    next.unshift(mergedPlate);
  }

  return next.slice(0, MAX_PLATE_CARDS);
}

export const PlateRosterPanel: React.FC<PlateRosterPanelProps> = ({
  detections,
  plateNameOverrides = {},
  hiddenPlateIds = [],
  onPlateNamed,
  onPlateDismissed,
}) => {
  const [plates, setPlates] = useState<PlateCard[]>([]);
  const [editingPlateId, setEditingPlateId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  useEffect(() => {
    let cancelled = false;

    const loadPlates = async () => {
      try {
        const response = await fetch(PLATE_API_BASE);
        if (!response.ok) {
          throw new Error(`Failed to load plates: ${response.status}`);
        }

        const data: PlateEntry[] = await response.json();
        if (cancelled) {
          return;
        }

        const initialCards = data
          .filter((plate) => !hiddenPlateIds.includes(plate.id))
          .slice(-MAX_PLATE_CARDS)
          .map((plate) => ({
            id: plate.id,
            name: plateNameOverrides[plate.id] ?? plate.name,
            crop: plate.crop_b64 ?? null,
            firstSeen: plate.first_seen ?? null,
          }));

        setPlates((current) => mergePlateCards(current, initialCards));
      } catch (error) {
        console.error(error);
      }
    };

    loadPlates();

    return () => {
      cancelled = true;
    };
  }, [hiddenPlateIds, plateNameOverrides]);

  useEffect(() => {
    const plateDetections = detections
      .filter((det) => det.plate_id)
      .map((det) => ({
        id: det.plate_id as string,
        name: plateNameOverrides[det.plate_id as string] ?? det.plate_name ?? det.label,
        crop: det.plate_crop ?? null,
        firstSeen: null,
      }))
      .filter((det) => !hiddenPlateIds.includes(det.id));

    if (plateDetections.length === 0) {
      return;
    }

    setPlates((current) => mergePlateCards(current, plateDetections));
  }, [detections, hiddenPlateIds, plateNameOverrides]);

  useEffect(() => {
    if (hiddenPlateIds.length === 0) {
      return;
    }

    setPlates((current) => current.filter((plate) => !hiddenPlateIds.includes(plate.id)));
  }, [hiddenPlateIds]);

  const savePlateName = async (plateId: string, rawName: string) => {
    const normalizedName = normalizePlateName(rawName);
    setEditingPlateId(null);
    setDraftName('');

    if (!normalizedName) {
      return;
    }

    try {
      const response = await fetch(`${PLATE_API_BASE}/${plateId}/name`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: normalizedName }),
      });

      if (!response.ok) {
        throw new Error(`Failed to save plate name: ${response.status}`);
      }

      const data: SavePlateResponse = await response.json();
      const resolvedPlateId = data.plate?.id ?? plateId;
      const resolvedPlateName = data.plate?.name ?? normalizedName;
      const resolvedPlateIds = Array.from(
        new Set([plateId, data.removedPlateId, resolvedPlateId].filter(Boolean) as string[])
      );

      setPlates((current) => current.filter((plate) => !resolvedPlateIds.includes(plate.id)));
      onPlateNamed?.(resolvedPlateIds, resolvedPlateName);
    } catch (error) {
      console.error(error);
    }
  };

  const dismissPlate = async (plateId: string) => {
    setEditingPlateId(null);
    setDraftName('');
    setPlates((current) => current.filter((plate) => plate.id !== plateId));
    onPlateDismissed?.(plateId);

    try {
      const response = await fetch(`${PLATE_API_BASE}/${plateId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error(`Failed to delete plate: ${response.status}`);
      }
    } catch (error) {
      console.error(error);
    }
  };

  if (plates.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none absolute bottom-56 left-4 z-30 w-72 max-w-[calc(100vw-2rem)]">
      <div className="glass-panel pointer-events-auto flex flex-col gap-2 !rounded-xl !p-3">
        <div className="flex items-center justify-between">
          <span className="panel-title !mb-0">Plate Roster</span>
          <span className="data-mono text-[10px] text-white/35">{plates.length}/6</span>
        </div>

        <div className="flex flex-col gap-2">
          {plates.map((plate) => {
            const isEditing = editingPlateId === plate.id;

            return (
              <div
                key={plate.id}
                role="button"
                tabIndex={0}
                className="relative flex w-full items-center gap-3 rounded-xl border border-white/10 bg-black/35 p-2 text-left transition hover:border-[var(--glass-border-hover)] hover:bg-black/50"
                onClick={() => {
                  if (isEditing) {
                    return;
                  }
                  setEditingPlateId(plate.id);
                  setDraftName(plate.name);
                }}
                onKeyDown={(event) => {
                  if (isEditing) {
                    return;
                  }
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setEditingPlateId(plate.id);
                    setDraftName(plate.name);
                  }
                }}
              >
                <button
                  type="button"
                  aria-label={`Dismiss ${plate.id}`}
                  className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-red-400/40 bg-black/60 text-xs font-bold text-red-300 transition hover:bg-red-500/20 hover:text-red-100"
                  onClick={(event) => {
                    event.stopPropagation();
                    void dismissPlate(plate.id);
                  }}
                >
                  X
                </button>
                <div className="h-[60px] w-[92px] overflow-hidden rounded-lg border border-yellow-400/25 bg-black/60">
                  {plate.crop ? (
                    <img
                      src={`data:image/jpeg;base64,${plate.crop}`}
                      alt={plate.name}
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
                      onBlur={() => void savePlateName(plate.id, draftName)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.currentTarget.blur();
                        } else if (event.key === 'Escape') {
                          setEditingPlateId(null);
                          setDraftName('');
                        }
                      }}
                      className="w-full rounded-md border border-white/15 bg-black/60 px-2 py-1 text-sm text-white outline-none transition focus:border-yellow-400"
                    />
                  ) : (
                    <>
                      <div className="truncate text-sm font-semibold text-yellow-200">
                        {plate.name}
                      </div>
                      <div className="data-mono mt-1 text-[10px] uppercase tracking-[0.16em] text-white/28">
                        ID {plate.id}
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
