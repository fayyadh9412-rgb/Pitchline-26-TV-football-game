import { useState } from 'react';
import { MatchHistoryEntry } from '../game/storage/SaveSystem.ts';
import { CameraMode, DifficultyLevel, GameSettings, GameplayPreset, GraphicsPreset } from '../game/types.ts';
import { focusOnMouseEnter } from './UIManager.ts';

interface SettingsScreenProps {
  settings: GameSettings;
  history: MatchHistoryEntry[];
  lastRemoteEvent: string;
  gpuInfo: string;
  onUpdate: (patch: Partial<GameSettings>) => void;
  onResetSave: () => void;
  onBack: () => void;
}

const GRAPHICS: GraphicsPreset[] = ['auto', 'low', 'medium', 'high'];
const PRESETS: GameplayPreset[] = ['authentic', 'competitive'];
const DIFFICULTIES: DifficultyLevel[] = ['amateur', 'semi-pro', 'professional', 'world-class'];
const CAMERAS: Array<{ id: CameraMode; label: string }> = [
  { id: 'broadcast', label: 'TV Broadcast' },
  { id: 'dynamic', label: 'Dynamic Follow' },
  { id: 'tactical', label: 'Wide Tactical' },
  { id: 'player', label: 'Player Focus' },
  { id: 'replay', label: 'Low Angle' },
];
const VOLS = [0, 0.25, 0.5, 0.75, 1.0];

