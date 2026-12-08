// Every mission there is, by id, and what the story keeps shut until one of them is passed.
import { potiSpecial } from './potiSpecial.ts';
import { testCatch, testChase, testDefend, testHeat, testProtect, testTail } from './testObjectives.ts';
import { testDrive } from './testDrive.ts';
import { testRide } from './testRide.ts';
import { testScene } from './testScene.ts';
import { testWalk } from './testWalk.ts';
import type { Mission } from './types.ts';

export const MISSIONS: Record<string, Mission> = Object.fromEntries([potiSpecial, testWalk, testDrive, testRide, testScene, testTail, testChase, testCatch, testHeat, testDefend, testProtect].map((m) => [m.id, m]));

/**
 * Things shut when the story begins. Each opens for good when a mission that lists it under `opens` is passed.
 * Kakha takes calls after mission 9; Tako's garage opens with mission 4, "Poti Special".
 */
export const LOCKS: readonly string[] = ['kakha', 'tako'];
