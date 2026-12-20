// Who speaks with which ElevenLabs voice. The names are as they stand in the user's voice list (all made there
// with Voice Design); the ids were read from the account on 11 Dec 2026.
export const VOICES = {
  sandro: { name: 'Sandro', id: 'J8XJ0yrMylqGF8uyJ3DN' },
  tako: { name: 'Tako', id: 'KNn478pPaOLkfwp0yvna' },
  gizha: { name: 'Gizha', id: 'b1nNbcvLqJ0ixZeDJw6G' },
  nana: { name: 'Nana', id: 'OZFQRiPEuw2Yecx1fOJN' },
  tsitso: { name: 'Tsitso', id: 'HtxdCFDCEb4MpwwQR2QL' },
  temo: { name: 'Temo dzia', id: 'bT1GlZVrJSFr3nd8kj1n' },
  bondo: { name: 'Bondo', id: 'U8aJH6p6b3u5JbWS39T0' },
  // (Added 12 Dec 2026: Sandro's grandmother, and the self-help podcast in Bondo's ears.)
  bebo: { name: 'Bebo', id: 'RWYPDfIPh44IR4vu0Tru' },
  podcast: { name: 'Podcast', id: 'JiGXKMFB6715X6BArp3g' },
  // (20 Dec 2026: Jaba, the casino passenger of src/game/stories/jaba.ts; made with Voice Design through the API.)
  jaba: { name: 'Jaba', id: '03prQ0LuChTFsG9wrbM7' },
  // (20 Dec 2026: Lamara, the grandmother afraid of machines, src/game/stories/lamara.ts; Voice Design, the lowest of three previews.)
  lamara: { name: 'Lamara', id: 't8KCNa2LmO5ulZ6oM24Z' },
} as const;

// (Taxi game, 14 Dec 2026: the driver speaks with Sandro's voice; the grandmother passenger with Tsitso's.)
export type Speaker = keyof typeof VOICES;
/** One line of a scene: who says it, and the words, with a note in square brackets on how (English; not spoken). */
export type ScriptLine = [Speaker, string];
/** A mission's spoken scenes, by the name its clips take ('<mission>/<scene>-<n>'). */
export type Script = Record<string, ScriptLine[]>;
