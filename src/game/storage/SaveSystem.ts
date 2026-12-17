import { FormationId, GameSettings, Mentality, PlayerRole, PressingStyle } from '../types.ts';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LeagueRow {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
}

export interface CareerFixture {
  round: number;
  homeId: string;
  awayId: string;
  played: boolean;
  homeGoals?: number;
  awayGoals?: number;
}

export interface ManagerCareerSave {
  clubId: string;
  managerName: string;
  season: number;
  budgetMillions: number;
  currentRound: number;
  formation: FormationId;
  mentality: Mentality;
  pressing: PressingStyle;
  table: LeagueRow[];
  fixtures: CareerFixture[];
  signedPlayerNames: string[];
}

export type PlayerArchetype = 'finisher' | 'playmaker' | 'winger' | 'box-to-box' | 'stopper';

export interface PlayerCareerSave {
  playerName: string;
  number: number;
  role: PlayerRole;
  archetype: PlayerArchetype;
  clubId: string;
  level: number;
  xp: number;
  ovr: number;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  matchesPlayed: number;
  goals: number;
  wins: number;
  season: number;
}

export interface BracketMatch {
  id: string;
  round: number; // 0=R32, 1=R16, 2=QF, 3=SF, 4=Final (or shifted for 8/16-team)
  homeId: string | null;
  awayId: string | null;
  homeGoals?: number;
  awayGoals?: number;
  winnerId?: string;
}

export interface WorldCupGroup {
  name: string; // A..L
  rows: LeagueRow[];
  fixtures: CareerFixture[];
}

export interface TournamentSave {
  id: string;
  kind: 'knockout' | 'world_cup';
  title: string;
  userTeamId: string;
  stage: 'group' | 'knockout' | 'finished';
  groupMatchday: number;
  groups: WorldCupGroup[];
  bracket: BracketMatch[];
  championId?: string;
}

export interface MatchHistoryEntry {
  id: string;
  dateIso: string;
  mode: string;
  homeName: string;
  awayName: string;
  scoreHome: number;
  scoreAway: number;
}

export interface SavePayload {
  version: number;
  settings: GameSettings;
  managerCareer: ManagerCareerSave | null;
  playerCareer: PlayerCareerSave | null;
  knockoutTournament: TournamentSave | null;
  worldCup: TournamentSave | null;
  completedChallenges: Record<string, { stars: number; bestScore: string }>;
  history: MatchHistoryEntry[];
}

export const SAVE_KEY = 'pitchline_fc_save_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: 'auto',
  preset: 'authentic',
  difficulty: 'semi-pro',
  camera: 'broadcast',
  smartAssist: true,
  halfLengthSeconds: 180,
  masterVolume: 0.85,
  sfxVolume: 0.9,
  crowdVolume: 0.65,
  muted: false,
  showRadar: true,
  showControlsHint: true,
  showPerfOverlay: false,
};

export function createDefaultSave(): SavePayload {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    managerCareer: null,
    playerCareer: null,
    knockoutTournament: null,
    worldCup: null,
    completedChallenges: {},
    history: [],
  };
}

export class SaveSystem {
  private readonly storage: StorageAdapter | null;

  constructor(adapter?: StorageAdapter) {
    if (adapter) {
      this.storage = adapter;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      this.storage = window.localStorage;
    } else {
      this.storage = null;
    }
  }

  public load(): SavePayload {
    if (!this.storage) return createDefaultSave();
    try {
      const raw = this.storage.getItem(SAVE_KEY);
      if (!raw) return createDefaultSave();
      const parsed = JSON.parse(raw) as Partial<SavePayload>;
      if (!parsed || typeof parsed !== 'object') return createDefaultSave();
      const base = createDefaultSave();
      return {
        ...base,
        ...parsed,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        completedChallenges: parsed.completedChallenges ?? {},
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, 25) : [],
      };
    } catch {
      return createDefaultSave();
    }
  }

  public save(data: SavePayload): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  public reset(): SavePayload {
    if (this.storage) {
      try {
        this.storage.removeItem(SAVE_KEY);
      } catch {
        // ignore
      }
    }
    const fresh = createDefaultSave();
    this.save(fresh);
    return fresh;
  }
}
