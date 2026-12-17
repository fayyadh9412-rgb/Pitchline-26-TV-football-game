import { PlayerInputCommand, createNeutralInput } from '../types.ts';

export type RemoteButton = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'CENTER' | 'BACK' | 'PLAY_PAUSE' | 'CAMERA';
export type InputContext = 'menu' | 'match';

export interface RemoteMenuCallbacks {
  onMenuNav?: (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => void;
  onMenuSelect?: () => void;
  onBack?: () => void;
  onPlayPause?: () => void;
  onCameraCycle?: () => void;
  onAnyRemoteActivity?: (button: RemoteButton, action: 'down' | 'up') => void;
}

declare global {
  interface Window {
    __onAndroidTvKey?: (key: string, action: 'down' | 'up', repeat?: boolean) => boolean;
  }
}

export const LONG_PRESS_THRESHOLD_MS = 220;
export const MAX_CHARGE_MS = 880;
export const BACK_DEBOUNCE_MS = 260;
export const CENTER_COOLDOWN_MS = 85;
export const MENU_REPEAT_DELAY_MS = 320;
export const MENU_REPEAT_INTERVAL_MS = 120;

export class RemoteInputManager {
  private context: InputContext = 'menu';
  private contextGuardUntil = 0;
  private readonly held = new Set<RemoteButton>();
  private readonly p2Held = new Set<string>();
  private readonly extraHeld = new Set<string>();

  private centerDownAt: number | null = null;
  private lastCenterReleaseAt = -1000;
  private lastBackAt = -1000;
  private lastPlayPauseAt = -1000;
  private lastNavAt = 0;

  // Buffered one-shot match triggers (consumed once by pollMatchInputs)
  private bufferedShortPress = false;
  private bufferedLongRelease = false;
  private bufferedLongPower = 0;
  private bufferedLoft = false;
  private bufferedThrough = false;
  private bufferedSlide = false;
  private bufferedShortExpiresAt = 0;

  // P2 simple keyboard/gamepad state
  private p2ActionDownAt: number | null = null;
  private p2Short = false;
  private p2Long = false;
  private p2LongPower = 0;

  // Previous gamepad button states for edge detection
  private prevPadButtons: boolean[][] = [[], []];

  private callbacks: RemoteMenuCallbacks = {};
  private attached = false;
  private readonly nowFn: () => number;
  public localTwoPlayer = false;
  public lastButtonLabel = 'Ready';
  public lastPressType: 'none' | 'short' | 'long' = 'none';

  constructor(nowFn: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    this.nowFn = nowFn;
  }

  public setCallbacks(cb: RemoteMenuCallbacks): void {
    this.callbacks = cb;
  }

  public getContext(): InputContext {
    return this.context;
  }

  public setContext(next: InputContext): void {
    if (this.context === next) return;
    this.context = next;
    // Prevent menu OK/BACK presses from leaking into match actions
    this.clearTransientState();
    this.contextGuardUntil = this.nowFn() + 180;
  }

  public clearAll(): void {
    this.held.clear();
    this.p2Held.clear();
    this.extraHeld.clear();
    this.clearTransientState();
  }

  private clearTransientState(): void {
    this.centerDownAt = null;
    this.bufferedShortPress = false;
    this.bufferedLongRelease = false;
    this.bufferedLongPower = 0;
    this.bufferedLoft = false;
    this.bufferedThrough = false;
    this.bufferedSlide = false;
    this.p2ActionDownAt = null;
    this.p2Short = false;
    this.p2Long = false;
    this.p2LongPower = 0;
  }

  public isHeld(btn: RemoteButton): boolean {
    return this.held.has(btn);
  }

  public attach(): void {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp, { passive: false });
    window.addEventListener('blur', this.onFocusLost);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    // Direct bridge for Android TV MainActivity.java dispatchKeyEvent
    window.__onAndroidTvKey = (key: string, action: 'down' | 'up', repeat = false) => {
      const btn = this.mapAndroidKeyName(key);
      if (!btn) return false;
      if (action === 'down') this.handleButtonDown(btn, repeat);
      else this.handleButtonUp(btn);
      return true;
    };
  }

