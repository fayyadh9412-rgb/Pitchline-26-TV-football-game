import { FormationId, KitColors, PlayerProfile, PlayerRole, TeamData } from './types.ts';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const FIRST_NAMES = [
  'Lucas', 'Mateo', 'Julian', 'Noah', 'Leo', 'Gabriel', 'Marcus', 'Ethan',
  'Hugo', 'Enzo', 'Rafael', 'Kieran', 'Sander', 'Tomas', 'Diego', 'Kai',
  'Samir', 'Tariq', 'Kenji', 'Ren', 'Min-Jun', 'Daniel', 'Marco', 'Lorenzo',
  'Victor', 'Jonas', 'David', 'Oskar', 'Felix', 'Ibrahim', 'Moussa', 'Yusuf',
  'Andres', 'Bruno', 'Tiago', 'Emil', 'Nikola', 'Luka', 'Stefan', 'Adrian',
  'Liam', 'Caleb', 'Owen', 'Haruto', 'Farid', 'Hadi', 'Nolan', 'Arthur',
];

const LAST_NAMES = [
  'Vega', 'Navarro', 'Moreau', 'Bauer', 'Costa', 'Sterling', 'Alvarez', 'Silva',
  'Kowalski', 'Lindqvist', 'Conti', 'Romano', 'Ferreira', 'Bennett', 'Keller', 'Vargas',
  'Haddad', 'Diallo', 'Mensah', 'Tanaka', 'Sato', 'Park', 'Kim', 'Novak',
  'Petrov', 'Modric-V', 'Duarte', 'Ortega', 'Richter', 'Berger', 'Halvorsen', 'Bakker',
  'Jansen', 'De Vries', 'Okafor', 'Traore', 'Benali', 'Mansour', 'Reyes', 'Herrera',
  'Gomez', 'Mendes', 'Carvalho', 'Reid', 'Walker-K', 'Sorensen', 'Kralj', 'Molina',
].map((n) => n.replace(/-.+$/, ''));

const SKIN_TONES = ['#f3cfb3', '#e5b893', '#d19a72', '#b67850', '#8d5534', '#633922'];
const HAIR_COLORS = ['#181412', '#2f2118', '#4e3622', '#7a5832', '#b9924c', '#101014'];

const ROLES_16: PlayerRole[] = [
  'GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW',
  'GK', 'CB', 'CM', 'LW', 'ST',
];

const NUMBERS_16 = [1, 3, 4, 5, 2, 6, 8, 10, 11, 9, 7, 13, 15, 16, 17, 19];

function clampStat(v: number): number {
  return Math.max(42, Math.min(96, Math.round(v)));
}

function buildRoster(teamId: string, baseRating: number, seed: number): PlayerProfile[] {
  const rand = seededRand(seed);
  const usedNames = new Set<string>();
  return ROLES_16.map((role, idx) => {
    let name = '';
    for (let attempt = 0; attempt < 20; attempt++) {
      const fn = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
      const ln = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)];
      const candidate = `${fn[0]}. ${ln}`;
      if (!usedNames.has(candidate)) {
        usedNames.add(candidate);
        name = candidate;
        break;
      }
    }
    const isSub = idx >= 11;
    const ovr = clampStat(baseRating + (isSub ? -5 : 1) + (rand() - 0.5) * 8 + (idx === 7 || idx === 9 ? 3 : 0));
    const isGK = role === 'GK';
    const isDef = role === 'CB' || role === 'LB' || role === 'RB' || role === 'CDM';
    const isWing = role === 'LW' || role === 'RW' || role === 'LB' || role === 'RB';
    const isFwd = role === 'ST' || role === 'LW' || role === 'RW';
    const isMid = role === 'CM' || role === 'CAM' || role === 'CDM';

    return {
      id: `${teamId}_p${idx + 1}`,
      name,
      number: NUMBERS_16[idx],
      role,
      ovr,
      pace: clampStat(ovr + (isGK ? -24 : isWing ? 7 : isFwd ? 4 : -2) + (rand() - 0.5) * 10),
      shooting: clampStat(ovr + (isGK ? -28 : isFwd ? 8 : isMid ? 0 : -14) + (rand() - 0.5) * 10),
      passing: clampStat(ovr + (isGK ? -8 : isMid ? 7 : isWing ? 2 : -4) + (rand() - 0.5) * 8),
      dribbling: clampStat(ovr + (isGK ? -20 : isWing || isFwd ? 6 : isMid ? 4 : -9) + (rand() - 0.5) * 9),
      defending: clampStat(ovr + (isGK ? 6 : isDef ? 9 : isMid ? -2 : -24) + (rand() - 0.5) * 8),
      physical: clampStat(ovr + (isGK ? 3 : role === 'CB' || role === 'ST' ? 6 : -3) + (rand() - 0.5) * 10),
      preferredFoot: rand() < 0.24 ? 'left' : 'right',
      height: isGK ? 1.88 + rand() * 0.11 : role === 'CB' ? 1.84 + rand() * 0.1 : 1.72 + rand() * 0.16,
      skinTone: SKIN_TONES[Math.floor(rand() * SKIN_TONES.length)],
      hairColor: HAIR_COLORS[Math.floor(rand() * HAIR_COLORS.length)],
      hairStyle: Math.floor(rand() * 5) as 0 | 1 | 2 | 3 | 4,
    };
  });
}

