import React, { useEffect, useRef, useState } from 'react';

interface PlateWidgetProps {
  plateCrop: string | null; // base64 JPEG string or null when no plate in frame
}

const FADE_OUT_DELAY_MS = 8000;

export const PlateWidget: React.FC<PlateWidgetProps> = ({ plateCrop }) => {
  const [displayCrop, setDisplayCrop] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!plateCrop) return; // plate gone — let the existing timer run out naturally

    // New plate detected — show immediately and reset fade timer
    setDisplayCrop(plateCrop);
    setVisible(true);

    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = setTimeout(() => {
      setVisible(false);
    }, FADE_OUT_DELAY_MS);
    // No cleanup here — we don't cancel the timer when the plate leaves frame.
    // The timer must be allowed to fire so the widget fades out naturally.
  }, [plateCrop]);

  // Cancel timer only on unmount
  useEffect(() => {
    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    };
  }, []);

  if (!displayCrop) return null;

  return (
    <div
      style={{
        position: 'absolute',
        top: '1rem',
        right: '1rem',
        zIndex: 30,
        width: '200px',
        transition: 'opacity 0.5s ease, transform 0.5s ease',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(-8px)',
        pointerEvents: 'none',
      }}
    >
      {/* Glass panel */}
      <div
        style={{
          background: 'rgba(10, 10, 20, 0.75)',
          border: '1px solid rgba(255, 215, 0, 0.45)',
          borderRadius: '8px',
          backdropFilter: 'blur(10px)',
          overflow: 'hidden',
          boxShadow: '0 0 18px rgba(255, 215, 0, 0.2), 0 4px 20px rgba(0,0,0,0.5)',
        }}
      >
        {/* Title bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 8px',
            borderBottom: '1px solid rgba(255, 215, 0, 0.25)',
            background: 'rgba(255, 215, 0, 0.08)',
          }}
        >
          {/* Pulsing indicator */}
          <span
            style={{
              display: 'inline-block',
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: '#FFD700',
              boxShadow: '0 0 6px #FFD700',
              animation: 'platePing 1.4s ease-in-out infinite',
            }}
          />
          <span
            style={{
              fontFamily: 'monospace',
              fontSize: '10px',
              fontWeight: 700,
              letterSpacing: '0.12em',
              color: '#FFD700',
              textTransform: 'uppercase',
            }}
          >
            Plate Detected
          </span>
        </div>

        {/* Plate image */}
        <div style={{ padding: '6px' }}>
          <img
            src={`data:image/jpeg;base64,${displayCrop}`}
            alt="Detected license plate"
            style={{
              width: '100%',
              height: 'auto',
              display: 'block',
              borderRadius: '4px',
              imageRendering: 'pixelated',
            }}
          />
        </div>
      </div>

      {/* Keyframe for the ping animation — injected once */}
      <style>{`
        @keyframes platePing {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.75); }
        }
      `}</style>
    </div>
  );
};
