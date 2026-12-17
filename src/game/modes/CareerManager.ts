import {
  CareerFixture,
  LeagueRow,
  ManagerCareerSave,
  PlayerArchetype,
  PlayerCareerSave,
} from '../storage/SaveSystem.ts';
import { CLUB_TEAMS, getTeamById } from '../teams.ts';
import { PlayerProfile, PlayerRole } from '../types.ts';
import { applyFixtureResult, simulateQuickScore, sortStandings } from './TournamentManager.ts';

function generateRoundRobin(teamIds: string[]): CareerFixture[] {
  const ids = teamIds.slice();
  const n = ids.length;
  const fixtures: CareerFixture[] = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = ids[i];
      const b = ids[n - 1 - i];
      fixtures.push({
        round: r,
        homeId: r % 2 === 0 ? a : b,
        awayId: r % 2 === 0 ? b : a,
        played: false,
      });
    }
    const last = ids.pop()!;
    ids.splice(1, 0, last);
  }
  return fixtures;
}

export function createManagerCareer(clubId: string, managerName = 'Manager'): ManagerCareerSave {
  const club = getTeamById(clubId);
  // 8-club premier division for fast, rewarding TV seasons (14 or 7 rounds — 7 crisp rounds per season)
  const others = CLUB_TEAMS.filter((c) => c.id !== clubId)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 7)
    .map((c) => c.id);
  const leagueIds = [clubId, ...others];
  const table: LeagueRow[] = leagueIds.map((teamId) => ({
    teamId, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0,
  }));
  return {
    clubId,
    managerName,
    season: 1,
    budgetMillions: Math.round(28 + (club.rating - 75) * 4.5),
    currentRound: 0,
    formation: club.formation,
    mentality: 'balanced',
    pressing: 'balanced',
    table,
    fixtures: generateRoundRobin(leagueIds),
    signedPlayerNames: [],
  };
}

export function getNextManagerFixture(save: ManagerCareerSave): CareerFixture | null {
  return (
    save.fixtures.find(
      (f) => f.round === save.currentRound && !f.played && (f.homeId === save.clubId || f.awayId === save.clubId),
    ) ?? null
  );
}

export function advanceManagerRound(save: ManagerCareerSave, userHomeGoals: number, userAwayGoals: number): ManagerCareerSave {
  const copy: ManagerCareerSave = JSON.parse(JSON.stringify(save));
  const round = copy.currentRound;
  let seed = 400 + round * 17;
  let userWon = false;
  let userDrew = false;

  for (const f of copy.fixtures) {
    if (f.round !== round || f.played) continue;
    if (f.homeId === copy.clubId || f.awayId === copy.clubId) {
      applyFixtureResult(copy.table, f, userHomeGoals, userAwayGoals);
      const isHome = f.homeId === copy.clubId;
      const my = isHome ? userHomeGoals : userAwayGoals;
      const opp = isHome ? userAwayGoals : userHomeGoals;
      userWon = my > opp;
      userDrew = my === opp;
    } else {
      const [hg, ag] = simulateQuickScore(f.homeId, f.awayId, true, seed++);
      applyFixtureResult(copy.table, f, hg, ag);
    }
  }

  copy.table = sortStandings(copy.table);
  copy.budgetMillions += userWon ? 4 : userDrew ? 1 : 0;
  copy.currentRound++;
  return copy;
}

export function startNextManagerSeason(save: ManagerCareerSave): ManagerCareerSave {
  const next = createManagerCareer(save.clubId, save.managerName);
  next.season = save.season + 1;
  next.budgetMillions = save.budgetMillions + 22;
  next.formation = save.formation;
  next.mentality = save.mentality;
  next.pressing = save.pressing;
  next.signedPlayerNames = save.signedPlayerNames.slice();
  return next;
}

export interface TransferTarget {
  id: string;
  name: string;
  role: PlayerRole;
  ovr: number;
  feeMillions: number;
}

