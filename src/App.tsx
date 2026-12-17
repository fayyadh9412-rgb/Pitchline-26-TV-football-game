import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioManager } from './game/audio/AudioManager.ts';
import { MatchEngine } from './game/core/MatchEngine.ts';
import { RemoteInputManager } from './game/input/RemoteInputManager.ts';
import {
  advanceManagerRound,
  applyPlayerCareerXP,
  buildCustomPlayerProfile,
} from './game/modes/CareerManager.ts';
import { LIVE_CHALLENGES, LiveChallenge } from './game/modes/Challenges.ts';
import { recordTournamentUserResult } from './game/modes/TournamentManager.ts';
import { Canvas3DFallback } from './game/rendering/Canvas3DFallback.ts';
import { IRenderSystem } from './game/rendering/IRenderSystem.ts';
import { RenderingSystem } from './game/rendering/RenderingSystem.ts';
import { SavePayload, SaveSystem } from './game/storage/SaveSystem.ts';
import { CLUB_TEAMS, getTeamById, kitsClash } from './game/teams.ts';
import { CameraMode, GameSettings, HUDMatchSnapshot, MatchConfig, TeamData } from './game/types.ts';
import { ManagerCareerScreen, PlayerCareerScreen } from './ui/CareerScreens.tsx';
import { ChallengesScreen, SquadHubScreen } from './ui/ChallengesScreen.tsx';
import { AppScreen, MainMenu } from './ui/MainMenu.tsx';
import { MatchHUD } from './ui/MatchHUD.tsx';
import { PauseMenu } from './ui/PauseMenu.tsx';
import { PostMatchScreen } from './ui/PostMatchScreen.tsx';
import { QuickMatchSetup } from './ui/QuickMatchSetup.tsx';
import { SettingsScreen } from './ui/SettingsScreen.tsx';
import { SquadTacticsModal } from './ui/SquadTacticsModal.tsx';
import { TournamentScreens } from './ui/TournamentScreens.tsx';
import { activateFocusedElement, ensureInitialFocus, moveSpatialFocus } from './ui/UIManager.ts';

const CAMERA_CYCLE: CameraMode[] = ['broadcast', 'dynamic', 'tactical', 'player', 'replay'];

function cloneTeamWithCustomPro(team: TeamData, pro: ReturnType<typeof buildCustomPlayerProfile>): TeamData {
  const roster = team.roster.slice();
  const replaceIdx = roster.findIndex((p, i) => i < 11 && p.role === pro.role);
  roster[replaceIdx >= 0 ? replaceIdx : 9] = pro;
  return { ...team, roster };
}

function makeAttractConfig(preset: GameSettings['preset']): MatchConfig {
  return {
    mode: 'attract',
    format: '11v11',
    homeTeam: CLUB_TEAMS[0],
    awayTeam: CLUB_TEAMS[1],
    awayUseAwayKit: false,
    weather: 'night',
    difficulty: 'professional',
    preset,
    halfLengthSeconds: 300,
    localTwoPlayer: false,
  };
}

