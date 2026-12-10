// Every mission there is, by id, and what the story keeps shut until one of them is passed.
import { potiSpecial } from './potiSpecial.ts';
import { welcomeHome } from './welcomeHome.ts';
import { testCatch, testChase, testDefend, testHeat, testProtect, testTail } from './testObjectives.ts';
import { testDrive } from './testDrive.ts';
import { testRide } from './testRide.ts';
import { testScene } from './testScene.ts';
import { testWalk } from './testWalk.ts';
import type { Mission } from './types.ts';

export const MISSIONS: Record<string, Mission> = Object.fromEntries([welcomeHome, potiSpecial, testWalk, testDrive, testRide, testScene, testTail, testChase, testCatch, testHeat, testDefend, testProtect].map((m) => [m.id, m]));

/**
 * Things shut when the story begins. Each opens for good when a mission that lists it under `opens` is passed.
 * Kakha takes calls after mission 9; Tako's garage opens with mission 4, "Poti Special".
 */
/** The mission a new game opens with. */
export const FIRST_MISSION = 'welcome-home';

export const LOCKS: readonly string[] = ['kakha', 'tako'];

/**
 * The heat the story allows (decided 8 Dec 2026): no more than level 2 in the first act, every level from mission 6
 * on. The rule is built (step 15.9) but not in force until the first act's missions exist (Phase 17): until then it
 * is on only with ?test=cap.
 */
export const HEAT_RULE = { on: false, cap: 2, freeFrom: 6 };