export function SettingsScreen({
  settings,
  history,
  lastRemoteEvent,
  gpuInfo,
  onUpdate,
  onResetSave,
  onBack,
}: SettingsScreenProps) {
  const [tab, setTab] = useState<'general' | 'remote' | 'android' | 'history'>('general');
  const [confirmReset, setConfirmReset] = useState(false);

  const cycleVol = (key: 'masterVolume' | 'sfxVolume' | 'crowdVolume') => {
    const cur = settings[key];
    const idx = VOLS.findIndex((v) => v >= cur - 0.02);
    const next = VOLS[(idx + 1) % VOLS.length];
    onUpdate({ [key]: next });
  };

  return (
    <div data-tv-scope="true" className="fixed inset-0 z-20 bg-[#0B0F16]/94 flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-6 px-10 py-5 border-b border-white/10">
        <h1 className="font-display text-3xl font-bold text-white whitespace-nowrap shrink-0">Settings & Android TV</h1>
        <div className="flex items-center gap-2 overflow-x-auto">
          {(
            [
              ['general', 'Gameplay & Video'],
              ['remote', 'Mi TV Remote'],
              ['android', 'APK Sideload Guide'],
              ['history', `Match History (${history.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-tv-item="true"
              onMouseEnter={focusOnMouseEnter}
              onClick={() => setTab(id)}
              className={`tv-focusable px-4 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${tab === id ? 'bg-[#B8F22D] text-[#0B0F16]' : 'bg-[#141B26] text-slate-300 border border-white/12'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={onBack} className="tv-focusable px-4 py-2 text-xs font-semibold bg-[#141B26] border border-white/15 rounded-md cursor-pointer">
          Back
        </button>
      </header>

      <div className="flex-1 overflow-y-auto tv-scroll max-w-5xl w-full mx-auto px-10 py-7">
        {tab === 'general' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <SettingRow
              isDefault
              label="Graphics Quality"
              hint={`Detected: ${gpuInfo}`}
              value={settings.graphics.toUpperCase()}
              onClick={() => onUpdate({ graphics: GRAPHICS[(GRAPHICS.indexOf(settings.graphics) + 1) % GRAPHICS.length] })}
            />
            <SettingRow
              label="Gameplay Preset"
              hint={settings.preset === 'authentic' ? 'Realistic ball weight, stamina & weather' : 'Faster pace, crisp passing & direct control'}
              value={settings.preset}
              onClick={() => onUpdate({ preset: PRESETS[(PRESETS.indexOf(settings.preset) + 1) % PRESETS.length] })}
            />
            <SettingRow
              label="Default Difficulty"
              hint="AI press speed and goalkeeper reactions"
              value={settings.difficulty}
              onClick={() => onUpdate({ difficulty: DIFFICULTIES[(DIFFICULTIES.indexOf(settings.difficulty) + 1) % DIFFICULTIES.length] })}
            />
            <SettingRow
              label="Broadcast Camera"
              hint="Press C or use Pause menu during a match"
              value={CAMERAS.find((c) => c.id === settings.camera)?.label ?? 'TV Broadcast'}
              onClick={() => {
                const i = CAMERAS.findIndex((c) => c.id === settings.camera);
                onUpdate({ camera: CAMERAS[(i + 1) % CAMERAS.length].id });
              }}
            />
            <SettingRow
              label="Smart Assist (Remote)"
              hint="Auto-sprint, auto-aim pass & receiver collect, auto-aim shot at goal"
              value={settings.smartAssist ? 'On' : 'Off'}
              onClick={() => onUpdate({ smartAssist: !settings.smartAssist })}
            />
            <SettingRow
              label="Tactical Mini-Radar"
              hint="Pitch overview pinned at bottom-center"
              value={settings.showRadar ? 'Visible' : 'Hidden'}
              onClick={() => onUpdate({ showRadar: !settings.showRadar })}
            />
            <SettingRow
              label="Controls Hint Bar"
              hint="Contextual Mi TV Stick action line during play"
              value={settings.showControlsHint ? 'Visible' : 'Hidden'}
              onClick={() => onUpdate({ showControlsHint: !settings.showControlsHint })}
            />
            <SettingRow
              label="Performance Counter"
              hint="Show live FPS, resolution scale, and tier"
              value={settings.showPerfOverlay ? 'Visible' : 'Hidden'}
              onClick={() => onUpdate({ showPerfOverlay: !settings.showPerfOverlay })}
            />
            <SettingRow
              label="Master Audio"
              hint="Toggle or step volume (0–100%)"
              value={settings.muted ? 'Muted' : `${Math.round(settings.masterVolume * 100)}%`}
              onClick={() => cycleVol('masterVolume')}
            />
            <SettingRow
              label="Mute All Audio"
              hint="Instant audio silence"
              value={settings.muted ? 'Yes' : 'No'}
              onClick={() => onUpdate({ muted: !settings.muted })}
            />
            <SettingRow
              label="Effects Volume"
              hint="Kicks, whistle, woodwork, and menu ticks"
              value={`${Math.round(settings.sfxVolume * 100)}%`}
              onClick={() => cycleVol('sfxVolume')}
            />
            <SettingRow
              label="Crowd Ambience"
              hint="Stadium murmur and goal cheers"
              value={`${Math.round(settings.crowdVolume * 100)}%`}
              onClick={() => cycleVol('crowdVolume')}
            />

            <div className="md:col-span-2 pt-3 border-t border-white/10 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-400">
                All careers, tournaments, challenges, and settings are saved locally on this device.
              </div>
              {confirmReset ? (
                <div className="flex items-center gap-2">
                  <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setConfirmReset(false)} className="tv-focusable px-4 py-2 text-xs bg-[#1B2433] border border-white/12 rounded-md cursor-pointer">
                    Cancel
                  </button>
                  <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => { onResetSave(); setConfirmReset(false); }} className="tv-focusable px-4 py-2 text-xs font-bold bg-red-600 text-white rounded-md cursor-pointer">
                    Confirm Erase
                  </button>
                </div>
              ) : (
                <button type="button" data-tv-item="true" onMouseEnter={focusOnMouseEnter} onClick={() => setConfirmReset(true)} className="tv-focusable px-4 py-2 text-xs text-red-300 bg-[#1B2433] border border-white/12 rounded-md cursor-pointer">
                  Reset Local Save
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'remote' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col gap-4">
              <h2 className="font-display text-2xl font-bold text-white">Xiaomi Mi TV Stick Remote Map</h2>
              <div className="flex flex-col gap-2.5 text-xs">
                {[
                  ['D-Pad (Up / Down / Left / Right)', 'Move player, aim passes & shots, aim set pieces, navigate menus'],
                  ['Center / OK — Short Press (Attack)', 'Auto-aimed pass to the best open teammate (who runs onto the ball automatically)'],
                  ['Center / OK — Long Press (Attack)', 'Auto-aimed shot at the open goal corner near goal, cross out wide, or lofted pass in own half'],
                  ['Center / OK — Short Press (Defense)', 'Switch to nearest goal-side defender (or call for pass in Player Career)'],
                  ['Center / OK — Hold (Defense)', 'Auto-chase the ball and take it from the opponent'],
                  ['Idle Auto-Play (3 seconds)', 'If no button is pressed for 3 seconds during play, AI takes over automatically until you press any button'],
                  ['Back Button', 'Pause match (never exits accidentally), open quick menu, or return to previous screen'],
                  ['Play / Pause Button', 'Toggle match pause immediately'],
                ].map(([btn, desc]) => (
                  <div key={btn} className="border-b border-white/8 pb-2">
                    <div className="font-semibold text-[#B8F22D]">{btn}</div>
                    <div className="text-slate-300 mt-0.5">{desc}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col gap-4">
              <h2 className="font-display text-2xl font-bold text-white">Live Input Diagnostics</h2>
              <p className="text-xs text-slate-400">
                Press any button on your remote, keyboard, or Bluetooth gamepad to verify live detection, repeat suppression, and short/long press handling.
              </p>
              <div className="bg-[#0B0F16] border border-white/12 rounded-md p-5 font-mono text-sm text-[#B8F22D]">
                Last Event: {lastRemoteEvent}
              </div>
              <div className="text-xs text-slate-300 flex flex-col gap-1.5 pt-2">
                <div className="font-semibold text-white">Desktop & Bluetooth Controller Extras</div>
                <div>· Keyboard P1: Arrow keys / WASD, Space or Enter (OK), Shift (Sprint), Q (Through), E (Loft), X (Slide), C (Camera), Esc (Back).</div>
                <div>· Local 2-Player: Connect a second Bluetooth gamepad, or play P1 on Arrows + Space and P2 on WASD + F (G sprint).</div>
                <div>· Long-press threshold: 220 ms. Android key-repeat events on OK and Back are filtered automatically.</div>
              </div>
            </div>
          </div>
        )}

        {tab === 'android' && (
          <div className="bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col gap-4 text-xs text-slate-300 leading-relaxed">
            <h2 className="font-display text-2xl font-bold text-white">Building & Sideloading on Xiaomi Mi TV Stick</h2>
            <p>
              This repository includes a complete Android TV Gradle wrapper under <code className="text-[#B8F22D]">android/</code> with Leanback launcher intent, optional touchscreen declaration, landscape lock, TV banner, hardware-accelerated WebViewAssetLoader, and direct native D-Pad key forwarding, plus an automated GitHub Actions build pipeline at <code className="text-[#B8F22D]">.github/workflows/build-apk.yml</code>.
            </p>
            <div className="bg-[#0B0F16] border border-white/10 rounded-md p-4 font-mono text-[11px] text-slate-200 overflow-x-auto whitespace-pre">
{`# 1. On your Xiaomi Mi TV Stick:
#    Settings -> Device Preferences -> About -> click Build 7 times
#    Settings -> Device Preferences -> Developer Options -> USB debugging (or Network debugging) ON
#    Find the Stick IP under Settings -> Network & Internet

# 2. Download the Debug or Release APK from GitHub Actions Artifacts (or Releases)

# 3. Connect and install via ADB from your computer:
adb connect <MI_TV_STICK_IP>:5555
adb install -r pitchline-fc-release.apk

# 4. Launch from the Android TV Apps row ("Pitchline FC") or via ADB:
adb shell monkey -p com.pitchlinefc.tv -c android.intent.category.LEANBACK_LAUNCHER 1`}
            </div>
            <p className="text-slate-400">
              Engine note: The real-time 3D engine runs on Three.js with automatic fallback from WebGL2 (PBR) to WebGL1 (Mali-450 compatible) and a lightweight 3D perspective Canvas renderer when an Android TV WebView disables WebGL. On Mi TV Stick hardware, leave Graphics Quality on Auto for adaptive resolution scaling and smooth frame pacing.
            </p>
          </div>
        )}

        {tab === 'history' && (
          <div className="bg-[#131A26] border border-white/12 rounded-lg p-6 flex flex-col gap-3">
            <h2 className="font-display text-2xl font-bold text-white">Recent Matches</h2>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400">No completed matches yet. Finish a Quick Match, Career, or Tournament fixture to record it here.</p>
            ) : (
              <div className="flex flex-col divide-y divide-white/8 text-xs">
                {history.map((h) => (
                  <div key={h.id} className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-slate-400 capitalize w-32">{h.mode.replace('_', ' ')}</span>
                    <span className="font-semibold text-white flex-1">
                      {h.homeName} <span className="font-mono text-[#B8F22D] mx-2 tabular-nums">{h.scoreHome} – {h.scoreAway}</span> {h.awayName}
                    </span>
                    <span className="font-mono text-slate-500">{new Date(h.dateIso).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SettingRow({
  label,
  hint,
  value,
  onClick,
  isDefault,
}: {
  label: string;
  hint: string;
  value: string;
  onClick: () => void;
  isDefault?: boolean;
}) {
  return (
    <button
      type="button"
      data-tv-item="true"
      data-tv-default={isDefault ? 'true' : undefined}
      onMouseEnter={focusOnMouseEnter}
      onClick={onClick}
      className="tv-focusable flex items-center justify-between gap-4 px-5 py-4 bg-[#131A26] border border-white/12 rounded-md text-left cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-sm font-bold text-white truncate">{label}</div>
        <div className="text-[11px] text-slate-400 truncate mt-0.5">{hint}</div>
      </div>
      <span className="font-mono text-xs font-semibold text-[#B8F22D] capitalize whitespace-nowrap shrink-0">
        {value}
      </span>
    </button>
  );
}