function makeKit(
  primary: string,
  secondary: string,
  shorts: string,
  socks: string,
  accent: string,
  pattern: KitColors['pattern'],
  gkPrimary = '#d9f99d',
  gkSecondary = '#1e293b',
): KitColors {
  return { primary, secondary, shorts, socks, accent, pattern, gkPrimary, gkSecondary };
}

interface RawTeamSpec {
  id: string;
  name: string;
  shortName: string;
  category: 'club' | 'international';
  conf: string;
  stadium: string;
  rating: number;
  formation: FormationId;
  home: KitColors;
  away: KitColors;
}

const CLUB_SPECS: RawTeamSpec[] = [
  {
    id: 'real_castilla', name: 'Real Castilla', shortName: 'CAS', category: 'club', conf: 'Europe',
    stadium: 'Estadio Sol', rating: 86, formation: '4-3-3',
    home: makeKit('#f5f7fa', '#d4af37', '#f5f7fa', '#f5f7fa', '#1d4ed8', 'solid', '#f97316', '#1e293b'),
    away: makeKit('#18243a', '#f59e0b', '#18243a', '#18243a', '#f8fafc', 'sash', '#22c55e', '#0f172a'),
  },
  {
    id: 'manchester_sky', name: 'Albion City', shortName: 'ALB', category: 'club', conf: 'Europe',
    stadium: 'Northern Arena', rating: 86, formation: '4-2-3-1',
    home: makeKit('#6ec1e4', '#ffffff', '#ffffff', '#6ec1e4', '#0f2942', 'solid', '#facc15', '#111827'),
    away: makeKit('#2c1020', '#eab308', '#2c1020', '#2c1020', '#f8fafc', 'hoops', '#38bdf8', '#0f172a'),
  },
  {
    id: 'north_london', name: 'Northbridge FC', shortName: 'NBR', category: 'club', conf: 'Europe',
    stadium: 'Highgate Park', rating: 85, formation: '4-3-3',
    home: makeKit('#d62828', '#ffffff', '#ffffff', '#d62828', '#0f172a', 'half', '#10b981', '#0f172a'),
    away: makeKit('#111827', '#84cc16', '#111827', '#111827', '#f8fafc', 'solid', '#a855f7', '#0f172a'),
  },
  {
    id: 'catalunya_blau', name: 'Costa Blaugrana', shortName: 'CBG', category: 'club', conf: 'Europe',
    stadium: 'Camp Marina', rating: 85, formation: '4-3-3',
    home: makeKit('#1d3575', '#a61c3c', '#1d3575', '#1d3575', '#facc15', 'stripes', '#a3e635', '#0f172a'),
    away: makeKit('#f3e8c8', '#1d3575', '#111827', '#f3e8c8', '#a61c3c', 'solid', '#fb923c', '#0f172a'),
  },
  {
    id: 'bavaria_rot', name: 'FC Bavaria', shortName: 'BAV', category: 'club', conf: 'Europe',
    stadium: 'Isar Stadium', rating: 85, formation: '4-2-3-1',
    home: makeKit('#c8102e', '#f8fafc', '#c8102e', '#c8102e', '#1e3a8a', 'solid', '#38bdf8', '#0f172a'),
    away: makeKit('#f8fafc', '#0f172a', '#0f172a', '#f8fafc', '#c8102e', 'sash', '#facc15', '#0f172a'),
  },
  {
    id: 'mersey_red', name: 'Harbour Red', shortName: 'HBR', category: 'club', conf: 'Europe',
    stadium: 'Dockside Ground', rating: 85, formation: '4-3-3',
    home: makeKit('#b91c1c', '#f59e0b', '#b91c1c', '#b91c1c', '#ffffff', 'solid', '#2dd4bf', '#0f172a'),
    away: makeKit('#1f2937', '#2dd4bf', '#1f2937', '#1f2937', '#f8fafc', 'solid', '#fbbf24', '#0f172a'),
  },
  {
    id: 'seine_metro', name: 'Paris Metropole', shortName: 'PRM', category: 'club', conf: 'Europe',
    stadium: 'Parc Lumiere', rating: 84, formation: '4-3-3',
    home: makeKit('#102347', '#dc2626', '#102347', '#102347', '#ffffff', 'sash', '#a3e635', '#0f172a'),
    away: makeKit('#f8fafc', '#102347', '#f8fafc', '#f8fafc', '#dc2626', 'solid', '#f97316', '#0f172a'),
  },
  {
    id: 'lombardia_nero', name: 'Inter Lombardia', shortName: 'LOM', category: 'club', conf: 'Europe',
    stadium: 'Stadio Nuovo', rating: 84, formation: '3-5-2',
    home: makeKit('#1547a6', '#111827', '#111827', '#111827', '#facc15', 'stripes', '#f97316', '#0f172a'),
    away: makeKit('#f8fafc', '#1547a6', '#1547a6', '#f8fafc', '#111827', 'solid', '#22c55e', '#0f172a'),
  },
  {
    id: 'milano_rosso', name: 'AC Visconti', shortName: 'VIS', category: 'club', conf: 'Europe',
    stadium: 'Stadio Nuovo', rating: 82, formation: '4-2-3-1',
    home: makeKit('#b91c1c', '#111827', '#ffffff', '#111827', '#f8fafc', 'stripes', '#facc15', '#0f172a'),
    away: makeKit('#f8fafc', '#b91c1c', '#f8fafc', '#f8fafc', '#111827', 'hoops', '#38bdf8', '#0f172a'),
  },
  {
    id: 'atletico_centro', name: 'Atletico Centro', shortName: 'ATC', category: 'club', conf: 'Europe',
    stadium: 'Coliseo Este', rating: 83, formation: '5-3-2',
    home: makeKit('#dc2626', '#ffffff', '#1e3a8a', '#dc2626', '#1e3a8a', 'stripes', '#a3e635', '#0f172a'),
    away: makeKit('#1e293b', '#38bdf8', '#1e293b', '#1e293b', '#f8fafc', 'solid', '#fb923c', '#0f172a'),
  },
  {
    id: 'westfalen_gelb', name: 'BV Westfalen', shortName: 'BVW', category: 'club', conf: 'Europe',
    stadium: 'Ruhr Arena', rating: 82, formation: '4-4-2',
    home: makeKit('#facc15', '#111827', '#111827', '#facc15', '#111827', 'solid', '#38bdf8', '#0f172a'),
    away: makeKit('#111827', '#facc15', '#111827', '#111827', '#f8fafc', 'stripes', '#f97316', '#0f172a'),
  },
  {
    id: 'rhine_werk', name: 'Rheinland 04', shortName: 'RHE', category: 'club', conf: 'Europe',
    stadium: 'Rhein Park', rating: 83, formation: '3-5-2',
    home: makeKit('#111827', '#dc2626', '#111827', '#111827', '#f8fafc', 'sash', '#a3e635', '#0f172a'),
    away: makeKit('#f8fafc', '#dc2626', '#dc2626', '#f8fafc', '#111827', 'solid', '#facc15', '#0f172a'),
  },
  {
    id: 'thames_blue', name: 'Thames Royal', shortName: 'THM', category: 'club', conf: 'Europe',
    stadium: 'Bridge Oval', rating: 81, formation: '4-2-3-1',
    home: makeKit('#1d4ed8', '#ffffff', '#1d4ed8', '#ffffff', '#facc15', 'solid', '#f97316', '#0f172a'),
    away: makeKit('#e2e8f0', '#0f172a', '#0f172a', '#e2e8f0', '#1d4ed8', 'solid', '#22c55e', '#0f172a'),
  },
  {
    id: 'lisboa_verde', name: 'Sporting Tejo', shortName: 'TEJ', category: 'club', conf: 'Europe',
    stadium: 'Arena Alvalade', rating: 81, formation: '3-5-2',
    home: makeKit('#15803d', '#ffffff', '#111827', '#15803d', '#facc15', 'hoops', '#fbbf24', '#0f172a'),
    away: makeKit('#111827', '#84cc16', '#111827', '#111827', '#ffffff', 'solid', '#38bdf8', '#0f172a'),
  },
  {
    id: 'palmeira_sul', name: 'Verde Paulista', shortName: 'VPA', category: 'club', conf: 'South America',
    stadium: 'Parque Verde', rating: 79, formation: '4-4-2',
    home: makeKit('#047857', '#ffffff', '#ffffff', '#047857', '#facc15', 'solid', '#f97316', '#0f172a'),
    away: makeKit('#f8fafc', '#047857', '#047857', '#f8fafc', '#facc15', 'sash', '#38bdf8', '#0f172a'),
  },
  {
    id: 'tokyo_harbor', name: 'Tokyo Bay FC', shortName: 'TKB', category: 'club', conf: 'Asia',
    stadium: 'Odaiba Dome', rating: 77, formation: '4-3-3',
    home: makeKit('#1e40af', '#ef4444', '#1e40af', '#1e40af', '#ffffff', 'stripes', '#a3e635', '#0f172a'),
    away: makeKit('#f8fafc', '#1e40af', '#1e293b', '#f8fafc', '#ef4444', 'solid', '#facc15', '#0f172a'),
  },
];

