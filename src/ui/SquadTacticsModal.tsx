import { useState } from 'react';
import { MatchEngine } from '../game/core/MatchEngine.ts';
import { FormationId, Mentality, PressingStyle } from '../game/types.ts';
import { focusOnMouseEnter } from './UIManager.ts';

interface SquadTacticsModalProps {
  engine: MatchEngine;
  onClose: () => void;
  onChanged: () => void;
}

const FORMATIONS_11: FormationId[] = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2'];
const MENTALITIES: Mentality[] = ['defensive', 'balanced', 'attacking', 'all-out'];
const PRESSING: PressingStyle[] = ['low-block', 'balanced', 'high-press'];

export function SquadTacticsModal({ engine, onClose, onChanged }: SquadTacticsModalProps) {
  const [selectedOutId, setSelectedOutId] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const tactics = engine.homeTactics;
  const starters = engine.players.filter((p) => p.team === 'home');
  const bench = engine.homeBench;
  const isRush = engine.config.format === '5v5';

  const applyTactic = (patch: Partial<typeof tactics>) => {
    engine.updateTactics('home', patch);
    setTick((n) => n + 1);
  };

  const doSub = (benchProfileId: string) => {
    if (!selectedOutId) return;
    if (engine.makeSubstitution('home', selectedOutId, benchProfileId)) {
      setSelectedOutId(null);
      setTick((n) => n + 1);
      onChanged();
    }
  };

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-40 bg-[#0B0F16]/90 flex items-center justify-center p-6">
      <div className="w-full max-w-5xl max-h-[88vh] bg-[#131A26] border border-white/15 rounded-lg flex flex-col overflow-hidden">
        <header className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-bold text-white leading-none">
              Tactics & Substitutions · {engine.config.homeTeam.name}
            </h2>
            <p className="text-xs text-slate-400 mt-1 tabular-nums">
              Substitutions used: {tactics.subsUsed} / {tactics.maxSubs} · Select a starter, then select a substitute
            </p>
          </div>
          <button
            type="button"
            data-tv-item="true"
            data-tv-default="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={onClose}
            className="tv-focusable px-4 py-2 bg-[#B8F22D] text-[#0B0F16] font-bold text-xs rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </header>

        <div className="p-6 overflow-y-auto tv-scroll flex flex-col gap-6">
          {/* Tactical controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs text-slate-400 font-semibold">Formation</span>
              <div className="flex flex-wrap gap-2">
                {(isRush ? (['1-2-1-1'] as FormationId[]) : FORMATIONS_11).map((f) => (
                  <button
                    key={f}
                    type="button"
                    data-tv-item="true"
                    onMouseEnter={focusOnMouseEnter}
                    onClick={() => applyTactic({ formation: f })}
                    className={`tv-focusable px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${tactics.formation === f ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#1B2433] text-slate-200 border border-white/10'}`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs text-slate-400 font-semibold">Mentality</span>
              <div className="flex flex-wrap gap-2">
                {MENTALITIES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    data-tv-item="true"
                    onMouseEnter={focusOnMouseEnter}
                    onClick={() => applyTactic({ mentality: m })}
                    className={`tv-focusable px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${tactics.mentality === m ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#1B2433] text-slate-200 border border-white/10'}`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs text-slate-400 font-semibold">Pressing</span>
              <div className="flex flex-wrap gap-2">
                {PRESSING.map((pr) => (
                  <button
                    key={pr}
                    type="button"
                    data-tv-item="true"
                    onMouseEnter={focusOnMouseEnter}
                    onClick={() => applyTactic({ pressing: pr })}
                    className={`tv-focusable px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${tactics.pressing === pr ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#1B2433] text-slate-200 border border-white/10'}`}
                  >
                    {pr}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* On-Pitch XI + Bench */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-white/10 pt-5">
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-white">On Pitch</h3>
              <div className="flex flex-col gap-1.5">
                {starters.map((p) => {
                  const selected = selectedOutId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={p.sentOff || tactics.subsUsed >= tactics.maxSubs}
                      data-tv-item="true"
                      onMouseEnter={focusOnMouseEnter}
                      onClick={() => setSelectedOutId(selected ? null : p.id)}
                      className={`tv-focusable flex items-center justify-between px-3 py-2 rounded-md text-xs cursor-pointer disabled:opacity-45 ${selected ? 'bg-[#B8F22D] text-[#0B0F16] font-bold' : 'bg-[#1B2433] text-slate-200 border border-white/10'}`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span className="font-mono w-7">{p.role}</span>
                        <span className="font-mono w-5 tabular-nums">{p.profile.number}</span>
                        <span className="truncate">{p.profile.name}</span>
                        {p.yellowCards > 0 && <span className="text-amber-400 font-bold">YC</span>}
                        {p.sentOff && <span className="text-red-500 font-bold">RC</span>}
                      </span>
                      <span className="font-mono tabular-nums">
                        OVR {p.profile.ovr} · STM {Math.round(p.stamina)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-bold text-white">
                Substitutes {selectedOutId ? '— Pick replacement' : ''}
              </h3>
              <div className="flex flex-col gap-1.5">
                {bench.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    disabled={!selectedOutId || tactics.subsUsed >= tactics.maxSubs}
                    data-tv-item="true"
                    onMouseEnter={focusOnMouseEnter}
                    onClick={() => doSub(b.id)}
                    className="tv-focusable flex items-center justify-between px-3 py-2 rounded-md text-xs bg-[#1B2433] text-slate-200 border border-white/10 cursor-pointer disabled:opacity-45"
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span className="font-mono w-7 text-slate-400">{b.role}</span>
                      <span className="font-mono w-5 tabular-nums">{b.number}</span>
                      <span className="truncate">{b.name}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#B8F22D]">OVR {b.ovr} · Fresh</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
