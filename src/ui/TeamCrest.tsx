import { TeamData } from '../game/types.ts';

interface TeamCrestProps {
  team: TeamData;
  size?: number;
}

export function TeamCrest({ team, size = 36 }: TeamCrestProps) {
  const { primary, secondary, accent, pattern } = team.homeKit;
  const clipId = `crest_${team.id}_${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 40 44" aria-hidden="true" className="shrink-0">
      <defs>
        <clipPath id={clipId}>
          <path d="M4 5 L20 2 L36 5 L36 22 C36 32 28 38.5 20 42 C12 38.5 4 32 4 22 Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="40" height="44" fill={primary} />
        {pattern === 'stripes' && (
          <>
            <rect x="8" y="0" width="6" height="44" fill={secondary} />
            <rect x="20" y="0" width="6" height="44" fill={secondary} />
            <rect x="32" y="0" width="6" height="44" fill={secondary} />
          </>
        )}
        {pattern === 'hoops' && (
          <>
            <rect x="0" y="10" width="40" height="6" fill={secondary} />
            <rect x="0" y="22" width="40" height="6" fill={secondary} />
            <rect x="0" y="34" width="40" height="6" fill={secondary} />
          </>
        )}
        {pattern === 'sash' && (
          <polygon points="0,34 32,0 40,0 40,8 8,44 0,44" fill={secondary} />
        )}
        {pattern === 'half' && <rect x="20" y="0" width="20" height="44" fill={secondary} />}
        <rect x="0" y="16" width="40" height="12" fill="rgba(11,15,22,0.72)" />
        <text
          x="20"
          y="25"
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="9.5"
          fontWeight="700"
          fontFamily="Barlow Condensed, Arial, sans-serif"
          letterSpacing="0.8"
        >
          {team.shortName}
        </text>
      </g>
      <path
        d="M4 5 L20 2 L36 5 L36 22 C36 32 28 38.5 20 42 C12 38.5 4 32 4 22 Z"
        fill="none"
        stroke={accent === primary ? '#f8fafc' : accent}
        strokeWidth="2.2"
      />
    </svg>
  );
}