  public detach(): void {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onFocusLost);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    delete window.__onAndroidTvKey;
    this.clearAll();
  }

  private onFocusLost = () => {
    this.clearAll();
  };

  private onVisibilityChange = () => {
    if (document.hidden) this.clearAll();
  };

  private mapAndroidKeyName(name: string): RemoteButton | null {
    switch (name) {
      case 'DPAD_UP': return 'UP';
      case 'DPAD_DOWN': return 'DOWN';
      case 'DPAD_LEFT': return 'LEFT';
      case 'DPAD_RIGHT': return 'RIGHT';
      case 'DPAD_CENTER':
      case 'ENTER':
      case 'NUMPAD_ENTER': return 'CENTER';
      case 'BACK':
      case 'ESCAPE': return 'BACK';
      case 'MEDIA_PLAY_PAUSE':
      case 'MEDIA_PLAY':
      case 'MEDIA_PAUSE': return 'PLAY_PAUSE';
      default: return null;
    }
  }

  private mapKeyboardEvent(e: KeyboardEvent): RemoteButton | null {
    const code = e.code;
    const key = e.key;
    const kc = e.keyCode;
    if (code === 'ArrowUp' || key === 'ArrowUp' || kc === 19 || kc === 38) return 'UP';
    if (code === 'ArrowDown' || key === 'ArrowDown' || kc === 20 || kc === 40) return 'DOWN';
    if (code === 'ArrowLeft' || key === 'ArrowLeft' || kc === 21 || kc === 37) return 'LEFT';
    if (code === 'ArrowRight' || key === 'ArrowRight' || kc === 22 || kc === 39) return 'RIGHT';
    if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space' || key === 'Select' || key === 'OK' || kc === 23 || kc === 66 || kc === 13 || kc === 32) {
      return 'CENTER';
    }
    if (code === 'Escape' || code === 'Backspace' || key === 'GoBack' || key === 'BrowserBack' || key === 'Back' || kc === 4 || kc === 27 || kc === 10009) {
      return 'BACK';
    }
    if (code === 'MediaPlayPause' || key === 'MediaPlayPause' || kc === 85 || kc === 179 || code === 'KeyP') {
      return 'PLAY_PAUSE';
    }
    if (code === 'KeyC') return 'CAMERA';
    // Also map WASD to P1 in single-player match/menu for effortless desktop play
    if (!this.localTwoPlayer) {
      if (code === 'KeyW') return 'UP';
      if (code === 'KeyS') return 'DOWN';
      if (code === 'KeyA') return 'LEFT';
      if (code === 'KeyD') return 'RIGHT';
    }
    return null;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // Do not hijack typing inside an active text input
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.code === 'Escape') {
        e.preventDefault();
        this.handleButtonDown('BACK', e.repeat);
      }
      return;
    }

    // Optional desktop P2 keys (WASD + F/G) when Local 2P is active
    if (this.localTwoPlayer && this.context === 'match') {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        e.preventDefault();
        this.p2Held.add(e.code);
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) {
        e.preventDefault();
        if (this.p2ActionDownAt === null) this.p2ActionDownAt = this.nowFn();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        e.preventDefault();
        this.p2Held.add('SPRINT');
        return;
      }
    }

    // Optional extra match keyboard shortcuts (not required on Mi TV Stick remote!)
    if (this.context === 'match') {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.extraHeld.add('SPRINT');
        return;
      }
      if (e.code === 'KeyQ' && !e.repeat) { this.bufferedThrough = true; return; }
      if (e.code === 'KeyE' && !e.repeat) { this.bufferedLoft = true; return; }
      if (e.code === 'KeyX' && !e.repeat) { this.bufferedSlide = true; return; }
    }

    const btn = this.mapKeyboardEvent(e);
    if (!btn) return;
    e.preventDefault();
    this.handleButtonDown(btn, e.repeat);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.localTwoPlayer) {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        this.p2Held.delete(e.code);
        return;
      }
      if (e.code === 'KeyF' && this.p2ActionDownAt !== null) {
        const heldMs = this.nowFn() - this.p2ActionDownAt;
        this.p2ActionDownAt = null;
        if (heldMs < LONG_PRESS_THRESHOLD_MS) this.p2Short = true;
        else {
          this.p2Long = true;
          this.p2LongPower = Math.min(1, Math.max(0.25, (heldMs - LONG_PRESS_THRESHOLD_MS) / (MAX_CHARGE_MS - LONG_PRESS_THRESHOLD_MS)));
        }
        return;
      }
      if (e.code === 'KeyG') {
        this.p2Held.delete('SPRINT');
        return;
      }
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.extraHeld.delete('SPRINT');
      return;
    }

    const btn = this.mapKeyboardEvent(e);
    if (!btn) return;
    e.preventDefault();
    this.handleButtonUp(btn);
  };

  public handleButtonDown(btn: RemoteButton, isRepeat = false): void {
    const now = this.nowFn();
    const alreadyHeld = this.held.has(btn);

    if (!isRepeat && !alreadyHeld) {
      this.lastButtonLabel = btn;
      this.callbacks.onAnyRemoteActivity?.(btn, 'down');
    }

    if (btn === 'BACK') {
      if (isRepeat || alreadyHeld) return; // Suppress Android key-repeat on BACK
      if (now - this.lastBackAt < BACK_DEBOUNCE_MS) return;
      this.lastBackAt = now;
      this.held.add(btn);
      this.callbacks.onBack?.();
      return;
    }

    if (btn === 'PLAY_PAUSE') {
      if (isRepeat || alreadyHeld) return;
      if (now - this.lastPlayPauseAt < BACK_DEBOUNCE_MS) return;
      this.lastPlayPauseAt = now;
      this.held.add(btn);
      this.callbacks.onPlayPause?.();
      return;
    }

    if (btn === 'CAMERA') {
      if (isRepeat || alreadyHeld) return;
      this.held.add(btn);
      this.callbacks.onCameraCycle?.();
      return;
    }

    if (btn === 'CENTER') {
      if (isRepeat || alreadyHeld) return; // Critical: ignore Android long-press repeat stream
      if (now < this.contextGuardUntil) return;
      if (now - this.lastCenterReleaseAt < CENTER_COOLDOWN_MS) return;
      this.held.add(btn);
      if (this.context === 'menu') {
        this.lastPressType = 'short';
        this.callbacks.onMenuSelect?.();
      } else {
        this.centerDownAt = now;
      }
      return;
    }

    // Directional D-pad
    this.held.add(btn);
    if (this.context === 'menu') {
      if (!isRepeat) {
        this.lastNavAt = now;
        this.callbacks.onMenuNav?.(btn);
      } else if (now - this.lastNavAt >= MENU_REPEAT_INTERVAL_MS) {
        this.lastNavAt = now;
        this.callbacks.onMenuNav?.(btn);
      }
    }
  }

  public handleButtonUp(btn: RemoteButton): void {
    const now = this.nowFn();
    const wasHeld = this.held.delete(btn);
    if (wasHeld) {
      this.callbacks.onAnyRemoteActivity?.(btn, 'up');
    }

    if (btn === 'CENTER' && this.centerDownAt !== null) {
      const heldMs = Math.max(0, now - this.centerDownAt);
      this.centerDownAt = null;
      this.lastCenterReleaseAt = now;

      if (this.context !== 'match' || now < this.contextGuardUntil) return;

      if (heldMs < LONG_PRESS_THRESHOLD_MS) {
        this.bufferedShortPress = true;
        this.bufferedShortExpiresAt = now + 180; // input buffer window
        this.lastPressType = 'short';
      } else {
        const power = Math.min(1, Math.max(0.25, (heldMs - 140) / (MAX_CHARGE_MS - 140)));
        this.bufferedLongRelease = true;
        this.bufferedLongPower = power;
        this.lastPressType = 'long';
      }
    }
  }

  /**
   * Reads continuous + buffered discrete match inputs for P1 and P2.
   */
  public pollMatchInputs(): { p1: PlayerInputCommand; p2: PlayerInputCommand } {
    const p1 = createNeutralInput();
    const p2 = createNeutralInput();
    if (this.context !== 'match') return { p1, p2 };

    const now = this.nowFn();

    // P1 D-Pad directional input
    let mx = 0;
    let mz = 0;
    if (this.held.has('RIGHT')) mx += 1;
    if (this.held.has('LEFT')) mx -= 1;
    if (this.held.has('DOWN')) mz += 1;
    if (this.held.has('UP')) mz -= 1;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    p1.moveX = mx;
    p1.moveZ = mz;
    p1.sprint = this.extraHeld.has('SPRINT');

    if (this.centerDownAt !== null) {
      p1.actionDown = true;
      p1.actionHoldTime = Math.max(0, (now - this.centerDownAt) / 1000);
    }

    if (this.bufferedShortPress && now <= this.bufferedShortExpiresAt) {
      p1.shortPressTriggered = true;
    }
    this.bufferedShortPress = false;

    if (this.bufferedLongRelease) {
      p1.longPressReleased = true;
      p1.longPressPower = this.bufferedLongPower;
      this.bufferedLongRelease = false;
      this.bufferedLongPower = 0;
    }

    p1.loftPassTriggered = this.bufferedLoft;
    p1.throughBallTriggered = this.bufferedThrough;
    p1.slideTackleTriggered = this.bufferedSlide;
    this.bufferedLoft = false;
    this.bufferedThrough = false;
    this.bufferedSlide = false;

    // P2 keyboard input (if local 2P)
    if (this.localTwoPlayer) {
      let x2 = 0; let z2 = 0;
      if (this.p2Held.has('KeyD')) x2 += 1;
      if (this.p2Held.has('KeyA')) x2 -= 1;
      if (this.p2Held.has('KeyS')) z2 += 1;
      if (this.p2Held.has('KeyW')) z2 -= 1;
      const l2 = Math.hypot(x2, z2);
      if (l2 > 1) { x2 /= l2; z2 /= l2; }
      p2.moveX = x2;
      p2.moveZ = z2;
      p2.sprint = this.p2Held.has('SPRINT');
      if (this.p2ActionDownAt !== null) {
        p2.actionDown = true;
        p2.actionHoldTime = (now - this.p2ActionDownAt) / 1000;
      }
      if (this.p2Short) { p2.shortPressTriggered = true; this.p2Short = false; }
      if (this.p2Long) { p2.longPressReleased = true; p2.longPressPower = this.p2LongPower; this.p2Long = false; }
    }

    // Optional Bluetooth Gamepad API support (pad 0 -> P1, pad 1 -> P2)
    this.pollGamepads(p1, p2);

    return { p1, p2 };
  }

  private pollGamepads(p1: PlayerInputCommand, p2: PlayerInputCommand): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    const pads = navigator.getGamepads();
    for (let idx = 0; idx < 2; idx++) {
      const pad = pads?.[idx];
      if (!pad || !pad.connected) continue;
      if (idx === 1 && !this.localTwoPlayer) continue;
      const target = idx === 0 ? p1 : p2;

      const ax = Math.abs(pad.axes[0] ?? 0) > 0.18 ? pad.axes[0] : 0;
      const az = Math.abs(pad.axes[1] ?? 0) > 0.18 ? pad.axes[1] : 0;
      if (Math.hypot(ax, az) > Math.hypot(target.moveX, target.moveZ)) {
        target.moveX = ax;
        target.moveZ = az;
      }
      // D-pad buttons 12..15
      if (pad.buttons[12]?.pressed) target.moveZ = -1;
      if (pad.buttons[13]?.pressed) target.moveZ = 1;
      if (pad.buttons[14]?.pressed) target.moveX = -1;
      if (pad.buttons[15]?.pressed) target.moveX = 1;

      const prev = this.prevPadButtons[idx];
      const pressedNow = (b: number) => Boolean(pad.buttons[b]?.pressed);
      const justPressed = (b: number) => pressedNow(b) && !prev[b];

      if (pressedNow(7) || pressedNow(5)) target.sprint = true; // RT / RB sprint
      if (justPressed(0)) target.shortPressTriggered = true; // A / Cross: Pass / Switch
      if (justPressed(1)) { target.longPressReleased = true; target.longPressPower = 0.72; } // B / Circle: Shoot
      if (justPressed(2)) target.loftPassTriggered = true; // X / Square: Loft / Cross
      if (justPressed(3)) target.throughBallTriggered = true; // Y / Triangle: Through ball
      if (justPressed(9) && idx === 0) this.callbacks.onBack?.(); // Start -> Pause

      for (let b = 0; b < 16; b++) prev[b] = pressedNow(b);
    }
  }
}
