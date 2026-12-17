import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { LIVE_CHALLENGES, LiveChallenge } from '../game/modes/Challenges.ts';
import { ALL_TEAMS, getTeamById } from '../game/teams.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { focusOnMouseEnter } from './UIManager.ts';

interface ChallengesScreenProps {
  completed: Record<string, { stars: number; bestScore: string }>;
  onStartChallenge: (ch: LiveChallenge) => void;
  onBack: () => void;
}

export function ChallengesScreen({ completed, onStartChallenge, onBack }: ChallengesScreenProps) {
  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col overflow-hidden">
      <header className="flex items-center justify-between px-10 py-6 border-b border-white/10">
        <h1 className="font-display text-3xl font-bold text-white">Live Challenges</h1>
        <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
          Back
        </button>
      </header>
      <div className="max-w-5xl w-full mx-auto px-10 py-8 grid grid-cols-1 md:grid-cols-2 gap-5 overflow-y-auto tv-scroll">
        {LIVE_CHALLENGES.map((ch, idx) => {
          const home = getTeamById(ch.homeTeamId);
          const away = getTeamById(ch.awayTeamId);
          const done = completed[ch.id];
          return (
            <div key={ch.id} className="bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{ch.subtitle} · {ch.format} · {ch.weather}</span>
                  {done && (
                    <span className="inline-flex items-center gap-1 text-[#B8F22D] font-semibold">
                      <Check className="w-3.5 h-3.5" /> Cleared ({done.bestScore})
                    </span>
                  )}
                </div>
                <h2 className="font-display text-2xl font-bold text-white">{ch.title}</h2>
                <p className="text-xs text-slate-300 leading-relaxed">{ch.objective}</p>
                <div className="flex items-center gap-3 pt-2 text-xs text-slate-200 font-semibold">
                  <TeamCrest team={home} size={26} />
                  <span>{home.shortName} {ch.initialHome} – {ch.initialAway} {away.shortName}</span>
                  <TeamCrest team={away} size={26} />
                </div>
              </div>
              <button
                type="button"
                data-tv-item="true"
                data-tv-default={idx === 0 ? 'true' : undefined}
                onMouseEnter={focusOnMouseEnter}
                onClick={() => onStartChallenge(ch)}
                className="tv-focusable inline-flex items-center justify-center gap-2 py-3 bg-[#B8F22D] text-[#0B0F16] font-bold text-xs rounded-md cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {done ? 'Replay Challenge' : 'Start Challenge'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface SquadHubScreenProps {
  onBack: () => void;
}

export function SquadHubScreen({ onBack }: SquadHubScreenProps) {
  const [idx, setIdx] = useState(0);
  const team = ALL_TEAMS[idx % ALL_TEAMS.length];

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col overflow-hidden">
      <header className="flex items-center justify-between px-10 py-5 border-b border-white/10">
        <div className="flex items-center gap-4">
          <TeamCrest team={team} size={40} />
          <div>
            <h1 className="font-display text-2xl font-bold text-white leading-none">{team.name}</h1>
            <div className="text-xs text-slate-400 mt-1 capitalize">
              {team.category} · {team.confederation} · {team.formation} · OVR {team.rating}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setIdx((i) => (i - 1 + ALL_TEAMS.length) % ALL_TEAMS.length)} className="tv-focusable p-2.5 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer" aria-label="Previous team">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono text-slate-400 px-2 tabular-nums">{idx + 1} / {ALL_TEAMS.length}</span>
          <button type="button" data-tv-item="true" data-tv-default="true" onMouseEnter={focusOnMouseEnter} onClick={() => setIdx((i) => (i + 1) % ALL_TEAMS.length)} className="tv-focusable p-2.5 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer" aria-label="Next team">
            <ChevronRight className="w-4 h-4" />
          </button>
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable ml-3 px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
            Back
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto tv-scroll max-w-6xl w-full mx-auto px-10 py-6">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="text-slate-400 border-b border-white/10">
              <th className="py-2">#</th>
              <th className="py-2">Role</th>
              <th className="py-2">Player</th>
              <th className="py-2 text-right font-mono">OVR</th>
              <th className="py-2 text-right font-mono">PAC</th>
              <th className="py-2 text-right font-mono">SHO</th>
              <th className="py-2 text-right font-mono">PAS</th>
              <th className="py-2 text-right font-mono">DRI</th>
              <th className="py-2 text-right font-mono">DEF</th>
              <th className="py-2 text-right font-mono">PHY</th>
            </tr>
          </thead>
          <tbody>
            {team.roster.map((p, i) => (
              <tr key={p.id} className={`border-b border-white/5 ${i < 11 ? 'text-slate-100' : 'text-slate-400'}`}>
                <td className="py-2 font-mono tabular-nums">{p.number}</td>
                <td className="py-2 font-mono">{p.role}</td>
                <td className="py-2 font-semibold">{p.name}{i >= 11 ? ' (Sub)' : ''}</td>
                <td className="py-2 text-right font-mono tabular-nums font-bold text-[#B8F22D]">{p.ovr}</td>
                <td className="py-2 text-right font-mono tabular-nums">{p.pace}</td>
                <td className="py-2 text-right font-mono tabular-nums">{p.shooting}</td>
                <td className="py-2 text-right font-mono tabular-nums">{p.passing}</td>
                <td className="py-2 text-right font-mono tabular-nums">{p.dribbling}</td>
                <td className="py-2 text-right font-mono tabular-nums">{p.defending}</td>
                <td className="py-2 text-right font-mono tabular-nums">{p.physical}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
