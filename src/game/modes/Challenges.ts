import { DifficultyLevel, MatchFormat, WeatherType } from '../types.ts';

export interface LiveChallenge {
  id: string;
  title: string;
  subtitle: string;
  objective: string;
  homeTeamId: string;
  awayTeamId: string;
  format: MatchFormat;
  weather: WeatherType;
  difficulty: DifficultyLevel;
  startMinute: number;
  initialHome: number;
  initialAway: number;
  halfLengthSeconds: number;
  checkCompleted: (homeGoals: number, awayGoals: number) => boolean;
}

export const LIVE_CHALLENGES: LiveChallenge[] = [
  {
    id: 'ch_derby_comeback',
    title: 'Late Derby Turnaround',
    subtitle: '70th minute · Down 0–1',
    objective: 'Score at least twice in the final 20 minutes to win the match.',
    homeTeamId: 'real_castilla',
    awayTeamId: 'catalunya_blau',
    format: '11v11',
    weather: 'night',
    difficulty: 'semi-pro',
    startMinute: 70,
    initialHome: 0,
    initialAway: 1,
    halfLengthSeconds: 180,
    checkCompleted: (h, a) => h > a,
  },
  {
    id: 'ch_rainy_fortress',
    title: 'Rainy Night Clean Sheet',
    subtitle: '65th minute · Protecting 1–0',
    objective: 'Hold onto your lead and concede zero goals in wet conditions.',
    homeTeamId: 'mersey_red',
    awayTeamId: 'manchester_sky',
    format: '11v11',
    weather: 'rainy',
    difficulty: 'professional',
    startMinute: 65,
    initialHome: 1,
    initialAway: 0,
    halfLengthSeconds: 180,
    checkCompleted: (h, a) => h > a && a === 0,
  },
  {
    id: 'ch_rush_blitz',
    title: '5v5 Rush Blitz',
    subtitle: 'Full Rush · 2-min halves',
    objective: 'Win the fast-paced 5v5 clash by a margin of 2 or more goals.',
    homeTeamId: 'seine_metro',
    awayTeamId: 'north_london',
    format: '5v5',
    weather: 'night',
    difficulty: 'semi-pro',
    startMinute: 0,
    initialHome: 0,
    initialAway: 0,
    halfLengthSeconds: 120,
    checkCompleted: (h, a) => h - a >= 2,
  },
  {
    id: 'ch_final_classic',
    title: 'World Final Showdown',
    subtitle: '75th minute · Tied 2–2',
    objective: 'Break the deadlock against world-class opposition before full-time.',
    homeTeamId: 'nat_arg',
    awayTeamId: 'nat_fra',
    format: '11v11',
    weather: 'sunny',
    difficulty: 'world-class',
    startMinute: 75,
    initialHome: 2,
    initialAway: 2,
    halfLengthSeconds: 200,
    checkCompleted: (h, a) => h > a,
  },
];
