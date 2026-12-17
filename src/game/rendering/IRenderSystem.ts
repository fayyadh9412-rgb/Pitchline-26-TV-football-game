import { MatchEngine } from '../core/MatchEngine.ts';
import { CameraMode, GraphicsPreset } from '../types.ts';
import { PerformanceManager } from './PerformanceManager.ts';

export interface IRenderSystem {
  readonly perf: PerformanceManager;
  readonly backendLabel: string;
  loadMatch(engine: MatchEngine): void;
  resize(): void;
  render(
    engine: MatchEngine,
    cameraMode: CameraMode,
    alpha: number,
    dt: number,
    nowMs: number,
    p1Power: number,
  ): void;
  applyGraphicsPreset(preset: GraphicsPreset): void;
  scheduleNextFrame(cb: () => void, storeId: (id: number) => void): void;
  dispose(): void;
}