// 48 international nations for the 48-team World Cup (12 groups of 4)
const INTL_DATA: Array<[string, string, string, string, number, string, string, string, KitColors['pattern'], FormationId]> = [
  ['arg', 'Argentina', 'ARG', 'CONMEBOL', 86, '#74b9ff', '#ffffff', '#111827', 'stripes', '4-3-3'],
  ['fra', 'France', 'FRA', 'UEFA', 86, '#1e3a8a', '#ffffff', '#ffffff', 'solid', '4-2-3-1'],
  ['esp', 'Spain', 'ESP', 'UEFA', 86, '#c8102e', '#facc15', '#1d3575', 'solid', '4-3-3'],
  ['eng', 'England', 'ENG', 'UEFA', 85, '#f8fafc', '#1e3a8a', '#1e3a8a', 'solid', '4-2-3-1'],
  ['bra', 'Brazil', 'BRA', 'CONMEBOL', 84, '#facc15', '#15803d', '#1d4ed8', 'solid', '4-3-3'],
  ['ger', 'Germany', 'GER', 'UEFA', 84, '#f8fafc', '#111827', '#111827', 'sash', '4-2-3-1'],
  ['por', 'Portugal', 'POR', 'UEFA', 84, '#991b1b', '#15803d', '#15803d', 'half', '4-3-3'],
  ['ned', 'Netherlands', 'NED', 'UEFA', 83, '#f97316', '#ffffff', '#f97316', 'solid', '4-3-3'],
  ['ita', 'Italy', 'ITA', 'UEFA', 82, '#1d4ed8', '#ffffff', '#ffffff', 'solid', '3-5-2'],
  ['bel', 'Belgium', 'BEL', 'UEFA', 81, '#b91c1c', '#111827', '#111827', 'solid', '4-2-3-1'],
  ['uru', 'Uruguay', 'URU', 'CONMEBOL', 82, '#60a5fa', '#111827', '#111827', 'solid', '4-3-3'],
  ['col', 'Colombia', 'COL', 'CONMEBOL', 81, '#facc15', '#1e3a8a', '#1e3a8a', 'solid', '4-4-2'],
  ['cro', 'Croatia', 'CRO', 'UEFA', 80, '#dc2626', '#ffffff', '#ffffff', 'half', '4-3-3'],
  ['mar', 'Morocco', 'MAR', 'CAF', 80, '#b91c1c', '#15803d', '#15803d', 'solid', '4-3-3'],
  ['jpn', 'Japan', 'JPN', 'AFC', 80, '#1e40af', '#f8fafc', '#1e40af', 'solid', '4-2-3-1'],
  ['usa', 'United States', 'USA', 'CONCACAF', 79, '#f8fafc', '#1e3a8a', '#1e3a8a', 'sash', '4-3-3'],
  ['mex', 'Mexico', 'MEX', 'CONCACAF', 78, '#15803d', '#dc2626', '#ffffff', 'solid', '4-3-3'],
  ['sui', 'Switzerland', 'SUI', 'UEFA', 79, '#dc2626', '#ffffff', '#ffffff', 'solid', '3-5-2'],
  ['den', 'Denmark', 'DEN', 'UEFA', 79, '#b91c1c', '#ffffff', '#ffffff', 'solid', '4-4-2'],
  ['sen', 'Senegal', 'SEN', 'CAF', 79, '#f8fafc', '#15803d', '#15803d', 'solid', '4-3-3'],
  ['kor', 'South Korea', 'KOR', 'AFC', 79, '#dc2626', '#111827', '#111827', 'solid', '4-2-3-1'],
  ['aut', 'Austria', 'AUT', 'UEFA', 79, '#dc2626', '#ffffff', '#dc2626', 'solid', '4-2-3-1'],
  ['ecu', 'Ecuador', 'ECU', 'CONMEBOL', 78, '#facc15', '#1e3a8a', '#1e3a8a', 'sash', '4-4-2'],
  ['nga', 'Nigeria', 'NGA', 'CAF', 78, '#15803d', '#ffffff', '#ffffff', 'stripes', '4-3-3'],
  ['irn', 'Iran', 'IRN', 'AFC', 77, '#f8fafc', '#dc2626', '#f8fafc', 'solid', '4-4-2'],
  ['aus', 'Australia', 'AUS', 'AFC', 77, '#facc15', '#15803d', '#15803d', 'solid', '4-4-2'],
  ['tur', 'Turkiye', 'TUR', 'UEFA', 78, '#dc2626', '#ffffff', '#dc2626', 'hoops', '4-2-3-1'],
  ['ukr', 'Ukraine', 'UKR', 'UEFA', 77, '#facc15', '#1d4ed8', '#1d4ed8', 'solid', '4-3-3'],
  ['pol', 'Poland', 'POL', 'UEFA', 77, '#f8fafc', '#dc2626', '#dc2626', 'solid', '3-5-2'],
  ['srb', 'Serbia', 'SRB', 'UEFA', 77, '#991b1b', '#facc15', '#991b1b', 'solid', '3-5-2'],
  ['egy', 'Egypt', 'EGY', 'CAF', 77, '#dc2626', '#ffffff', '#111827', 'solid', '4-3-3'],
  ['civ', 'Ivory Coast', 'CIV', 'CAF', 77, '#f97316', '#15803d', '#f97316', 'solid', '4-3-3'],
  ['can', 'Canada', 'CAN', 'CONCACAF', 77, '#dc2626', '#ffffff', '#dc2626', 'solid', '4-4-2'],
  ['sco', 'Scotland', 'SCO', 'UEFA', 76, '#172554', '#ffffff', '#172554', 'solid', '5-3-2'],
  ['nor', 'Norway', 'NOR', 'UEFA', 78, '#dc2626', '#1e3a8a', '#ffffff', 'solid', '4-4-2'],
  ['swe', 'Sweden', 'SWE', 'UEFA', 77, '#facc15', '#1d4ed8', '#1d4ed8', 'solid', '4-4-2'],
  ['chi', 'Chile', 'CHI', 'CONMEBOL', 76, '#dc2626', '#1d4ed8', '#1d4ed8', 'solid', '4-3-3'],
  ['par', 'Paraguay', 'PAR', 'CONMEBOL', 75, '#dc2626', '#ffffff', '#1d4ed8', 'stripes', '5-3-2'],
  ['alg', 'Algeria', 'ALG', 'CAF', 76, '#f8fafc', '#15803d', '#f8fafc', 'solid', '4-3-3'],
  ['cmr', 'Cameroon', 'CMR', 'CAF', 75, '#15803d', '#dc2626', '#dc2626', 'solid', '4-3-3'],
  ['tun', 'Tunisia', 'TUN', 'CAF', 74, '#dc2626', '#ffffff', '#dc2626', 'solid', '5-3-2'],
  ['gha', 'Ghana', 'GHA', 'CAF', 75, '#f8fafc', '#111827', '#f8fafc', 'solid', '4-2-3-1'],
  ['ksa', 'Saudi Arabia', 'KSA', 'AFC', 75, '#15803d', '#ffffff', '#15803d', 'solid', '4-3-3'],
  ['qat', 'Qatar', 'QAT', 'AFC', 74, '#7f1d1d', '#ffffff', '#7f1d1d', 'solid', '5-3-2'],
  ['uzb', 'Uzbekistan', 'UZB', 'AFC', 73, '#f8fafc', '#0284c7', '#f8fafc', 'solid', '4-4-2'],
  ['idn', 'Indonesia', 'IDN', 'AFC', 72, '#dc2626', '#ffffff', '#dc2626', 'solid', '5-3-2'],
  ['crc', 'Costa Rica', 'CRC', 'CONCACAF', 73, '#dc2626', '#1e3a8a', '#1e3a8a', 'solid', '5-3-2'],
  ['nzl', 'New Zealand', 'NZL', 'OFC', 72, '#f8fafc', '#111827', '#f8fafc', 'solid', '4-4-2'],
];

