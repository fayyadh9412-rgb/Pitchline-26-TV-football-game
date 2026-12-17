import { useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Trophy } from 'lucide-react';
import {
  createKnockoutTournament,
  createWorldCup48,
  getNextUserTournamentMatch,
  getRoundLabel,
} from '../game/modes/TournamentManager.ts';
import { TournamentSave } from '../game/storage/SaveSystem.ts';
import { CLUB_TEAMS, INTERNATIONAL_TEAMS, getTeamById } from '../game/teams.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { focusOnMouseEnter } from './UIManager.ts';

interface TournamentScreensProps {
  knockout: TournamentSave | null;
  worldCup: TournamentSave | null;
  onUpdateKnockout: (t: TournamentSave | null) => void;
  onUpdateWorldCup: (t: TournamentSave | null) => void;
  onPlayMatch: (kind: 'knockout' | 'world_cup', homeId: string, awayId: string, isKnockout: boolean) => void;
  onBack: () => void;
}

export function TournamentScreens({
  knockout,
  worldCup,
  onUpdateKnockout,
  onUpdateWorldCup,
  onPlayMatch,
  onBack,
}: TournamentScreensProps) {
  const [tab, setTab] = useState<'world_cup' | 'knockout'>('world_cup');
  const [teamIdx, setTeamIdx] = useState(0);

  const active = tab === 'world_cup' ? worldCup : knockout;
  const pool = tab === 'world_cup' ? INTERNATIONAL_TEAMS : CLUB_TEAMS;
  const picked = pool[teamIdx % pool.length];

  const nextMatch = active ? getNextUserTournamentMatch(active) : null;

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-6 px-10 py-5 border-b border-white/10">
        <h1 className="font-display text-3xl font-bold text-white whitespace-nowrap shrink-0">Tournaments</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => { setTab('world_cup'); setTeamIdx(0); }}
            className={`tv-focusable px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${tab === 'world_cup' ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#141B26] text-slate-300 border border-white/12'}`}
          >
            48-Team World Championship
          </button>
          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => { setTab('knockout'); setTeamIdx(0); }}
            className={`tv-focusable px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${tab === 'knockout' ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#141B26] text-slate-300 border border-white/12'}`}
          >
            Club Knockout Cup
          </button>
        </div>
        <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
          Back
        </button>
      </header>

      <div className="flex-1 overflow-y-auto tv-scroll max-w-6xl w-full mx-auto px-10 py-7">
        {!active ? (
          <div className="max-w-lg mx-auto bg-[#131A26] border border-white/12 rounded-lg p-8 flex flex-col items-center gap-5">
            <div className="text-center">
              <div className="font-display text-2xl font-bold text-white">
                {tab === 'world_cup' ? 'World Championship 48' : 'Continental Knockout Cup'}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {tab === 'world_cup'
                  ? '12 groups of 4 nations · Top 2 + 8 best third-place teams advance to the Round of 32.'
                  : 'Single-elimination 8-club bracket with extra time and penalties.'}
              </p>
            </div>
            <div className="flex items-center justify-between w-full gap-4">
              <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setTeamIdx((i) => (i - 1 + pool.length) % pool.length)} className="tv-focusable p-3 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer">
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="flex flex-col items-center gap-2">
                <TeamCrest team={picked} size={68} />
                <div className="font-display text-3xl font-bold text-white">{picked.name}</div>
                <div className="text-xs text-slate-400 font-mono">OVR {picked.rating} · {picked.confederation}</div>
              </div>
              <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setTeamIdx((i) => (i + 1) % pool.length)} className="tv-focusable p-3 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer">
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              data-tv-item="true"
              data-tv-default="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={() => {
                if (tab === 'world_cup') onUpdateWorldCup(createWorldCup48(picked.id));
                else onUpdateKnockout(createKnockoutTournament(picked.id, 8));
              }}
              className="tv-focusable w-full py-3.5 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
            >
              Start Tournament as {picked.name}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {/* Next match banner */}
            <div className="bg-[#131A26] border border-white/15 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">{active.title} · You: {getTeamById(active.userTeamId).name}</div>
                {active.stage === 'finished' ? (
                  <div className="font-display text-3xl font-bold text-[#B8F22D] flex items-center gap-2 mt-1">
                    <Trophy className="w-6 h-6" />
                    Champion: {active.championId ? getTeamById(active.championId).name : 'Completed'}
                  </div>
                ) : nextMatch ? (
                  <div className="font-display text-3xl font-bold text-white mt-1">
                    {nextMatch.label}: {getTeamById(nextMatch.homeId).name} vs {getTeamById(nextMatch.awayId).name}
                  </div>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-tv-item="true"
                  onMouseEnter={focusOnMouseEnter}
                  onClick={() => (tab === 'world_cup' ? onUpdateWorldCup(null) : onUpdateKnockout(null))}
                  className="tv-focusable px-4 py-2.5 text-xs text-red-300 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer"
                >
                  Reset
                </button>
                {nextMatch && (
                  <button
                    type="button"
                    data-tv-item="true"
                    data-tv-default="true"
                    onMouseEnter={focusOnMouseEnter}
                    onClick={() => onPlayMatch(tab, nextMatch.homeId, nextMatch.awayId, nextMatch.isKnockout)}
                    className="tv-focusable inline-flex items-center gap-2 px-6 py-3 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Play Match
                  </button>
                )}
              </div>
            </div>

            {/* Group Stage (48-Team World Cup) */}
            {active.stage === 'group' && (
              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {active.groups.map((g) => (
                  <div key={g.name} className="bg-[#131A26] border border-white/12 rounded-md p-3.5">
                    <div className="text-xs font-bold text-slate-300 mb-2">Group {g.name}</div>
                    <table className="w-full text-[11px] font-mono">
                      <tbody>
                        {g.rows.map((r, i) => {
                          const t = getTeamById(r.teamId);
                          const isMe = r.teamId === active.userTeamId;
                          return (
                            <tr key={r.teamId} className={isMe ? 'text-[#B8F22D] font-bold' : i < 2 ? 'text-white' : 'text-slate-400'}>
                              <td className="py-1 pr-2">{i + 1}</td>
                              <td className="py-1 font-sans truncate max-w-[110px]">{t.name}</td>
                              <td className="py-1 text-right tabular-nums">{r.played}</td>
                              <td className="py-1 text-right tabular-nums pl-2">{r.gf - r.ga}</td>
                              <td className="py-1 text-right tabular-nums pl-2 font-bold">{r.points}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}

            {/* Knockout Bracket */}
            {(active.stage === 'knockout' || (active.stage === 'finished' && active.bracket.length > 0)) && (
              <div className="flex flex-col gap-5">
                {Array.from(new Set(active.bracket.map((b) => b.round)))
                  .sort((a, b) => a - b)
                  .map((round) => {
                    const matches = active.bracket.filter((b) => b.round === round);
                    return (
                      <div key={round} className="flex flex-col gap-2">
                        <h3 className="text-xs font-bold text-slate-400">{getRoundLabel(active, round)}</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          {matches.map((m) => {
                            const h = m.homeId ? getTeamById(m.homeId) : null;
                            const a = m.awayId ? getTeamById(m.awayId) : null;
                            const involvesMe = m.homeId === active.userTeamId || m.awayId === active.userTeamId;
                            return (
                              <div
                                key={m.id}
                                className={`bg-[#131A26] border rounded-md px-3 py-2.5 text-xs flex flex-col gap-1 ${involvesMe ? 'border-[#B8F22D]/60' : 'border-white/10'}`}
                              >
                                <div className={`flex justify-between ${m.winnerId && m.winnerId === m.homeId ? 'text-[#B8F22D] font-bold' : 'text-slate-200'}`}>
                                  <span className="truncate">{h ? h.name : 'TBD'}</span>
                                  <span className="font-mono tabular-nums">{m.homeGoals ?? '–'}</span>
                                </div>
                                <div className={`flex justify-between ${m.winnerId && m.winnerId === m.awayId ? 'text-[#B8F22D] font-bold' : 'text-slate-200'}`}>
                                  <span className="truncate">{a ? a.name : 'TBD'}</span>
                                  <span className="font-mono tabular-nums">{m.awayGoals ?? '–'}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
