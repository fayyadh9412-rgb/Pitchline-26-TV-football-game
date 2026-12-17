import { useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import {
  ARCHETYPE_PRESETS,
  TRANSFER_MARKET,
  createManagerCareer,
  createPlayerCareer,
  getNextManagerFixture,
  startNextManagerSeason,
} from '../game/modes/CareerManager.ts';
import {
  ManagerCareerSave,
  PlayerArchetype,
  PlayerCareerSave,
} from '../game/storage/SaveSystem.ts';
import { CLUB_TEAMS, getTeamById } from '../game/teams.ts';
import { FormationId, Mentality } from '../game/types.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { focusOnMouseEnter } from './UIManager.ts';

interface ManagerCareerProps {
  save: ManagerCareerSave | null;
  onUpdate: (next: ManagerCareerSave | null) => void;
  onPlayFixture: (homeId: string, awayId: string) => void;
  onBack: () => void;
}

export function ManagerCareerScreen({ save, onUpdate, onPlayFixture, onBack }: ManagerCareerProps) {
  const [pickIdx, setPickIdx] = useState(0);

  if (!save) {
    const club = CLUB_TEAMS[pickIdx % CLUB_TEAMS.length];
    return (
      <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/92 flex flex-col">
        <header className="flex items-center justify-between px-10 py-6 border-b border-white/10">
          <h1 className="font-display text-3xl font-bold text-white">Start Manager Career</h1>
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
            Back
          </button>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center gap-6 px-10">
          <div className="bg-[#131A26] border border-white/15 rounded-lg p-8 w-full max-w-lg flex flex-col items-center gap-5">
            <div className="text-xs text-slate-400">Select your club</div>
            <div className="flex items-center justify-between w-full gap-4">
              <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setPickIdx((i) => (i - 1 + CLUB_TEAMS.length) % CLUB_TEAMS.length)} className="tv-focusable p-3 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer">
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="flex flex-col items-center gap-2 text-center">
                <TeamCrest team={club} size={72} />
                <div className="font-display text-3xl font-bold text-white">{club.name}</div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  OVR {club.rating} · Budget ${Math.round(28 + (club.rating - 75) * 4.5)}M · {club.stadium}
                </div>
              </div>
              <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setPickIdx((i) => (i + 1) % CLUB_TEAMS.length)} className="tv-focusable p-3 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer">
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              data-tv-item="true"
              data-tv-default="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={() => onUpdate(createManagerCareer(club.id))}
              className="tv-focusable w-full py-3.5 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
            >
              Take Charge of {club.name}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const club = getTeamById(save.clubId);
  const nextFix = getNextManagerFixture(save);
  const formations: FormationId[] = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2'];
  const mentalities: Mentality[] = ['defensive', 'balanced', 'attacking', 'all-out'];
  const seasonOver = !nextFix;
  const champion = seasonOver && save.table[0] ? getTeamById(save.table[0].teamId) : null;

  const signPlayer = (name: string, fee: number) => {
    if (save.budgetMillions < fee || save.signedPlayerNames.includes(name)) return;
    onUpdate({
      ...save,
      budgetMillions: save.budgetMillions - fee,
      signedPlayerNames: [...save.signedPlayerNames, name],
    });
  };

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-6 px-10 py-5 border-b border-white/10">
        <div className="flex items-center gap-3.5">
          <TeamCrest team={club} size={40} />
          <div>
            <h1 className="font-display text-2xl font-bold text-white leading-none">{club.name}</h1>
            <div className="text-xs text-slate-400 mt-1 tabular-nums">
              Season {save.season} · Round {Math.min(7, save.currentRound + 1)} of 7 · Budget ${save.budgetMillions}M
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => onUpdate(null)} className="tv-focusable px-3.5 py-2 text-xs font-semibold text-red-300 bg-[#141B26] border border-white/12 rounded-md cursor-pointer">
            New Career
          </button>
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold text-white bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
            Back
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto tv-scroll max-w-6xl w-full mx-auto px-10 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Next fixture + tactics + transfers */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <div className="bg-[#131A26] border border-white/12 rounded-lg p-5 flex flex-col gap-4">
            <div className="text-xs text-slate-400 font-semibold">{seasonOver ? 'Season Complete' : 'Next League Fixture'}</div>
            {seasonOver ? (
              <>
                <div className="font-display text-2xl font-bold text-white">
                  Champions: {champion?.name}
                </div>
                <button
                  type="button"
                  data-tv-item="true"
                  data-tv-default="true"
                  onMouseEnter={focusOnMouseEnter}
                  onClick={() => onUpdate(startNextManagerSeason(save))}
                  className="tv-focusable py-3 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
                >
                  Begin Season {save.season + 1}
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <TeamCrest team={getTeamById(nextFix.homeId)} size={32} />
                    <span className="font-display text-xl font-bold text-white truncate">{getTeamById(nextFix.homeId).shortName}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-500">VS</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-display text-xl font-bold text-white truncate">{getTeamById(nextFix.awayId).shortName}</span>
                    <TeamCrest team={getTeamById(nextFix.awayId)} size={32} />
                  </div>
                </div>
                <button
                  type="button"
                  data-tv-item="true"
                  data-tv-default="true"
                  onMouseEnter={focusOnMouseEnter}
                  onClick={() => onPlayFixture(nextFix.homeId, nextFix.awayId)}
                  className="tv-focusable inline-flex items-center justify-center gap-2 py-3 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Play Matchday {save.currentRound + 1}
                </button>
              </>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={() => onUpdate({ ...save, formation: formations[(formations.indexOf(save.formation) + 1) % formations.length] })}
              className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
            >
              <span className="text-[11px] text-slate-400">Formation</span>
              <span className="text-sm font-bold text-white">{save.formation}</span>
            </button>
            <button
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={() => onUpdate({ ...save, mentality: mentalities[(mentalities.indexOf(save.mentality) + 1) % mentalities.length] })}
              className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
            >
              <span className="text-[11px] text-slate-400">Mentality</span>
              <span className="text-sm font-bold text-white capitalize">{save.mentality}</span>
            </button>
          </div>

          <div className="bg-[#131A26] border border-white/12 rounded-lg p-5 flex flex-col gap-3">
            <div className="text-xs font-semibold text-slate-300">Transfer Shortlist</div>
            <div className="flex flex-col gap-1.5">
              {TRANSFER_MARKET.map((t) => {
                const signed = save.signedPlayerNames.includes(t.name);
                const canAfford = save.budgetMillions >= t.feeMillions;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={signed || !canAfford}
                    data-tv-item="true"
                    onMouseEnter={focusOnMouseEnter}
                    onClick={() => signPlayer(t.name, t.feeMillions)}
                    className="tv-focusable flex items-center justify-between px-3 py-2 bg-[#1B2433] border border-white/10 rounded-md text-xs cursor-pointer disabled:opacity-45"
                  >
                    <span className="text-white font-semibold">{t.name} · {t.role} · OVR {t.ovr}</span>
                    <span className="font-mono text-[#B8F22D]">{signed ? 'Signed' : `Sign $${t.feeMillions}M`}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Premier Division Standings */}
        <div className="lg:col-span-7 bg-[#131A26] border border-white/12 rounded-lg p-5 flex flex-col gap-4">
          <div className="text-sm font-bold text-white">Premier Division Standings</div>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="text-slate-400 border-b border-white/10">
                <th className="py-2 pr-2">#</th>
                <th className="py-2">Club</th>
                <th className="py-2 text-right font-mono">P</th>
                <th className="py-2 text-right font-mono">W</th>
                <th className="py-2 text-right font-mono">D</th>
                <th className="py-2 text-right font-mono">L</th>
                <th className="py-2 text-right font-mono">GD</th>
                <th className="py-2 text-right font-mono">PTS</th>
              </tr>
            </thead>
            <tbody>
              {save.table.map((row, idx) => {
                const t = getTeamById(row.teamId);
                const isMe = row.teamId === save.clubId;
                return (
                  <tr key={row.teamId} className={`border-b border-white/5 ${isMe ? 'bg-[#B8F22D]/10 text-white font-semibold' : 'text-slate-300'}`}>
                    <td className="py-2.5 pr-2 font-mono tabular-nums text-slate-400">{idx + 1}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2">
                        <TeamCrest team={t} size={22} />
                        <span>{t.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{row.played}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{row.won}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{row.drawn}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{row.lost}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{row.gf - row.ga}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-bold text-[#B8F22D]">{row.points}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface PlayerCareerProps {
  save: PlayerCareerSave | null;
  onUpdate: (next: PlayerCareerSave | null) => void;
  onPlayMatch: () => void;
  onBack: () => void;
}

export function PlayerCareerScreen({ save, onUpdate, onPlayMatch, onBack }: PlayerCareerProps) {
  const [clubIdx, setClubIdx] = useState(0);
  const [arch, setArch] = useState<PlayerArchetype>('finisher');

  if (!save) {
    const club = CLUB_TEAMS[clubIdx % CLUB_TEAMS.length];
    const archetypes = Object.keys(ARCHETYPE_PRESETS) as PlayerArchetype[];
    return (
      <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col overflow-y-auto tv-scroll">
        <header className="flex items-center justify-between px-10 py-6 border-b border-white/10">
          <h1 className="font-display text-3xl font-bold text-white">Create Your Pro</h1>
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
            Back
          </button>
        </header>
        <div className="max-w-5xl w-full mx-auto px-10 py-7 flex flex-col gap-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {archetypes.map((key) => {
              const info = ARCHETYPE_PRESETS[key];
              const active = arch === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-tv-item="true"
                  onMouseEnter={focusOnMouseEnter}
                  onClick={() => setArch(key)}
                  className={`tv-focusable text-left p-4 rounded-md border cursor-pointer flex flex-col gap-1 ${active ? 'bg-[#B8F22D] text-[#0B0F16] border-[#B8F22D]' : 'bg-[#131A26] text-white border-white/12'}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xl font-bold">{info.label}</span>
                    <span className="font-mono text-xs font-bold">{info.role}</span>
                  </div>
                  <p className={`text-xs ${active ? 'text-[#0B0F16]/80' : 'text-slate-400'}`}>{info.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="bg-[#131A26] border border-white/12 rounded-lg p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <TeamCrest team={club} size={48} />
              <div>
                <div className="text-xs text-slate-400">Starting Club</div>
                <div className="font-display text-2xl font-bold text-white">{club.name}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setClubIdx((i) => (i + 1) % CLUB_TEAMS.length)} className="tv-focusable px-4 py-2.5 bg-[#1B2433] border border-white/12 rounded-md text-xs font-semibold cursor-pointer">
                Change Club
              </button>
              <button
                type="button"
                data-tv-item="true"
                data-tv-default="true"
                onMouseEnter={focusOnMouseEnter}
                onClick={() => onUpdate(createPlayerCareer(club.id, arch))}
                className="tv-focusable px-6 py-2.5 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
              >
                Begin Career
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const club = getTeamById(save.clubId);
  const xpNeeded = save.level * 400;
  const pct = Math.min(100, Math.round((save.xp / xpNeeded) * 100));
  const stats = [
    ['Pace', save.pace],
    ['Shooting', save.shooting],
    ['Passing', save.passing],
    ['Dribbling', save.dribbling],
    ['Defending', save.defending],
    ['Physical', save.physical],
  ] as const;

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col">
      <header className="flex items-center justify-between px-10 py-6 border-b border-white/10">
        <div className="flex items-center gap-3.5">
          <TeamCrest team={club} size={42} />
          <div>
            <h1 className="font-display text-3xl font-bold text-white leading-none">{save.playerName} · #{save.number}</h1>
            <div className="text-xs text-slate-400 mt-1">
              {ARCHETYPE_PRESETS[save.archetype].label} · {save.role} · {club.name}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => onUpdate(null)} className="tv-focusable px-3.5 py-2 text-xs text-red-300 bg-[#141B26] border border-white/12 rounded-md cursor-pointer">
            New Pro
          </button>
          <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
            Back
          </button>
        </div>
      </header>

      <div className="max-w-5xl w-full mx-auto px-10 py-8 grid grid-cols-1 md:grid-cols-12 gap-6">
        <div className="md:col-span-5 bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col gap-5">
          <div className="flex items-baseline justify-between">
            <span className="font-display text-6xl font-bold text-[#B8F22D] tabular-nums">{save.ovr}</span>
            <span className="text-xs text-slate-300 font-mono">Level {save.level}</span>
          </div>
          <div>
            <div className="flex justify-between text-xs text-slate-400 mb-1.5 font-mono tabular-nums">
              <span>XP Progress</span>
              <span>{save.xp} / {xpNeeded}</span>
            </div>
            <div className="h-2 bg-slate-800 rounded overflow-hidden">
              <div className="h-full bg-[#B8F22D]" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 border-t border-white/10 pt-4 text-center">
            <div>
              <div className="font-mono text-xl font-bold text-white tabular-nums">{save.matchesPlayed}</div>
              <div className="text-[11px] text-slate-400">Matches</div>
            </div>
            <div>
              <div className="font-mono text-xl font-bold text-white tabular-nums">{save.goals}</div>
              <div className="text-[11px] text-slate-400">Goals</div>
            </div>
            <div>
              <div className="font-mono text-xl font-bold text-white tabular-nums">{save.wins}</div>
              <div className="text-[11px] text-slate-400">Wins</div>
            </div>
          </div>
          <button
            type="button"
            data-tv-item="true"
            data-tv-default="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={onPlayMatch}
            className="tv-focusable inline-flex items-center justify-center gap-2 py-3.5 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Play Next Match (Player Lock)
          </button>
          <p className="text-xs text-slate-400">
            In Player Career you control your pro directly. Short-press OK off the ball to call for a pass from teammates.
          </p>
        </div>

        <div className="md:col-span-7 bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col gap-4">
          <h2 className="text-sm font-bold text-white">Attributes</h2>
          <div className="flex flex-col gap-3.5">
            {stats.map(([label, val]) => (
              <div key={label} className="flex items-center gap-4">
                <span className="w-24 text-xs text-slate-300">{label}</span>
                <div className="flex-1 h-2 bg-slate-800 rounded overflow-hidden">
                  <div className="h-full bg-[#B8F22D]" style={{ width: `${val}%` }} />
                </div>
                <span className="w-8 text-right font-mono text-sm font-bold text-white tabular-nums">{val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