export default function App() {
  const saveSysRef = useRef<SaveSystem | null>(null);
  if (!saveSysRef.current) saveSysRef.current = new SaveSystem();

  const [save, setSave] = useState<SavePayload>(() => saveSysRef.current!.load());
  const saveRef = useRef(save);
  saveRef.current = save;

  const [screen, setScreen] = useState<AppScreen>('menu');
  const screenRef = useRef<AppScreen>('menu');
  screenRef.current = screen;

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const [tacticsOpen, setTacticsOpen] = useState(false);
  const tacticsOpenRef = useRef(false);
  tacticsOpenRef.current = tacticsOpen;

  const [hud, setHud] = useState<HUDMatchSnapshot | null>(null);
  const [postMatchNote, setPostMatchNote] = useState<string | null>(null);
  const [lastRemoteEvent, setLastRemoteEvent] = useState('Press any remote button');
  const [gpuInfo, setGpuInfo] = useState('Detecting...');
  const [webglError, setWebglError] = useState<string | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const uiRootRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<IRenderSystem | null>(null);
  const engineRef = useRef<MatchEngine | null>(null);
  const inputRef = useRef<RemoteInputManager | null>(null);
  const audioRef = useRef<AudioManager | null>(null);
  const lastMatchConfigRef = useRef<MatchConfig | null>(null);
  const activeContextMetaRef = useRef<{
    kind: 'quick' | 'rush' | 'manager_career' | 'player_career' | 'knockout' | 'world_cup' | 'challenge';
    challenge?: LiveChallenge;
    userWasHome?: boolean;
  }>({ kind: 'quick' });

  const persistSave = useCallback((updater: (prev: SavePayload) => SavePayload) => {
    setSave((prev) => {
      const next = updater(prev);
      saveRef.current = next;
      saveSysRef.current?.save(next);
      return next;
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    persistSave((prev) => {
      const settings = { ...prev.settings, ...patch };
      if (patch.graphics !== undefined) rendererRef.current?.applyGraphicsPreset(settings.graphics);
      if (patch.smartAssist !== undefined && engineRef.current) engineRef.current.smartAssist = settings.smartAssist;
      if (patch.preset !== undefined && engineRef.current) engineRef.current.config.preset = settings.preset;
      if (patch.camera !== undefined && engineRef.current) engineRef.current.activeCamera = settings.camera;
      audioRef.current?.applySettings(settings);
      return { ...prev, settings };
    });
  }, [persistSave]);

  const handleMatchFinished = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.config.mode === 'attract') return;
    const meta = activeContextMetaRef.current;
    const hg = engine.scoreHome;
    const ag = engine.scoreAway;
    let note: string | null = null;

    const prev = saveRef.current;
    const next: SavePayload = { ...prev };
    next.history = [
      {
        id: `m_${Date.now()}`,
        dateIso: new Date().toISOString(),
        mode: meta.kind,
        homeName: engine.config.homeTeam.name,
        awayName: engine.config.awayTeam.name,
        scoreHome: hg,
        scoreAway: ag,
      },
      ...prev.history,
    ].slice(0, 25);

    if (meta.kind === 'manager_career' && prev.managerCareer) {
      const realH = meta.userWasHome ? hg : ag;
      const realA = meta.userWasHome ? ag : hg;
      next.managerCareer = advanceManagerRound(prev.managerCareer, realH, realA);
      note = `Manager Career updated · Round ${next.managerCareer.currentRound} complete`;
    } else if (meta.kind === 'knockout' && prev.knockoutTournament) {
      const realH = meta.userWasHome ? hg : ag;
      const realA = meta.userWasHome ? ag : hg;
      next.knockoutTournament = recordTournamentUserResult(prev.knockoutTournament, realH, realA);
      note = next.knockoutTournament.championId === next.knockoutTournament.userTeamId
        ? 'Knockout Cup Champions!'
        : next.knockoutTournament.stage === 'finished'
          ? 'Eliminated from the Knockout Cup'
          : 'Advanced to the next round';
    } else if (meta.kind === 'world_cup' && prev.worldCup) {
      const realH = meta.userWasHome ? hg : ag;
      const realA = meta.userWasHome ? ag : hg;
      next.worldCup = recordTournamentUserResult(prev.worldCup, realH, realA);
      note = next.worldCup.championId === next.worldCup.userTeamId
        ? 'World Champions!'
        : next.worldCup.stage === 'knockout'
          ? 'World Championship Bracket Updated'
          : next.worldCup.stage === 'finished'
            ? 'World Championship Campaign Ended'
            : `Group Stage Matchday ${next.worldCup.groupMatchday} of 3 complete`;
    } else if (meta.kind === 'player_career' && prev.playerCareer) {
      const proGoals = engine.events.filter(
        (e) => e.type === 'goal' && e.playerName === prev.playerCareer!.playerName,
      ).length;
      const res = applyPlayerCareerXP(prev.playerCareer, proGoals, hg > ag, hg === ag);
      next.playerCareer = res.updated;
      note = `+${res.xpEarned} XP earned${res.leveledUp ? ` · Leveled up to Level ${res.updated.level} (OVR ${res.updated.ovr})` : ''}`;
    } else if (meta.kind === 'challenge' && meta.challenge) {
      if (meta.challenge.checkCompleted(hg, ag)) {
        next.completedChallenges = {
          ...prev.completedChallenges,
          [meta.challenge.id]: { stars: 3, bestScore: `${hg}–${ag}` },
        };
        note = 'Challenge objective completed!';
      } else {
        note = 'Challenge objective not met — try a rematch.';
      }
    }

    saveRef.current = next;
    saveSysRef.current?.save(next);
    setSave(next);

    setPostMatchNote(note);
    setPaused(false);
    setTacticsOpen(false);
    setScreen('post_match');
    inputRef.current?.setContext('menu');
  }, []);

  const loadEngineConfig = useCallback((cfg: MatchConfig) => {
    const engine = new MatchEngine(cfg, handleMatchFinished);
    engine.smartAssist = saveRef.current.settings.smartAssist;
    engine.activeCamera = saveRef.current.settings.camera;
    engineRef.current = engine;
    if (inputRef.current) {
      inputRef.current.localTwoPlayer = cfg.localTwoPlayer;
    }
    rendererRef.current?.loadMatch(engine);
    if (cfg.mode !== 'attract') {
      lastMatchConfigRef.current = cfg;
      setHud(engine.buildHUDSnapshot(60, 1, rendererRef.current?.perf.activeTier ?? 'medium'));
    }
  }, [handleMatchFinished]);

  const startPlayableMatch = useCallback((
    cfg: MatchConfig,
    meta: typeof activeContextMetaRef.current,
  ) => {
    audioRef.current?.unlock();
    activeContextMetaRef.current = meta;
    setPostMatchNote(null);
    setPaused(false);
    setTacticsOpen(false);
    loadEngineConfig(cfg);
    setScreen('playing');
    inputRef.current?.setContext('match');
  }, [loadEngineConfig]);

  const returnToMainMenu = useCallback(() => {
    setPaused(false);
    setTacticsOpen(false);
    setScreen('menu');
    inputRef.current?.setContext('menu');
    loadEngineConfig(makeAttractConfig(saveRef.current.settings.preset));
  }, [loadEngineConfig]);

  const cycleCamera = useCallback(() => {
    const cur = saveRef.current.settings.camera;
    const next = CAMERA_CYCLE[(CAMERA_CYCLE.indexOf(cur) + 1) % CAMERA_CYCLE.length];
    updateSettings({ camera: next });
  }, [updateSettings]);

  // Helper to get active top-most focus scope
  const getActiveScope = useCallback((): HTMLElement | null => {
    const root = uiRootRef.current;
    if (!root) return null;
    const scopes = root.querySelectorAll<HTMLElement>('[data-tv-scope="true"]');
    return scopes.length > 0 ? scopes[scopes.length - 1] : root;
  }, []);

  // Re-establish crisp TV focus whenever active screen/modal changes
  useEffect(() => {
    if (screen === 'playing' && !paused && !tacticsOpen) return;
    const id = window.setTimeout(() => {
      ensureInitialFocus(getActiveScope());
    }, 30);
    return () => window.clearTimeout(id);
  }, [screen, paused, tacticsOpen, getActiveScope]);

  // Mount Three.js RenderingSystem, RemoteInputManager, AudioManager, and main loop ONCE
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const audio = new AudioManager();
    audio.applySettings(saveRef.current.settings);
    audioRef.current = audio;

    const input = new RemoteInputManager();
    inputRef.current = input;
    input.setContext('menu');
    input.setCallbacks({
      onAnyRemoteActivity: (btn, action) => {
        audio.unlock();
        setLastRemoteEvent(`${btn} (${action})`);
      },
      onMenuNav: (dir) => {
        audio.playMenuTick();
        moveSpatialFocus(getActiveScope(), dir);
      },
      onMenuSelect: () => {
        audio.playMenuSelect();
        activateFocusedElement(getActiveScope());
      },
      onCameraCycle: () => {
        if (screenRef.current === 'playing' && !pausedRef.current) {
          cycleCamera();
        }
      },
      onPlayPause: () => {
        if (screenRef.current === 'playing' && !tacticsOpenRef.current) {
          const next = !pausedRef.current;
          setPaused(next);
          if (engineRef.current) engineRef.current.paused = next;
          input.setContext(next ? 'menu' : 'match');
        }
      },
      onBack: () => {
        audio.playMenuTick();
        if (tacticsOpenRef.current) {
          setTacticsOpen(false);
          return;
        }
        if (screenRef.current === 'playing') {
          const next = !pausedRef.current;
          setPaused(next);
          if (engineRef.current) engineRef.current.paused = next;
          input.setContext(next ? 'menu' : 'match');
          return;
        }
        if (screenRef.current === 'post_match') {
          const k = activeContextMetaRef.current.kind;
          if (k === 'manager_career') setScreen('manager_career');
          else if (k === 'player_career') setScreen('player_career');
          else if (k === 'knockout' || k === 'world_cup') setScreen('tournaments');
          else if (k === 'challenge') setScreen('challenges');
          else returnToMainMenu();
          return;
        }
        if (screenRef.current !== 'menu') {
          setScreen('menu');
        }
      },
    });
    input.attach();

    const attract = new MatchEngine(makeAttractConfig(saveRef.current.settings.preset));
    engineRef.current = attract;

    let rs: IRenderSystem;
    let webglFailReason: string | undefined;
    try {
      const glRs = new RenderingSystem(mount, saveRef.current.settings.graphics);
      try {
        glRs.loadMatch(attract);
        rs = glRs;
      } catch (loadErr) {
        webglFailReason = loadErr instanceof Error ? loadErr.message : 'WebGL scene setup failed.';
        glRs.dispose();
        throw loadErr;
      }
    } catch (err) {
      if (!webglFailReason) {
        webglFailReason = err instanceof Error ? err.message : 'WebGL initialization failed.';
      }
      try {
        rs = new Canvas3DFallback(mount, saveRef.current.settings.graphics, webglFailReason);
        rs.loadMatch(attract);
      } catch (fallbackErr) {
        const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : 'Canvas renderer failed.';
        setWebglError(`${webglFailReason} · Fallback: ${fbMsg}`);
        return () => {
          input.detach();
          audio.dispose();
        };
      }
    }
    rendererRef.current = rs;
    setGpuInfo(rs.backendLabel.slice(0, 48));

    const onResize = () => rs.resize();
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let lastTime = performance.now();
    let lastHudPush = 0;
    let disposed = false;

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const engine = engineRef.current;
      if (engine) {
        const { p1, p2 } = input.pollMatchInputs();
        const alpha = engine.advanceFrame(dt, p1, p2);

        const audioEvents = engine.drainAudioEvents();
        if (engine.config.mode !== 'attract') {
          for (let i = 0; i < audioEvents.length; i++) {
            audio.playMatchEvent(audioEvents[i]);
          }
        }
        audio.updateAmbience(
          screenRef.current === 'playing' && !pausedRef.current,
          engine.crowdExcitement,
          engine.config.weather === 'rainy',
        );

        const p1Power = p1.actionDown ? Math.min(1, Math.max(0, (p1.actionHoldTime - 0.14) / 0.72)) : 0;
        rs.render(engine, saveRef.current.settings.camera, alpha, dt, now, p1Power);

        // Throttle React HUD state updates to ~15Hz for zero layout thrash
        if (screenRef.current === 'playing' && now - lastHudPush > 66) {
          lastHudPush = now;
          setHud(engine.buildHUDSnapshot(rs.perf.fps, rs.perf.renderScale, rs.perf.activeTier));
        }
      }

      rs.scheduleNextFrame(tick, (id) => { frameId = id; });
    };

    rs.scheduleNextFrame(tick, (id) => { frameId = id; });

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      input.detach();
      audio.dispose();
      rs.dispose();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResume = () => {
    setPaused(false);
    setTacticsOpen(false);
    if (engineRef.current) engineRef.current.paused = false;
    inputRef.current?.setContext('match');
  };

  const handleContinuePostMatch = () => {
    const k = activeContextMetaRef.current.kind;
    if (k === 'manager_career') {
      loadEngineConfig(makeAttractConfig(save.settings.preset));
      setScreen('manager_career');
    } else if (k === 'player_career') {
      loadEngineConfig(makeAttractConfig(save.settings.preset));
      setScreen('player_career');
    } else if (k === 'knockout' || k === 'world_cup') {
      loadEngineConfig(makeAttractConfig(save.settings.preset));
      setScreen('tournaments');
    } else if (k === 'challenge') {
      loadEngineConfig(makeAttractConfig(save.settings.preset));
      setScreen('challenges');
    } else {
      returnToMainMenu();
    }
  };

  const launchInstantQuick = () => {
    const home = CLUB_TEAMS[0];
    const away = CLUB_TEAMS[2];
    startPlayableMatch(
      {
        mode: 'quick',
        format: '11v11',
        homeTeam: home,
        awayTeam: away,
        awayUseAwayKit: kitsClash(home.homeKit.primary, away.homeKit.primary),
        weather: 'night',
        difficulty: save.settings.difficulty,
        preset: save.settings.preset,
        halfLengthSeconds: save.settings.halfLengthSeconds,
        localTwoPlayer: false,
      },
      { kind: 'quick' },
    );
  };

  const launchInstantRush = () => {
    const home = CLUB_TEAMS[1];
    const away = CLUB_TEAMS[6];
    startPlayableMatch(
      {
        mode: 'rush',
        format: '5v5',
        homeTeam: home,
        awayTeam: away,
        awayUseAwayKit: kitsClash(home.homeKit.primary, away.homeKit.primary),
        weather: 'night',
        difficulty: save.settings.difficulty,
        preset: save.settings.preset,
        halfLengthSeconds: 120,
        localTwoPlayer: false,
      },
      { kind: 'rush' },
    );
  };

  const launchFixtureAsUserHome = (
    kind: 'manager_career' | 'knockout' | 'world_cup',
    fixtureHomeId: string,
    fixtureAwayId: string,
    userTeamId: string,
    isKnockout: boolean,
  ) => {
    const userWasHome = fixtureHomeId === userTeamId;
    const userTeam = getTeamById(userTeamId);
    const oppTeam = getTeamById(userWasHome ? fixtureAwayId : fixtureHomeId);
    const clash = kitsClash(userTeam.homeKit.primary, oppTeam.homeKit.primary);
    const weathers: MatchConfig['weather'][] = ['night', 'sunny', 'cloudy', 'rainy'];
    const weather = weathers[(userTeam.rating + oppTeam.rating) % weathers.length];
    startPlayableMatch(
      {
        mode: kind === 'manager_career' ? 'career_manager' : kind === 'knockout' ? 'tournament' : 'world_cup',
        format: '11v11',
        homeTeam: userTeam,
        awayTeam: oppTeam,
        awayUseAwayKit: clash,
        weather,
        difficulty: save.settings.difficulty,
        preset: save.settings.preset,
        halfLengthSeconds: save.settings.halfLengthSeconds,
        localTwoPlayer: false,
        knockout: isKnockout,
        homeTactics: kind === 'manager_career' && save.managerCareer
          ? { formation: save.managerCareer.formation, mentality: save.managerCareer.mentality, pressing: save.managerCareer.pressing }
          : undefined,
      },
      { kind, userWasHome },
    );
  };

  const launchChallenge = (ch: LiveChallenge) => {
    const home = getTeamById(ch.homeTeamId);
    const away = getTeamById(ch.awayTeamId);
    startPlayableMatch(
      {
        mode: 'challenge',
        format: ch.format,
        homeTeam: home,
        awayTeam: away,
        awayUseAwayKit: kitsClash(home.homeKit.primary, away.homeKit.primary),
        weather: ch.weather,
        difficulty: ch.difficulty,
        preset: save.settings.preset,
        halfLengthSeconds: ch.halfLengthSeconds,
        localTwoPlayer: false,
        challengeId: ch.id,
        startMinute: ch.startMinute,
        initialScoreHome: ch.initialHome,
        initialScoreAway: ch.initialAway,
      },
      { kind: 'challenge', challenge: ch },
    );
  };

  const launchPlayerCareerMatch = () => {
    const pc = save.playerCareer;
    if (!pc) return;
    const baseClub = getTeamById(pc.clubId);
    const pro = buildCustomPlayerProfile(pc);
    const homeWithPro = cloneTeamWithCustomPro(baseClub, pro);
    const oppPool = CLUB_TEAMS.filter((c) => c.id !== pc.clubId);
    const opp = oppPool[pc.matchesPlayed % oppPool.length];
    startPlayableMatch(
      {
        mode: 'career_player',
        format: '11v11',
        homeTeam: homeWithPro,
        awayTeam: opp,
        awayUseAwayKit: kitsClash(homeWithPro.homeKit.primary, opp.homeKit.primary),
        weather: pc.matchesPlayed % 2 === 0 ? 'sunny' : 'night',
        difficulty: save.settings.difficulty,
        preset: save.settings.preset,
        halfLengthSeconds: save.settings.halfLengthSeconds,
        localTwoPlayer: false,
        playerLockedId: pro.id,
      },
      { kind: 'player_career' },
    );
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0B0F16]">
      {/* Dedicated isolated WebGL canvas mount (never touched by React HUD re-renders) */}
      <div ref={canvasMountRef} className="absolute inset-0 z-0" />

      {webglError && (
        <div className="fixed inset-0 z-50 bg-[#0B0F16] flex items-center justify-center p-8 text-center">
          <div className="max-w-md bg-[#131A26] border border-white/15 rounded-lg p-6 flex flex-col gap-3">
            <h1 className="font-display text-3xl font-bold text-white">3D Renderer Unavailable</h1>
            <p className="text-sm text-slate-300">{webglError}</p>
            <p className="text-xs text-slate-400">Enable WebGL / hardware acceleration in your browser or Android TV WebView settings to play Pitchline FC.</p>
          </div>
        </div>
      )}

      {/* Semantic DOM UI & HUD overlay root */}
      <div ref={uiRootRef} className="relative z-10 w-full h-full pointer-events-none">
        <div className="pointer-events-auto">
          {screen === 'menu' && (
            <MainMenu
              save={save}
              onNavigate={(s) => setScreen(s)}
              onInstantKickOff={launchInstantQuick}
              onInstantRush={launchInstantRush}
            />
          )}

          {screen === 'quick_match' && (
            <QuickMatchSetup
              settings={save.settings}
              onStartMatch={(cfg) => startPlayableMatch(cfg, { kind: cfg.format === '5v5' ? 'rush' : 'quick' })}
              onBack={() => setScreen('menu')}
            />
          )}

          {screen === 'manager_career' && (
            <ManagerCareerScreen
              save={save.managerCareer}
              onUpdate={(next) => persistSave((p) => ({ ...p, managerCareer: next }))}
              onPlayFixture={(h, a) => {
                if (save.managerCareer) launchFixtureAsUserHome('manager_career', h, a, save.managerCareer.clubId, false);
              }}
              onBack={() => setScreen('menu')}
            />
          )}

          {screen === 'player_career' && (
            <PlayerCareerScreen
              save={save.playerCareer}
              onUpdate={(next) => persistSave((p) => ({ ...p, playerCareer: next }))}
              onPlayMatch={launchPlayerCareerMatch}
              onBack={() => setScreen('menu')}
            />
          )}

          {screen === 'tournaments' && (
            <TournamentScreens
              knockout={save.knockoutTournament}
              worldCup={save.worldCup}
              onUpdateKnockout={(t) => persistSave((p) => ({ ...p, knockoutTournament: t }))}
              onUpdateWorldCup={(t) => persistSave((p) => ({ ...p, worldCup: t }))}
              onPlayMatch={(kind, h, a, isKo) => {
                const active = kind === 'world_cup' ? save.worldCup : save.knockoutTournament;
                if (active) launchFixtureAsUserHome(kind, h, a, active.userTeamId, isKo);
              }}
              onBack={() => setScreen('menu')}
            />
          )}

          {screen === 'challenges' && (
            <ChallengesScreen
              completed={save.completedChallenges}
              onStartChallenge={launchChallenge}
              onBack={() => setScreen('menu')}
            />
          )}

          {screen === 'squad_hub' && <SquadHubScreen onBack={() => setScreen('menu')} />}

          {screen === 'settings' && (
            <SettingsScreen
              settings={save.settings}
              history={save.history}
              lastRemoteEvent={lastRemoteEvent}
              gpuInfo={gpuInfo}
              onUpdate={updateSettings}
              onResetSave={() => {
                const fresh = saveSysRef.current!.reset();
                setSave(fresh);
                audioRef.current?.applySettings(fresh.settings);
                rendererRef.current?.applyGraphicsPreset(fresh.settings.graphics);
              }}
              onBack={() => setScreen('menu')}
            />
          )}

          {screen === 'playing' && hud && (
            <MatchHUD
              hud={hud}
              settings={save.settings}
              onPause={() => {
                setPaused(true);
                if (engineRef.current) engineRef.current.paused = true;
                inputRef.current?.setContext('menu');
              }}
              onCycleCamera={cycleCamera}
            />
          )}

          {screen === 'playing' && paused && !tacticsOpen && engineRef.current && (
            <PauseMenu
              engine={engineRef.current}
              settings={save.settings}
              onResume={handleResume}
              onOpenTactics={() => setTacticsOpen(true)}
              onChangeCamera={(cam) => updateSettings({ camera: cam })}
              onTogglePreset={() => updateSettings({ preset: save.settings.preset === 'authentic' ? 'competitive' : 'authentic' })}
              onToggleMute={() => updateSettings({ muted: !save.settings.muted })}
              onRestart={() => {
                if (lastMatchConfigRef.current) {
                  startPlayableMatch(lastMatchConfigRef.current, activeContextMetaRef.current);
                }
              }}
              onQuit={returnToMainMenu}
            />
          )}

          {screen === 'playing' && tacticsOpen && engineRef.current && (
            <SquadTacticsModal
              engine={engineRef.current}
              onClose={() => setTacticsOpen(false)}
              onChanged={() => {
                // Rebuild player rigs if a substitution happened so updated kit numbers render immediately
                if (engineRef.current && rendererRef.current) {
                  rendererRef.current.loadMatch(engineRef.current);
                }
              }}
            />
          )}

          {screen === 'post_match' && engineRef.current && (
            <PostMatchScreen
              engine={engineRef.current}
              note={postMatchNote}
              onRematch={() => {
                if (lastMatchConfigRef.current) {
                  const cfg = activeContextMetaRef.current.challenge
                    ? LIVE_CHALLENGES.find((c) => c.id === activeContextMetaRef.current.challenge!.id)
                    : null;
                  if (cfg) launchChallenge(cfg);
                  else startPlayableMatch(lastMatchConfigRef.current, activeContextMetaRef.current);
                }
              }}
              onContinue={handleContinuePostMatch}
            />
          )}
        </div>
      </div>
    </div>
  );
}
