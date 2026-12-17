import { Pause, Video } from 'lucide-react';
import { GameSettings, HUDMatchSnapshot } from '../game/types.ts';

interface MatchHUDProps {
  hud: HUDMatchSnapshot;
  settings: GameSettings;
  onPause: () => void;
  onCycleCamera: () => void;
}

const CAMERA_NAMES: Record<HUDMatchSnapshot['camera'], string> = {
  broadcast: 'TV Broadcast',
  dynamic: 'Dynamic',
  tactical: 'Wide Tactical',
  player: 'Player Focus',
  replay: 'Replay',
};

export function MatchHUD({ hud, settings, onPause, onCycleCamera }: MatchHUDProps) {
  const halfLabel =
    hud.phase === 'penalties_shootout' ? 'PEN' :
    hud.half === 1 ? '1H' :
    hud.half === 2 ? '2H' :
    hud.half === 3 ? 'ET1' : 'ET2';

  const bannerBg =
    hud.bannerTone === 'accent' ? 'bg-[#B8F22D] text-[#0B0F16]' :
    hud.bannerTone === 'danger' ? 'bg-red-600 text-white' :
    hud.bannerTone === 'warn' ? 'bg-amber-400 text-[#0B0F16]' :
    'bg-[#0B0F16]/94 text-white border border-white/15';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-5 md:p-6">
      {/* Top Row: Broadcast Scoreboard + Optional Event Banner + Quick Mouse/Touch Icons */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="inline-flex items-stretch bg-[#0B0F16]/92 border border-white/15 rounded-md overflow-hidden">
            <div className="w-1.5 shrink-0" style={{ backgroundColor: hud.homeColor }} />
            <div className="flex items-center gap-2.5 px-3 py-1.5">
              <span className="font-display text-lg font-bold text-white tracking-wider">{hud.homeShort}</span>
              <span className="font-mono text-lg font-semibold text-white tabular-nums">{hud.scoreHome}</span>
            </div>
            <div className="flex items-center px-1 text-slate-500 text-xs font-mono">–</div>
            <div className="flex items-center gap-2.5 px-3 py-1.5">
              <span className="font-mono text-lg font-semibold text-white tabular-nums">{hud.scoreAway}</span>
              <span className="font-display text-lg font-bold text-white tracking-wider">{hud.awayShort}</span>
            </div>
            <div className="w-1.5 shrink-0" style={{ backgroundColor: hud.awayColor }} />
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#151E2C] border-l border-white/10 font-mono text-xs text-slate-200 tabular-nums">
              <span className="text-slate-400">{halfLabel}</span>
              <span className="font-semibold">{hud.displayMinute}&apos;</span>
              {hud.addedTime > 0 && hud.phase !== 'penalties_shootout' && (
                <span className="text-[#B8F22D]">+{hud.addedTime}</span>
              )}
            </div>
          </div>

          {settings.showPerfOverlay && (
            <div className="text-[11px] font-mono tabular-nums text-slate-200 bg-[#0B0F16]/82 px-2.5 py-1 rounded self-start border border-white/10">
              {hud.fps} FPS · {Math.round(hud.renderScale * 100)}% · {hud.qualityTier} · {CAMERA_NAMES[hud.camera]}
            </div>
          )}

          {(hud.shootoutHome.length > 0 || hud.shootoutAway.length > 0) && (
            <div className="flex flex-col gap-1 bg-[#0B0F16]/92 border border-white/15 rounded-md px-3 py-2 text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="w-8 font-bold text-white">{hud.homeShort}</span>
                {hud.shootoutHome.map((res, i) => (
                  <span key={i} className={`w-3 h-3 rounded-sm ${res ? 'bg-[#B8F22D]' : 'bg-red-500'}`} />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="w-8 font-bold text-white">{hud.awayShort}</span>
                {hud.shootoutAway.map((res, i) => (
                  <span key={i} className={`w-3 h-3 rounded-sm ${res ? 'bg-[#B8F22D]' : 'bg-red-500'}`} />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Event Banner (high-center so it never hides the ball) */}
        {hud.bannerText && (
          <div className={`px-6 py-2.5 rounded-md text-center ${bannerBg}`}>
            <div className="font-display text-2xl md:text-3xl font-bold leading-none tracking-wide">
              {hud.bannerText}
            </div>
            {hud.bannerSubtext && (
              <div className="text-xs font-semibold mt-1 opacity-90">{hud.bannerSubtext}</div>
            )}
          </div>
        )}

        {/* Top-right compact pointer actions (for desktop browser preview; TV uses Back/C) */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onCycleCamera}
            aria-label="Switch Camera"
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0F16]/85 border border-white/15 rounded-md text-xs text-slate-200 hover:bg-[#162030] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Video className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{CAMERA_NAMES[hud.camera]}</span>
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause Match"
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B0F16]/85 border border-white/15 rounded-md text-xs text-slate-200 hover:bg-[#162030] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Pause className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pause</span>
          </button>
        </div>
      </div>

      {/* Bottom Row: Subtle Controls Hint | Mini Tactical Radar | Active Player Bar */}
      <div className="flex items-end justify-between gap-4">
        <div className="w-60 hidden md:flex flex-col gap-1">
          {hud.p2Active && (
            <div className="bg-[#0B0F16]/88 border border-sky-400/35 rounded-md px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2 text-sky-300 font-semibold">
                <span className="truncate">P2 · {hud.p2PlayerName}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {hud.p2AiTakeover && (
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-amber-400/20 text-amber-300 border border-amber-400/45 rounded-sm leading-none">
                      AI AUTO
                    </span>
                  )}
                  <span className="font-mono tabular-nums">{hud.p2Stamina}%</span>
                </div>
              </div>
              <div className="h-1 bg-slate-700 rounded mt-1 overflow-hidden">
                <div className="h-full bg-sky-400" style={{ width: `${hud.p2Stamina}%` }} />
              </div>
            </div>
          )}
          {settings.showControlsHint && (
            <div className="text-[11px] text-slate-300 bg-[#0B0F16]/78 px-3 py-1.5 rounded-md border border-white/10">
              D-Pad: Move · {hud.p1ActionLabel} · Back: Pause
            </div>
          )}
        </div>

        {/* Mini Tactical Pitch Radar */}
        {settings.showRadar && hud.phase !== 'goal_replay' && (
          <div className="relative w-44 h-28 bg-[#0E2B17]/84 border border-white/25 rounded-sm overflow-hidden mx-auto">
            {/* Pitch markings */}
            <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
            <div className="absolute left-1/2 top-1/2 w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
            <div className="absolute left-0 top-[22%] w-[15%] h-[56%] border-y border-r border-white/25" />
            <div className="absolute right-0 top-[22%] w-[15%] h-[56%] border-y border-l border-white/25" />

            {hud.radarDots.map((d, i) => {
              const left = `${Math.max(2, Math.min(98, (d.x * 0.5 + 0.5) * 100))}%`;
              const top = `${Math.max(4, Math.min(96, (d.z * 0.5 + 0.5) * 100))}%`;
              const bg = d.team === 'home' ? hud.homeColor : hud.awayColor;
              const ring = d.controlled === 1 ? 'outline outline-2 outline-[#B8F22D]' : d.controlled === 2 ? 'outline outline-2 outline-sky-400' : '';
              return (
                <div
                  key={i}
                  className={`absolute w-2 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/70 ${ring}`}
                  style={{ left, top, backgroundColor: bg }}
                />
              );
            })}
            {/* Ball dot */}
            <div
              className="absolute w-2 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#B8F22D] border border-black"
              style={{
                left: `${Math.max(2, Math.min(98, (hud.ballNormX * 0.5 + 0.5) * 100))}%`,
                top: `${Math.max(4, Math.min(96, (hud.ballNormZ * 0.5 + 0.5) * 100))}%`,
              }}
            />
          </div>
        )}

        {/* Active Player Info + Stamina + Power Gauge */}
        <div className="w-60 bg-[#0B0F16]/90 border border-white/15 rounded-md px-3.5 py-2.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-semibold text-[#B8F22D] tabular-nums">#{hud.p1PlayerNumber}</span>
              <span className="text-sm font-bold text-white truncate">{hud.p1PlayerName || 'Player 1'}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {hud.p1AiTakeover && (
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-amber-400/20 text-amber-300 border border-amber-400/45 rounded-sm leading-none">
                  AI AUTO
                </span>
              )}
              <span className="text-[11px] font-semibold text-slate-400">{hud.p1PlayerRole}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-slate-400 w-7">STM</span>
            <div className="flex-1 h-1.5 bg-slate-800 rounded-sm overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `${hud.p1Stamina}%`,
                  backgroundColor: hud.p1Stamina > 35 ? '#B8F22D' : hud.p1Stamina > 18 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
            <span className="text-[10px] font-mono text-slate-300 tabular-nums w-7 text-right">{hud.p1Stamina}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-slate-400 w-7">PWR</span>
            <div className="flex-1 h-1.5 bg-slate-800 rounded-sm overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `${Math.round(hud.p1Power * 100)}%`,
                  backgroundColor: hud.p1Power > 0.85 ? '#ef4444' : hud.p1Power > 0.45 ? '#f59e0b' : '#B8F22D',
                }}
              />
            </div>
            <span className="text-[10px] font-mono text-slate-300 tabular-nums w-7 text-right">
              {hud.p1Power > 0 ? Math.round(hud.p1Power * 100) : '–'}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 truncate md:hidden">{hud.p1ActionLabel}</div>
        </div>
      </div>
    </div>
  );
}
