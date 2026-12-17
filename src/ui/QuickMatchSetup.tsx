import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { CLUB_TEAMS, INTERNATIONAL_TEAMS, kitsClash } from '../game/teams.ts';
import {
  DifficultyLevel,
  GameSettings,
  GameplayPreset,
  MatchConfig,
  MatchFormat,
  WeatherType,
} from '../game/types.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { focusOnMouseEnter } from './UIManager.ts';

interface QuickMatchSetupProps {
  settings: GameSettings;
  onStartMatch: (cfg: MatchConfig) => void;
  onBack: () => void;
}

const WEATHERS: WeatherType[] = ['night', 'sunny', 'cloudy', 'rainy'];
const DIFFICULTIES: DifficultyLevel[] = ['amateur', 'semi-pro', 'professional', 'world-class'];
const PRESETS: GameplayPreset[] = ['authentic', 'competitive'];
const FORMATS: MatchFormat[] = ['11v11', '5v5'];
const HALVES = [
  { sec: 120, label: '2 min / half' },
  { sec: 180, label: '3 min / half' },
  { sec: 240, label: '4 min / half' },
  { sec: 360, label: '6 min / half' },
];

export function QuickMatchSetup({ settings, onStartMatch, onBack }: QuickMatchSetupProps) {
  const [pool, setPool] = useState<'club' | 'international'>('club');
  const teams = useMemo(() => (pool === 'club' ? CLUB_TEAMS : INTERNATIONAL_TEAMS), [pool]);
  const [homeIdx, setHomeIdx] = useState(0);
  const [awayIdx, setAwayIdx] = useState(1);
  const [homeAwayKit, setHomeAwayKit] = useState(false);
  const [awayAwayKit, setAwayAwayKit] = useState(false);
  const [format, setFormat] = useState<MatchFormat>('11v11');
  const [weather, setWeather] = useState<WeatherType>('night');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(settings.difficulty);
  const [preset, setPreset] = useState<GameplayPreset>(settings.preset);
  const [halfSec, setHalfSec] = useState(settings.halfLengthSeconds);
  const [local2P, setLocal2P] = useState(false);

  const homeTeam = teams[homeIdx % teams.length];
  const awayTeam = teams[awayIdx % teams.length];

  const resolvedAwayKit = awayAwayKit || (
    !awayAwayKit && kitsClash(
      (homeAwayKit ? homeTeam.awayKit : homeTeam.homeKit).primary,
      awayTeam.homeKit.primary,
    )
  );

  const stepTeam = (side: 'home' | 'away', delta: number) => {
    const n = teams.length;
    if (side === 'home') {
      let next = (homeIdx + delta + n) % n;
      if (next === awayIdx) next = (next + delta + n) % n;
      setHomeIdx(next);
    } else {
      let next = (awayIdx + delta + n) % n;
      if (next === homeIdx) next = (next + delta + n) % n;
      setAwayIdx(next);
    }
  };

  const launch = () => {
    onStartMatch({
      mode: format === '5v5' ? 'rush' : 'quick',
      format,
      homeTeam,
      awayTeam,
      homeUseAwayKit: homeAwayKit,
      awayUseAwayKit: resolvedAwayKit,
      weather,
      difficulty,
      preset,
      halfLengthSeconds: halfSec,
      localTwoPlayer: local2P,
    });
  };

  const renderTeamCard = (side: 'home' | 'away') => {
    const team = side === 'home' ? homeTeam : awayTeam;
    const useAway = side === 'home' ? homeAwayKit : resolvedAwayKit;
    const kit = useAway ? team.awayKit : team.homeKit;
    return (
      <div className="bg-[#131A26]/95 border border-white/12 rounded-lg p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-semibold text-slate-200">{side === 'home' ? 'Home · Player 1' : local2P ? 'Away · Player 2' : 'Away · CPU'}</span>
          <span>{team.confederation} · {team.stadium}</span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => stepTeam(side, -1)}
            aria-label={`Previous ${side} team`}
            className="tv-focusable p-3 bg-[#1B2433] border border-white/12 rounded-md text-white cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center gap-2 text-center min-w-0">
            <TeamCrest team={team} size={64} />
            <div className="font-display text-3xl font-bold text-white leading-none truncate max-w-full">
              {team.name}
            </div>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              OVR {team.rating} · ATT {team.attack} · MID {team.midfield} · DEF {team.defense}
            </div>
          </div>

          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => stepTeam(side, 1)}
            aria-label={`Next ${side} team`}
            className="tv-focusable p-3 bg-[#1B2433] border border-white/12 rounded-md text-white cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          data-tv-item="true"
          onMouseEnter={focusOnMouseEnter}
          onClick={() => (side === 'home' ? setHomeAwayKit((v) => !v) : setAwayAwayKit((v) => !v))}
          className="tv-focusable flex items-center justify-between px-4 py-2.5 bg-[#1B2433] border border-white/10 rounded-md text-xs text-slate-200 cursor-pointer"
        >
          <span>Kit Selection</span>
          <span className="inline-flex items-center gap-2 font-semibold">
            <span className="w-3.5 h-3.5 rounded-sm border border-white/30" style={{ backgroundColor: kit.primary }} />
            <span className="w-3.5 h-3.5 rounded-sm border border-white/30" style={{ backgroundColor: kit.secondary }} />
            {useAway ? 'Away Kit' : 'Home Kit'}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/90 flex flex-col overflow-y-auto tv-scroll">
      <header className="flex items-center justify-between gap-8 px-10 py-6 border-b border-white/10">
        <h1 className="font-display text-3xl font-bold text-white whitespace-nowrap shrink-0">Kick-Off Setup</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => { setPool('club'); setHomeIdx(0); setAwayIdx(1); }}
            className={`tv-focusable px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${pool === 'club' ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#141B26] text-slate-300 border border-white/12'}`}
          >
            Clubs (16)
          </button>
          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => { setPool('international'); setHomeIdx(0); setAwayIdx(1); }}
            className={`tv-focusable px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${pool === 'international' ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#141B26] text-slate-300 border border-white/12'}`}
          >
            Nations (48)
          </button>
        </div>
        <button
          type="button"
          data-tv-item="true"
          onMouseEnter={focusOnMouseEnter}
          onClick={onBack}
          className="tv-focusable px-4 py-2 text-xs font-semibold text-slate-200 bg-[#141B26] border border-white/15 rounded-md cursor-pointer whitespace-nowrap shrink-0"
        >
          Back
        </button>
      </header>

      <div className="max-w-6xl w-full mx-auto px-10 py-7 flex flex-col gap-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
          {renderTeamCard('home')}
          {renderTeamCard('away')}
        </div>

        {/* Match options row */}
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => setFormat(FORMATS[(FORMATS.indexOf(format) + 1) % FORMATS.length])}
            className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
          >
            <span className="text-[11px] text-slate-400">Format</span>
            <span className="text-sm font-bold text-white">{format === '5v5' ? '5v5 Rush' : '11v11 Full'}</span>
          </button>

          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => setLocal2P((v) => !v)}
            className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
          >
            <span className="text-[11px] text-slate-400">Players</span>
            <span className="text-sm font-bold text-white">{local2P ? 'Local 2P' : '1P vs CPU'}</span>
          </button>

          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => setWeather(WEATHERS[(WEATHERS.indexOf(weather) + 1) % WEATHERS.length])}
            className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
          >
            <span className="text-[11px] text-slate-400">Weather</span>
            <span className="text-sm font-bold text-white capitalize">{weather}</span>
          </button>

          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => setDifficulty(DIFFICULTIES[(DIFFICULTIES.indexOf(difficulty) + 1) % DIFFICULTIES.length])}
            className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
          >
            <span className="text-[11px] text-slate-400">Difficulty</span>
            <span className="text-sm font-bold text-white capitalize">{difficulty}</span>
          </button>

          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => setPreset(PRESETS[(PRESETS.indexOf(preset) + 1) % PRESETS.length])}
            className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
          >
            <span className="text-[11px] text-slate-400">Preset</span>
            <span className="text-sm font-bold text-white capitalize">{preset}</span>
          </button>

          <button
            type="button"
            data-tv-item="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={() => {
              const i = HALVES.findIndex((h) => h.sec === halfSec);
              setHalfSec(HALVES[(i + 1) % HALVES.length].sec);
            }}
            className="tv-focusable flex flex-col gap-1 px-4 py-3 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
          >
            <span className="text-[11px] text-slate-400">Half Length</span>
            <span className="text-sm font-bold text-white">{HALVES.find((h) => h.sec === halfSec)?.label ?? '3 min'}</span>
          </button>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div className="text-xs text-slate-400">
            {local2P
              ? 'P1: TV Remote / Arrows + OK · P2: Second Bluetooth Gamepad or WASD + F'
              : 'Press OK on any option to cycle · Press Play Match to enter the stadium'}
          </div>
          <button
            type="button"
            data-tv-item="true"
            data-tv-default="true"
            onMouseEnter={focusOnMouseEnter}
            onClick={launch}
            className="tv-focusable inline-flex items-center gap-2.5 px-8 py-3.5 bg-[#B8F22D] text-[#0B0F16] font-bold text-base rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" />
            Play Match
          </button>
        </div>
      </div>
    </div>
  );
}
