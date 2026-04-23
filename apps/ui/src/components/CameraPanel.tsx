import React, { useMemo, useState } from 'react';
import { CameraOff } from 'lucide-react';
import { DetectionOverlay, Detection } from './DetectionOverlay';
import { PlateWidget } from './PlateWidget';
import { FaceRosterPanel } from './FaceRosterPanel';
import { PlateRosterPanel } from './PlateRosterPanel';

interface CameraPanelProps {
  streamUrl: string;
  fps: number;
  online: boolean;
  detections?: Detection[];
}

export const CameraPanel: React.FC<CameraPanelProps> = ({ streamUrl, fps, online, detections = [] }) => {
  const [faceNameOverrides, setFaceNameOverrides] = useState<Record<string, string>>({});
  const [hiddenFaceIds, setHiddenFaceIds] = useState<string[]>([]);
  const [plateNameOverrides, setPlateNameOverrides] = useState<Record<string, string>>({});
  const [hiddenPlateIds, setHiddenPlateIds] = useState<string[]>([]);

  // Pick the most-recently detected plate crop to show in the widget.
  // We take the first plate detection that carries a crop image.
  const latestPlateCrop = useMemo(() => {
    const plateDetection = detections.find(
      (d) => d.label.toLowerCase() === 'license plate' && d.plate_crop
    );
    return plateDetection?.plate_crop ?? null;
  }, [detections]);

  return (
    <div className="fixed inset-0 z-0 bg-black overflow-hidden">
      {!online ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-gray-600">
          <CameraOff size={80} />
          <span className="text-2xl font-bold tracking-widest">NO SIGNAL</span>
        </div>
      ) : (
        <div className="relative w-full h-full">
          <img
            src={streamUrl}
            alt="Scooter POV"
            className="w-full h-full object-cover"
          />
          <DetectionOverlay
            detections={detections}
            faceNameOverrides={faceNameOverrides}
            hiddenFaceIds={hiddenFaceIds}
            plateNameOverrides={plateNameOverrides}
          />

          {/* Plate crop widget — top-right corner */}
          <PlateWidget plateCrop={latestPlateCrop} />
          <PlateRosterPanel
            detections={detections}
            plateNameOverrides={plateNameOverrides}
            hiddenPlateIds={hiddenPlateIds}
            onPlateNamed={(plateIds, plateName) => {
              setPlateNameOverrides((current) => {
                const next = { ...current };
                for (const plateId of plateIds) {
                  next[plateId] = plateName;
                }
                return next;
              });
              setHiddenPlateIds((current) => {
                const next = new Set(current);
                for (const plateId of plateIds) {
                  next.add(plateId);
                }
                return Array.from(next);
              });
            }}
            onPlateDismissed={(plateId) => {
              setHiddenPlateIds((current) => (
                current.includes(plateId)
                  ? current
                  : [...current, plateId]
              ));
            }}
          />
          <FaceRosterPanel
            detections={detections}
            faceNameOverrides={faceNameOverrides}
            hiddenFaceIds={hiddenFaceIds}
            onFaceNamed={(faceId, faceName) => {
              setFaceNameOverrides((current) => ({
                ...current,
                [faceId]: faceName,
              }));
              setHiddenFaceIds((current) => current.filter((id) => id !== faceId));
            }}
            onFaceDismissed={(faceId) => {
              setHiddenFaceIds((current) => (
                current.includes(faceId)
                  ? current
                  : [...current, faceId]
              ));
            }}
          />
        </div>
      )}

      {/* FPS Badge */}
      <div className="absolute top-4 left-4 z-10">
        <div className="glass-panel !py-1 !px-3 !rounded-lg">
          <span className="data-mono text-[11px] text-green-400">{fps} FPS</span>
        </div>
      </div>
    </div>
  );
};
