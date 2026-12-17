import {
  BracketMatch,
  CareerFixture,
  LeagueRow,
  TournamentSave,
  WorldCupGroup,
} from '../storage/SaveSystem.ts';
import { CLUB_TEAMS, INTERNATIONAL_TEAMS, getTeamById } from '../teams.ts';

function shuffle<T>(arr: T[], seed: number): T[] {
  const out = arr.slice();
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function simulateQuickScore(homeId: string, awayId: string, allowDraw: boolean, seed = Date.now()): [number, number] {
  const h = getTeamById(homeId);
  const a = getTeamById(awayId);
  const diff = (h.rating - a.rating) / 14;
  const r1 = Math.abs(Math.sin(seed * 12.9898 + h.rating)) % 1;
  const r2 = Math.abs(Math.sin(seed * 78.233 + a.rating)) % 1;
  let hg = Math.max(0, Math.min(5, Math.floor((r1 * 2.9) + Math.max(0, diff))));
  let ag = Math.max(0, Math.min(5, Math.floor((r2 * 2.6) + Math.max(0, -diff))));
  if (!allowDraw && hg === ag) {
    if (h.rating + r1 * 8 >= a.rating + r2 * 8) hg++;
    else ag++;
  }
  return [hg, ag];
}

export function sortStandings(rows: LeagueRow[]): LeagueRow[] {
  return rows.slice().sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const gdDiff = (b.gf - b.ga) - (a.gf - a.ga);
    if (gdDiff !== 0) return gdDiff;
    return b.gf - a.gf;
  });
}

