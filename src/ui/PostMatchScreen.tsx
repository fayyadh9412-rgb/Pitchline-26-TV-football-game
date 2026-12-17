import { MatchEngine } from '../game/core/MatchEngine.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { focusOnMouseEnter } from './UIManager.ts';

interface PostMatchScreenProps {
  engine: MatchEngine;
  note: string | null;
  onRematch: () => void;
  onContinue: () => void;
}

export function PostMatchScreen({ engine, note, onRematch, onContinue }: PostMatchScreenProps) {
  const sh = engine.statsHome;
  const sa = engine.statsAway;
  const totalPoss = Math.max(1, sh.possessionTicks + sa.possessionTicks);
  const possH = Math.round((sh.possessionTicks / totalPoss) * 100);
  const possA = 100 - possH;

  const rows: Array<[string, number | string, number | string]> = [
    ['Possession', `${possH}%`, `${possA}%`],
    ['Shots', sh.shots, sa.shots],
    ['Shots on Target', sh.shotsOnTarget, sa.shotsOnTarget],
    ['Passes (Comp/Att)', `${sh.passesCompleted}/${sh.passesAttempted}`, `${sa.passesCompleted}/${sa.passesAttempted}`],
    ['Tackles Won', sh.tacklesWon, sa.tacklesWon],
    ['Saves', sh.saves, sa.saves],
    ['Corners', sh.corners, sa.corners],
    ['Offsides', sh.offsides, sa.offsides],
    ['Fouls', sh.fouls, sa.fouls],
    ['Cards (Y / R)', `${sh.yellowCards} / ${sh.redCards}`, `${sa.yellowCards} / ${sa.redCards}`],
  ];

  const goals = engine.events.filter((e) => e.type === 'goal');

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-30 bg-[#0B0F16]/94 flex items-center justify-center p-6 overflow-y-auto tv-scroll">
      <div className="w-full max-w-3xl bg-[#131A26] border border-white/15 rounded-lg p-7 flex flex-col gap-6">
        <div className="text-center flex flex-col gap-3">
          <div className="text-xs text-slate-400 font-semibold">Full-Time · {engine.config.homeTeam.stadium}</div>
          <div className="flex items-center justify-center gap-6">
            <div className="flex items-center gap-3">
              <TeamCrest team={engine.config.homeTeam} size={48} />
              <span className="font-display text-3xl font-bold text-white">{engine.config.homeTeam.name}</span>
            </div>
            <div className="font-mono text-5xl font-bold text-[#B8F22D] tabular-nums">
              {engine.scoreHome} – {engine.scoreAway}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-display text-3xl font-bold text-white">{engine.config.awayTeam.name}</span>
              <TeamCrest team={engine.config.awayTeam} size={48} />
            </div>
          </div>
          {note && <div className="text-xs font-semibold text-[#B8F22D]">{note}</div>}
          {goals.length > 0 && (
            <div className="text-xs text-slate-400">
              {goals.map((g) => `${g.playerName ?? 'Goal'} ${g.minute}'`).join(' · ')}
            </div>
          )}
        </div>

        <div className="border-t border-b border-white/10 py-4 flex flex-col gap-2">
          {rows.map(([label, hv, av]) => (
            <div key={label} className="grid grid-cols-3 text-xs items-center py-0.5">
              <span className="font-mono tabular-nums text-white font-semibold">{hv}</span>
              <span className="text-center text-slate-400">{label}</span>
              <span className="font-mono tabular-nums text-white font-semibold text-right">{av}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-3">
          {engine.config.mode === 'quick' || engine.config.mode === 'rush' || engine.config.mode === 'challenge' ? (
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onRematch}
              className="tv-focusable px-5 py-3 bg-[#1B2433] text-white border border-white/12 font-semibold text-sm rounded-md cursor-pointer"
            >
              Rematch
            </button>
          ) : null}
          <button
            type="button"
            data-tv-item="true"
            data-tv-default="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={onContinue}
            className="tv-focusable px-7 py-3 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
