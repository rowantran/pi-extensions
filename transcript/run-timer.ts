/**
 * Run timing shared by worked-for.ts, which measures each run, and grouped-activity.ts, which shows
 * the time at the bottom of the run's last work block.
 *
 * Pi loads each extension without a shared module cache, so the state lives on globalThis.
 */

/** Custom entry that worked-for.ts appends when a run settles. */
export const WORKED_FOR_ENTRY = "worked-for";

export interface WorkedForData {
	elapsedSeconds: number;
}

interface RunTimerState {
	/** `performance.now()` when the current run started, or undefined while no run is active. */
	startedAt?: number;
}

type RunTimerGlobal = typeof globalThis & {
	__piExtensionsRunTimer?: RunTimerState;
};

export function runTimerState(): RunTimerState {
	const sharedGlobal = globalThis as RunTimerGlobal;
	sharedGlobal.__piExtensionsRunTimer ??= {};
	return sharedGlobal.__piExtensionsRunTimer;
}

/** Whole seconds since the current run started, or undefined while no run is active. */
export function runningSeconds(now = performance.now()): number | undefined {
	const { startedAt } = runTimerState();
	return startedAt === undefined ? undefined : Math.max(0, Math.floor((now - startedAt) / 1000));
}

export function formatDuration(totalSeconds: number): string {
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;

	if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
	if (minutes > 0) return `${minutes}m ${seconds}s`;
	return `${seconds}s`;
}

/** The duration of a finished run, from its worked-for entry. */
export function workedForSeconds(entry: unknown): number | undefined {
	const candidate = entry as { customType?: unknown; data?: Partial<WorkedForData> } | undefined;
	if (candidate?.customType !== WORKED_FOR_ENTRY) return undefined;
	const seconds = candidate.data?.elapsedSeconds;
	return typeof seconds === "number" && Number.isFinite(seconds) ? seconds : undefined;
}
