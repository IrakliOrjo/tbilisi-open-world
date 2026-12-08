// Every mission there is, by id, and what the story keeps shut until one of them is passed.
import { testDrive } from './testDrive.ts';
import { testRide } from './testRide.ts';
import { testScene } from './testScene.ts';
import { testWalk } from './testWalk.ts';
import type { Mission } from './types.ts';

export const MISSIONS: Record<string, Mission> = Object.fromEntries([testWalk, testDrive, testRide, testScene].map((m) => [m.id, m]));

/**
 * Things shut when the story begins. Each opens for good when a mission that lists it under `opens` is passed.
 * Kakha takes calls after mission 9; Tako's garage joins this list with mission 4 (step 15.7).
 */
export const LOCKS: readonly string[] = ['kakha'];