export const TRANSFER_MARKET: TransferTarget[] = [
  { id: 'tr_1', name: 'D. Alvarez', role: 'ST', ovr: 86, feeMillions: 32 },
  { id: 'tr_2', name: 'N. Sorensen', role: 'CM', ovr: 84, feeMillions: 24 },
  { id: 'tr_3', name: 'K. Mensah', role: 'LW', ovr: 85, feeMillions: 28 },
  { id: 'tr_4', name: 'M. Conti', role: 'CB', ovr: 84, feeMillions: 22 },
  { id: 'tr_5', name: 'R. Tanaka', role: 'RW', ovr: 82, feeMillions: 16 },
  { id: 'tr_6', name: 'A. Petrov', role: 'GK', ovr: 85, feeMillions: 20 },
];

export const ARCHETYPE_PRESETS: Record<PlayerArchetype, { label: string; desc: string; role: PlayerRole; stats: [number, number, number, number, number, number] }> = {
  finisher: { label: 'Clinical Finisher', desc: 'Lethal shooting and sharp movement inside the box.', role: 'ST', stats: [78, 82, 68, 76, 44, 74] },
  playmaker: { label: 'Deep Playmaker', desc: 'Crisp passing vision and calm close control.', role: 'CM', stats: [74, 72, 83, 80, 62, 66] },
  winger: { label: 'Inverted Winger', desc: 'Explosive pace and agile 1v1 dribbling out wide.', role: 'LW', stats: [85, 74, 73, 82, 42, 62] },
  'box-to-box': { label: 'Box-to-Box Engine', desc: 'Balanced stamina, tackling, and late attacking runs.', role: 'CM', stats: [77, 72, 75, 75, 74, 80] },
  stopper: { label: 'Ball-Playing Stopper', desc: 'Commanding defending and clean distribution from the back.', role: 'CB', stats: [72, 50, 72, 64, 83, 82] },
};

export function createPlayerCareer(clubId: string, archetype: PlayerArchetype, playerName = 'A. Vance', number = 10): PlayerCareerSave {
  const preset = ARCHETYPE_PRESETS[archetype];
  const [pace, shooting, passing, dribbling, defending, physical] = preset.stats;
  return {
    playerName,
    number,
    role: preset.role,
    archetype,
    clubId,
    level: 1,
    xp: 0,
    ovr: 74,
    pace, shooting, passing, dribbling, defending, physical,
    matchesPlayed: 0,
    goals: 0,
    wins: 0,
    season: 1,
  };
}

export function buildCustomPlayerProfile(pc: PlayerCareerSave): PlayerProfile {
  return {
    id: 'player_career_pro',
    name: pc.playerName,
    number: pc.number,
    role: pc.role,
    ovr: pc.ovr,
    pace: pc.pace,
    shooting: pc.shooting,
    passing: pc.passing,
    dribbling: pc.dribbling,
    defending: pc.defending,
    physical: pc.physical,
    preferredFoot: 'right',
    height: pc.role === 'CB' ? 1.88 : 1.79,
    skinTone: '#d19a72',
    hairColor: '#181412',
    hairStyle: 2,
  };
}

export function applyPlayerCareerXP(pc: PlayerCareerSave, goalsScored: number, won: boolean, drew: boolean): { updated: PlayerCareerSave; xpEarned: number; leveledUp: boolean } {
  const copy = { ...pc };
  const xpEarned = 180 + (won ? 240 : drew ? 110 : 40) + goalsScored * 160;
  copy.xp += xpEarned;
  copy.matchesPlayed++;
  copy.goals += goalsScored;
  if (won) copy.wins++;

  let leveledUp = false;
  while (copy.xp >= copy.level * 400 && copy.level < 30) {
    copy.xp -= copy.level * 400;
    copy.level++;
    copy.ovr = Math.min(95, copy.ovr + 1);
    copy.pace = Math.min(96, copy.pace + 1);
    copy.shooting = Math.min(96, copy.shooting + (copy.archetype === 'finisher' ? 2 : 1));
    copy.passing = Math.min(96, copy.passing + (copy.archetype === 'playmaker' ? 2 : 1));
    copy.dribbling = Math.min(96, copy.dribbling + (copy.archetype === 'winger' ? 2 : 1));
    copy.defending = Math.min(96, copy.defending + (copy.archetype === 'stopper' ? 2 : 0));
    copy.physical = Math.min(96, copy.physical + 1);
    leveledUp = true;
  }
  return { updated: copy, xpEarned, leveledUp };
}
