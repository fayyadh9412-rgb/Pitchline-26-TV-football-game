import { Award, Briefcase, Flame, Globe2, Play, Settings, Shield, Trophy, User } from 'lucide-react';
import { SavePayload } from '../game/storage/SaveSystem.ts';
import { getTeamById } from '../game/teams.ts';
import { focusOnMouseEnter } from './UIManager.ts';

export type AppScreen =
  | 'menu'
  | 'quick_match'
  | 'manager_career'
  | 'player_career'
  | 'tournaments'
  | 'challenges'
  | 'squad_hub'
  | 'settings'
  | 'playing'
  | 'post_match';

interface MainMenuProps {
  save: SavePayload;
  onNavigate: (screen: AppScreen) => void;
  onInstantKickOff: () => void;
  onInstantRush: () => void;
}

export function MainMenu({ save, onNavigate, onInstantKickOff, onInstantRush }: MainMenuProps) {
  const managerClub = save.managerCareer ? getTeamById(save.managerCareer.clubId).name : null;
  const playerClub = save.playerCareer ? `${save.playerCareer.playerName} · OVR ${save.playerCareer.ovr}` : null;
  const completedCount = Object.keys(save.completedChallenges).length;

  const tiles: Array<{
    id: string;
    title: string;
    meta: string;
    icon: typeof Play;
    action: () => void;
  }> = [
    { id: 'kickoff', title: 'Kick-Off Setup', meta: '11v11 · 5v5 · Local 2P', icon: Play, action: () => onNavigate('quick_match') },
    { id: 'rush', title: '5v5 Rush', meta: 'Instant small-sided match', icon: Flame, action: onInstantRush },
    { id: 'manager', title: 'Manager Career', meta: managerClub ? `${managerClub} · S${save.managerCareer!.season}` : 'Club season & transfers', icon: Briefcase, action: () => onNavigate('manager_career') },
    { id: 'player', title: 'Player Career', meta: playerClub ?? 'Archetypes & XP growth', icon: User, action: () => onNavigate('player_career') },
    { id: 'worldcup', title: 'Tournaments', meta: 'Knockout · 48-Team Cup', icon: Globe2, action: () => onNavigate('tournaments') },
    { id: 'challenges', title: 'Live Challenges', meta: `${completedCount} of 4 completed`, icon: Award, action: () => onNavigate('challenges') },
    { id: 'squad', title: 'Club & Squads', meta: 'Browse 64 teams & rosters', icon: Shield, action: () => onNavigate('squad_hub') },
    { id: 'settings', title: 'Settings & TV', meta: 'Graphics · Remote · APK', icon: Settings, action: () => onNavigate('settings') },
  ];

  return (
    <div
      data-tv-scope="true"
      className="fixed inset-0 z-10 flex flex-col justify-between pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(11,15,22,0.88) 0%, rgba(11,15,22,0.48) 46%, rgba(11,15,22,0.16) 100%), linear-gradient(0deg, rgba(11,15,22,0.92) 0%, rgba(11,15,22,0.22) 44%, rgba(11,15,22,0.52) 100%)',
      }}
    >
      {/* Top Bar (3-zone contract) */}
      <header className="flex items-center justify-between gap-8 px-10 py-6 pointer-events-auto">
        <div className="font-display text-2xl font-bold tracking-wide text-white whitespace-nowrap shrink-0">
          Pitchline FC
        </div>
        <div className="hidden md:flex items-center gap-4 text-xs text-slate-300 whitespace-nowrap shrink-0">
          <span>D-Pad Move</span>
          <span aria-hidden="true">·</span>
          <span>OK Select</span>
          <span aria-hidden="true">·</span>
          <span>Hold OK Shoot or Tackle</span>
          <span aria-hidden="true">·</span>
          <span>Back Pause</span>
        </div>
        <button
          type="button"
          data-tv-item="true"
          onMouseEnter={focusOnMouseEnter}
          onClick={() => onNavigate('settings')}
          className="tv-focusable px-4 py-2 text-xs font-semibold text-slate-100 bg-[#141B26]/90 border border-white/15 rounded-md hover:bg-[#1B2433] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Settings
        </button>
      </header>

      {/* Main focal hero anchored bottom-left so live 3D stadium dominates upper/right viewport */}
      <div className="px-10 pb-9 flex flex-col gap-7 pointer-events-auto">
        <div className="max-w-xl flex flex-col gap-3">
          <div className="text-xs font-semibold text-[#B8F22D] tracking-wide">
            {save.settings.preset === 'authentic' ? 'Authentic Gameplay' : 'Competitive Gameplay'} · Android TV Remote Ready
          </div>
          <h1 className="font-display text-5xl md:text-6xl font-bold text-white leading-[0.98] text-balance">
            Championship Football on the Big Screen
          </h1>
          <p className="text-sm md:text-base text-slate-300 leading-relaxed max-w-lg">
            Real-time 3D match simulation with deterministic ball physics, full match rules, and complete control from your Xiaomi Mi TV Stick remote.
          </p>
          <div className="pt-2 flex items-center gap-4">
            <button
              type="button"
              data-tv-item="true"
              data-tv-default="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={onInstantKickOff}
              className="tv-focusable inline-flex items-center gap-2.5 px-6 py-3 bg-[#B8F22D] text-[#0B0F16] font-bold text-sm rounded-md hover:bg-[#c8f752] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Play Quick Match
            </button>
            {save.worldCup && (
              <button
                type="button"
                data-tv-item="true"
                onMouseEnter={focusOnMouseEnter}
                onClick={() => onNavigate('tournaments')}
                className="tv-focusable inline-flex items-center gap-2 px-5 py-3 bg-[#141B26]/92 text-white border border-white/15 font-semibold text-sm rounded-md hover:bg-[#1B2433] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trophy className="w-4 h-4 text-[#B8F22D]" />
                Resume 48-Team Cup
              </button>
            )}
          </div>
        </div>

        {/* Mode selection grid (10-foot readable, single elevation, zero pills) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 max-w-6xl">
          {tiles.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                data-tv-item="true"
                onMouseEnter={focusOnMouseEnter}
                onClick={t.action}
                className="tv-focusable text-left flex flex-col gap-1.5 px-4 py-3.5 bg-[#111823]/92 border border-white/12 rounded-md hover:bg-[#182232] cursor-pointer min-h-[78px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xl font-bold text-white leading-tight truncate">{t.title}</span>
                  <Icon className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
                <span className="text-xs text-slate-400 truncate">{t.meta}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