const INTL_SPECS: RawTeamSpec[] = INTL_DATA.map(([id, name, shortName, conf, rating, p, s, sh, pattern, formation]) => {
  const isLightHome = p === '#f8fafc' || p === '#facc15' || p === '#74b9ff';
  return {
    id: `nat_${id}`,
    name,
    shortName,
    category: 'international',
    conf,
    stadium: `${name} National Arena`,
    rating,
    formation,
    home: makeKit(p, s, sh, p, s, pattern, '#a3e635', '#0f172a'),
    away: isLightHome
      ? makeKit('#16213e', s === '#111827' ? '#f8fafc' : s, '#16213e', '#16213e', '#f8fafc', 'solid', '#fb923c', '#0f172a')
      : makeKit('#f1f5f9', p, p, '#f1f5f9', '#111827', 'solid', '#38bdf8', '#0f172a'),
  };
});

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hydrateTeam(spec: RawTeamSpec): TeamData {
  const roster = buildRoster(spec.id, spec.rating, hashString(spec.id));
  const avg = (roles: PlayerRole[]) => {
    const items = roster.slice(0, 11).filter((p) => roles.includes(p.role));
    return Math.round(items.reduce((acc, p) => acc + p.ovr, 0) / Math.max(1, items.length));
  };
  return {
    id: spec.id,
    name: spec.name,
    shortName: spec.shortName,
    category: spec.category,
    confederation: spec.conf,
    stadium: spec.stadium,
    rating: spec.rating,
    attack: avg(['ST', 'LW', 'RW']),
    midfield: avg(['CDM', 'CM', 'CAM']),
    defense: avg(['GK', 'CB', 'LB', 'RB']),
    formation: spec.formation,
    homeKit: spec.home,
    awayKit: spec.away,
    roster,
  };
}

export const CLUB_TEAMS: TeamData[] = CLUB_SPECS.map(hydrateTeam);
export const INTERNATIONAL_TEAMS: TeamData[] = INTL_SPECS.map(hydrateTeam);
export const ALL_TEAMS: TeamData[] = [...CLUB_TEAMS, ...INTERNATIONAL_TEAMS];

export function getTeamById(id: string): TeamData {
  return ALL_TEAMS.find((t) => t.id === id) ?? CLUB_TEAMS[0];
}

export function kitsClash(a: string, b: string): boolean {
  const hexToRgb = (hex: string) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const dist = Math.hypot(r1 - r2, g1 - g2, b1 - b2);
  return dist < 115;
}
