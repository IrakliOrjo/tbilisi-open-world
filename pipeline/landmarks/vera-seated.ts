// Houses on the uphill side of Petre Melikishvili Avenue. The generator stands a house on the average ground of its
// lot; where the lot climbs away from the street, that puts the shops a storey above the pavement. These are ordinary
// generated houses, only let down so their ground floor meets the pavement at a point in front of them.
import type { Pt } from '../../src/shared/geom.ts';
import type { Landmark } from '../lib/landmarks.ts';

const seated = (front: Pt): Landmark => (f, env, _out, generate) => {
  const owner = f.host ?? f;
  const mean = owner.outer.reduce((s, p) => s + env.ground(p[0], p[1]), 0) / owner.outer.length;
  generate({ sink: Math.max(0, mean - env.ground(front[0], front[1]) - 0.1) });
};

export const veraSeated: Record<string, Landmark> = {
  w197995727: seated([-1803, 1715]), // the bank with the long upper window, corner of the square
  w284568383: seated([-1671, 1666]), // 18 Melikishvili Avenue
  w58075177: seated([-1541, 1610]), // 12, the big house on dark stone arches
  w284719990: seated([-1445, 1560]), // 10, the hotel
  w284719982: seated([-1416, 1537]), // 8a
  w285476772: seated([-1348, 1514]), // 8
  w285476777: seated([-1318, 1496]), // 6
  w285490639: seated([-1217, 1446]), // 24
  w285490641: seated([-1206, 1441]), // 22
  w38326853: seated([-1342, 1676]), // Chachava Clinic, 38 Kostava Street: its lot climbs away from Kostava Street
};
const passageHouse = seated([-1606, 1638]); // 16, with the archway through to the yard: every part of it alike
for (const id of ['r18793133', 'r18793136']) veraSeated[id] = passageHouse;
