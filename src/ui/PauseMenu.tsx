import { useState } from 'react';
import { MatchEngine } from '../game/core/MatchEngine.ts';
import { CameraMode, GameSettings } from '../game/types.ts';
import { focusOnMouseEnter } from './UIManager.ts';

interface PauseMenuProps {
  engine: MatchEngine;
  settings: GameSettings;
  onResume: () => void;
  onOpenTactics: () => void;
  onChangeCamera: (cam: CameraMode) => void;
  onTogglePreset: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onQuit: () => void;
}

const CAMERAS: Array<{ id: CameraMode; label: string }> = [
  { id: 'broadcast', label: 'TV Broadcast' },
  { id: 'dynamic', label: 'Dynamic Follow' },
  { id: 'tactical', label: 'Wide Tactical' },
  { id: 'player', label: 'Player Focus' },
  { id: 'replay', label: 'Low Angle' },
];

export function PauseMenu({
  engine,
  settings,
  onResume,
  onOpenTactics,
  onChangeCamera,
  onTogglePreset,
  onToggleMute,
  onRestart,
  onQuit,
}: PauseMenuProps) {
  const [confirmQuit, setConfirmQuit] = useState(false);

  const cycleCamera = () => {
    const idx = CAMERAS.findIndex((c) => c.id === settings.camera);
    const next = CAMERAS[(idx + 1) % CAMERAS.length];
    onChangeCamera(next.id);
  };

  const curCamLabel = CAMERAS.find((c) => c.id === settings.camera)?.label ?? 'TV Broadcast';

  return (
    <div
      data-tv-scope="true"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#0B0F16]/82 p-6"
    >
      <div className="w-full max-w-md bg-[#131A26] border border-white/15 rounded-lg p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-3xl font-bold text-white leading-none">Match Paused</h2>
            <p className="text-xs text-slate-400 mt-1 tabular-nums">
              {engine.config.homeTeam.shortName} {engine.scoreHome} – {engine.scoreAway} {engine.config.awayTeam.shortName} · {engine.getDisplayMinute()}&apos;
            </p>
          </div>
          <span className="text-xs text-slate-400">{engine.config.weather}</span>
        </div>

        {confirmQuit ? (
          <div className="flex flex-col gap-4 py-2">
            <p className="text-sm text-slate-200 leading-relaxed">
              Leave this active match and return to the main menu? Unfinished match progress will not be saved.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                data-tv-item="true"
                data-tv-default="true"
                onMouseEnter={focusOnMouseEnter}
                onClick={() => setConfirmQuit(false)}
                className="tv-focusable py-3 bg-[#1B2433] text-white font-semibold text-sm rounded-md border border-white/15 cursor-pointer"
              >
                Keep Playing
              </button>
              <button
                type="button"
                data-tv-item="true"
                onMouseEnter={focusOnMouseEnter}
                onClick={onQuit}
                className="tv-focusable py-3 bg-red-600 text-white font-semibold text-sm rounded-md cursor-pointer"
              >
                Quit Match
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              data-tv-item="true"
              data-tv-default="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onResume}
              className="tv-focusable w-full py-3 px-4 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer text-left flex justify-between"
            >
              <span>Resume Match</span>
              <span className="text-xs font-semibold opacity-80">Back</span>
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onOpenTactics}
              className="tv-focusable w-full py-3 px-4 bg-[#1B2433] text-white font-semibold text-sm rounded-md border border-white/10 cursor-pointer text-left flex justify-between"
            >
              <span>Tactics & Substitutions</span>
              <span className="text-xs text-slate-400">{engine.homeTactics.formation}</span>
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={cycleCamera}
              className="tv-focusable w-full py-3 px-4 bg-[#1B2433] text-white font-semibold text-sm rounded-md border border-white/10 cursor-pointer text-left flex justify-between"
            >
              <span>Camera Angle</span>
              <span className="text-xs text-[#B8F22D]">{curCamLabel}</span>
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onTogglePreset}
              className="tv-focusable w-full py-3 px-4 bg-[#1B2433] text-white font-semibold text-sm rounded-md border border-white/10 cursor-pointer text-left flex justify-between"
            >
              <span>Gameplay Preset</span>
              <span className="text-xs text-[#B8F22D] capitalize">{settings.preset}</span>
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onToggleMute}
              className="tv-focusable w-full py-3 px-4 bg-[#1B2433] text-white font-semibold text-sm rounded-md border border-white/10 cursor-pointer text-left flex justify-between"
            >
              <span>Audio</span>
              <span className="text-xs text-slate-300">{settings.muted ? 'Muted' : 'On'}</span>
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onRestart}
              className="tv-focusable w-full py-3 px-4 bg-[#1B2433] text-white font-semibold text-sm rounded-md border border-white/10 cursor-pointer text-left"
            >
              Restart Match
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={() => setConfirmQuit(true)}
              className="tv-focusable w-full py-3 px-4 bg-[#1B2433] text-red-300 font-semibold text-sm rounded-md border border-white/10 cursor-pointer text-left"
            >
              Quit to Main Menu
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