function makeRow(teamId: string): LeagueRow {
  return { teamId, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
}

export function applyFixtureResult(rows: LeagueRow[], fix: CareerFixture, hg: number, ag: number): void {
  fix.played = true;
  fix.homeGoals = hg;
  fix.awayGoals = ag;
  const hr = rows.find((r) => r.teamId === fix.homeId);
  const ar = rows.find((r) => r.teamId === fix.awayId);
  if (!hr || !ar) return;
  hr.played++; ar.played++;
  hr.gf += hg; hr.ga += ag;
  ar.gf += ag; ar.ga += hg;
  if (hg > ag) { hr.won++; hr.points += 3; ar.lost++; }
  else if (ag > hg) { ar.won++; ar.points += 3; hr.lost++; }
  else { hr.drawn++; ar.drawn++; hr.points++; ar.points++; }
}

export function createKnockoutTournament(userTeamId: string, size: 8 | 16 = 8): TournamentSave {
  const pool = CLUB_TEAMS.map((t) => t.id).filter((id) => id !== userTeamId);
  const picked = [userTeamId, ...shuffle(pool, 2026).slice(0, size - 1)];
  const seeded = shuffle(picked, 4099);

  const bracket: BracketMatch[] = [];
  const totalRounds = Math.log2(size);
  let count = size / 2;
  for (let r = 0; r < totalRounds; r++) {
    for (let i = 0; i < count; i++) {
      bracket.push({
        id: `ko_r${r}_m${i}`,
        round: r,
        homeId: r === 0 ? seeded[i * 2] : null,
        awayId: r === 0 ? seeded[i * 2 + 1] : null,
      });
    }
    count /= 2;
  }

  return {
    id: `ko_${Date.now()}`,
    kind: 'knockout',
    title: size === 16 ? 'Champions Knockout Cup (16)' : 'Continental Cup (8)',
    userTeamId,
    stage: 'knockout',
    groupMatchday: 0,
    groups: [],
    bracket,
  };
}

/**
 * Generates an official-format 48-team international tournament:
 * 12 groups of 4 -> Top 2 from each (24) + 8 best 3rd-place teams = 32-team knockout bracket!
 */
export function createWorldCup48(userTeamId: string): TournamentSave {
  const all = INTERNATIONAL_TEAMS.map((t) => t.id);
  const ordered = shuffle(all, 202606);
  const letters = 'ABCDEFGHIJKL';
  const groups: WorldCupGroup[] = [];

  for (let g = 0; g < 12; g++) {
    const four = ordered.slice(g * 4, g * 4 + 4);
    const fixtures: CareerFixture[] = [
      { round: 0, homeId: four[0], awayId: four[1], played: false },
      { round: 0, homeId: four[2], awayId: four[3], played: false },
      { round: 1, homeId: four[0], awayId: four[2], played: false },
      { round: 1, homeId: four[1], awayId: four[3], played: false },
      { round: 2, homeId: four[0], awayId: four[3], played: false },
      { round: 2, homeId: four[1], awayId: four[2], played: false },
    ];
    groups.push({
      name: letters[g],
      rows: four.map(makeRow),
      fixtures,
    });
  }

  return {
    id: `wc48_${Date.now()}`,
    kind: 'world_cup',
    title: 'World Championship 48',
    userTeamId,
    stage: 'group',
    groupMatchday: 0,
    groups,
    bracket: [],
  };
}

export function getNextUserTournamentMatch(t: TournamentSave): { homeId: string; awayId: string; label: string; isKnockout: boolean } | null {
  if (t.stage === 'finished') return null;
  if (t.stage === 'group') {
    for (const g of t.groups) {
      const fix = g.fixtures.find(
        (f) => f.round === t.groupMatchday && !f.played && (f.homeId === t.userTeamId || f.awayId === t.userTeamId),
      );
      if (fix) {
        return { homeId: fix.homeId, awayId: fix.awayId, label: `Group ${g.name} · Matchday ${t.groupMatchday + 1}`, isKnockout: false };
      }
    }
    return null;
  }
  const m = t.bracket.find((b) => !b.winnerId && b.homeId && b.awayId && (b.homeId === t.userTeamId || b.awayId === t.userTeamId));
  if (!m || !m.homeId || !m.awayId) return null;
  return { homeId: m.homeId, awayId: m.awayId, label: getRoundLabel(t, m.round), isKnockout: true };
}

export function getRoundLabel(t: TournamentSave, round: number): string {
  const maxRound = Math.max(...t.bracket.map((b) => b.round));
  const rem = maxRound - round;
  if (rem === 0) return 'Final';
  if (rem === 1) return 'Semi-Final';
  if (rem === 2) return 'Quarter-Final';
  if (rem === 3) return 'Round of 16';
  return 'Round of 32';
}

export function recordTournamentUserResult(t: TournamentSave, userHomeGoals: number, userAwayGoals: number): TournamentSave {
  const copy: TournamentSave = JSON.parse(JSON.stringify(t));
  let seed = 101;

  if (copy.stage === 'group') {
    const md = copy.groupMatchday;
    for (const g of copy.groups) {
      for (const f of g.fixtures) {
        if (f.round !== md || f.played) continue;
        if (f.homeId === copy.userTeamId || f.awayId === copy.userTeamId) {
          applyFixtureResult(g.rows, f, userHomeGoals, userAwayGoals);
        } else {
          const [hg, ag] = simulateQuickScore(f.homeId, f.awayId, true, seed++);
          applyFixtureResult(g.rows, f, hg, ag);
        }
      }
      g.rows = sortStandings(g.rows);
    }
    copy.groupMatchday++;
    if (copy.groupMatchday >= 3) {
      // Build 32-team knockout bracket
      const qualifiers: string[] = [];
      const thirds: LeagueRow[] = [];
      for (const g of copy.groups) {
        qualifiers.push(g.rows[0].teamId, g.rows[1].teamId);
        thirds.push(g.rows[2]);
      }
      const best8Thirds = sortStandings(thirds).slice(0, 8).map((r) => r.teamId);
      const r32 = shuffle([...qualifiers, ...best8Thirds], 7777);
      const bracket: BracketMatch[] = [];
      let count = 16;
      for (let r = 0; r < 5; r++) {
        for (let i = 0; i < count; i++) {
          bracket.push({
            id: `wc_r${r}_m${i}`,
            round: r,
            homeId: r === 0 ? r32[i * 2] : null,
            awayId: r === 0 ? r32[i * 2 + 1] : null,
          });
        }
        count /= 2;
      }
      copy.bracket = bracket;
      copy.stage = r32.includes(copy.userTeamId) ? 'knockout' : 'finished';
      if (copy.stage === 'finished') {
        finishRemainingBracket(copy);
      }
    }
    return copy;
  }

  if (copy.stage === 'knockout') {
    const userMatch = copy.bracket.find(
      (b) => !b.winnerId && b.homeId && b.awayId && (b.homeId === copy.userTeamId || b.awayId === copy.userTeamId),
    );
    if (userMatch && userMatch.homeId && userMatch.awayId) {
      let hg = userHomeGoals;
      let ag = userAwayGoals;
      if (hg === ag) hg++; // shootout tiebreaker fallback
      userMatch.homeGoals = hg;
      userMatch.awayGoals = ag;
      userMatch.winnerId = hg > ag ? userMatch.homeId : userMatch.awayId;

      // Simulate all other matches in the same round
      const sameRound = copy.bracket.filter((b) => b.round === userMatch.round && !b.winnerId && b.homeId && b.awayId);
      for (const m of sameRound) {
        const [sh, sa] = simulateQuickScore(m.homeId!, m.awayId!, false, seed++);
        m.homeGoals = sh;
        m.awayGoals = sa;
        m.winnerId = sh > sa ? m.homeId! : m.awayId!;
      }

      propagateBracket(copy);
      const maxRound = Math.max(...copy.bracket.map((b) => b.round));
      const finalMatch = copy.bracket.find((b) => b.round === maxRound);
      if (finalMatch?.winnerId) {
        copy.championId = finalMatch.winnerId;
        copy.stage = 'finished';
      } else if (userMatch.winnerId !== copy.userTeamId) {
        finishRemainingBracket(copy);
        copy.stage = 'finished';
      }
    }
  }
  return copy;
}

function propagateBracket(t: TournamentSave): void {
  const maxRound = Math.max(...t.bracket.map((b) => b.round));
  for (let r = 0; r < maxRound; r++) {
    const cur = t.bracket.filter((b) => b.round === r);
    const next = t.bracket.filter((b) => b.round === r + 1);
    for (let i = 0; i < next.length; i++) {
      next[i].homeId = cur[i * 2]?.winnerId ?? null;
      next[i].awayId = cur[i * 2 + 1]?.winnerId ?? null;
    }
  }
}

function finishRemainingBracket(t: TournamentSave): void {
  const maxRound = Math.max(...t.bracket.map((b) => b.round));
  let seed = 313;
  for (let r = 0; r <= maxRound; r++) {
    const matches = t.bracket.filter((b) => b.round === r);
    for (const m of matches) {
      if (!m.winnerId && m.homeId && m.awayId) {
        const [hg, ag] = simulateQuickScore(m.homeId, m.awayId, false, seed++);
        m.homeGoals = hg;
        m.awayGoals = ag;
        m.winnerId = hg > ag ? m.homeId : m.awayId;
      }
    }
    propagateBracket(t);
  }
  const fin = t.bracket.find((b) => b.round === maxRound);
  if (fin?.winnerId) t.championId = fin.winnerId;
}
