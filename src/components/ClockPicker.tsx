import React, { useRef, useState } from "react";
import { pad } from "../utils";

interface ClockPickerProps {
  value: string; // "HH:MM" 24-hour
  onChange: (hhmm: string) => void;
}

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

export const ClockPicker: React.FC<ClockPickerProps> = ({ value, onChange }) => {
  const [mode, setMode] = useState<"hour" | "minute">("hour");
  const dialRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const [hStr, mStr] = (value || "10:00").split(":");
  const h24 = Number.isFinite(Number(hStr)) ? Number(hStr) : 10;
  const mins = Number.isFinite(Number(mStr)) ? Number(mStr) : 0;
  const isPM = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  function emit(nextH12: number, nextMins: number, nextPM: boolean) {
    let outH = nextH12 % 12;
    if (nextPM) outH += 12;
    onChange(`${pad(outH)}:${pad(nextMins)}`);
  }

  function handlePointerAngle(clientX: number, clientY: number, commitMode: boolean) {
    if (!dialRef.current) return;
    const rect = dialRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;

    if (mode === "hour") {
      const idx = Math.round(deg / 30) % 12;
      const nextH = HOURS[idx];
      emit(nextH, mins, isPM);
      if (commitMode) setMode("minute");
    } else {
      const snapped = (Math.round(deg / 6) % 60);
      emit(h12, snapped, isPM);
    }
  }

  const activeDeg = mode === "hour" ? (h12 % 12) * 30 : mins * 6;
  const rad = ((activeDeg - 90) * Math.PI) / 180;
  const handR = 76;
  const hx = 104 + Math.cos(rad) * handR;
  const hy = 104 + Math.sin(rad) * handR;

  const items = mode === "hour" ? HOURS : MINUTES;

  return (
    <div className="clock-wrap">
      <div className="clock-head">
        <div className="clock-readout">
          <button
            type="button"
            className={`clock-seg ${mode === "hour" ? "active" : ""}`}
            onClick={() => setMode("hour")}
          >
            {pad(h12)}
          </button>
          <span className="clock-colon">:</span>
          <button
            type="button"
            className={`clock-seg ${mode === "minute" ? "active" : ""}`}
            onClick={() => setMode("minute")}
          >
            {pad(mins)}
          </button>
        </div>

        <div className="tw-ampm">
          <button
            type="button"
            className={!isPM ? "active" : ""}
            onClick={() => emit(h12, mins, false)}
          >
            AM
          </button>
          <button
            type="button"
            className={isPM ? "active" : ""}
            onClick={() => emit(h12, mins, true)}
          >
            PM
          </button>
        </div>
      </div>

      <div
        ref={dialRef}
        className="clock-dial"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          handlePointerAngle(e.clientX, e.clientY, false);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          handlePointerAngle(e.clientX, e.clientY, false);
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          handlePointerAngle(e.clientX, e.clientY, true);
        }}
      >
        <svg className="clock-svg" viewBox="0 0 208 208" aria-hidden="true">
          <line x1="104" y1="104" x2={hx} y2={hy} className="clock-hand" />
          <circle cx="104" cy="104" r="4" className="clock-pivot" />
          <circle cx={hx} cy={hy} r="17" className="clock-tip" />
        </svg>

        {items.map((val, idx) => {
          const angle = ((idx * 30 - 90) * Math.PI) / 180;
          const x = 104 + Math.cos(angle) * handR;
          const y = 104 + Math.sin(angle) * handR;
          const isSelected = mode === "hour" ? val === h12 : val === mins;
          return (
            <span
              key={val}
              className={`clock-num ${isSelected ? "active" : ""}`}
              style={{ left: `${x}px`, top: `${y}px` }}
            >
              {mode === "hour" ? val : pad(val)}
            </span>
          );
        })}
      </div>
    </div>
  );
};
