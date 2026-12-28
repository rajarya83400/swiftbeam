/**
 * Custom self-contained Bodymovin (Lottie v5.7.4) vector character animations
 * rendered natively by lottie-react / lottie-web with skeletal parent-child rigging.
 */

type Vec2 = [number, number];
type ColorRGBA = [number, number, number, number];

function hexToRgba(hex: string, alpha = 1): ColorRGBA {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b, alpha];
}

function staticProp<T>(k: T) {
  return { a: 0, k };
}

function animProp(frames: Array<{ t: number; s: number[] }>) {
  const k = frames.map((f, idx) => {
    const next = frames[idx + 1];
    if (!next) {
      return { t: f.t, s: f.s };
    }
    const dim = f.s.length;
    return {
      t: f.t,
      s: f.s,
      i: { x: Array(dim).fill(0.42), y: Array(dim).fill(1) },
      o: { x: Array(dim).fill(0.58), y: Array(dim).fill(0) },
    };
  });
  return { a: 1, k };
}

function animScalar(frames: Array<{ t: number; v: number }>) {
  return animProp(frames.map((f) => ({ t: f.t, s: [f.v] })));
}

function groupShape(
  nm: string,
  items: unknown[],
  opts?: { pos?: Vec2; rot?: number; scale?: Vec2 }
) {
  return {
    ty: "gr",
    nm,
    it: [
      ...items,
      {
        ty: "tr",
        p: staticProp(opts?.pos ?? [0, 0]),
        a: staticProp([0, 0]),
        s: staticProp(opts?.scale ?? [100, 100]),
        r: staticProp(opts?.rot ?? 0),
        o: staticProp(100),
      },
    ],
  };
}

function fillItem(hex: string, opacity = 100) {
  return {
    ty: "fl",
    c: staticProp(hexToRgba(hex)),
    o: staticProp(opacity),
    r: 1,
  };
}

function strokeItem(hex: string, width: number, opacity = 100) {
  return {
    ty: "st",
    c: staticProp(hexToRgba(hex)),
    o: staticProp(opacity),
    w: staticProp(width),
    lc: 2,
    lj: 2,
  };
}

function rectItem(w: number, h: number, r = 0, pos: Vec2 = [0, 0]) {
  return {
    ty: "rc",
    d: 1,
    s: staticProp([w, h]),
    p: staticProp(pos),
    r: staticProp(r),
  };
}

function ellipseItem(w: number, h: number, pos: Vec2 = [0, 0]) {
  return {
    ty: "el",
    d: 1,
    s: staticProp([w, h]),
    p: staticProp(pos),
  };
}

function pathItem(
  v: Vec2[],
  i: Vec2[],
  o: Vec2[],
  c = true
) {
  return {
    ty: "sh",
    d: 1,
    ks: staticProp({ i, o, v, c }),
  };
}

function heartGroup(nm: string, scale = 1, hex = "#FF4D79", pos: Vec2 = [0, 0]) {
  const s = scale;
  const v: Vec2[] = [
    [0, 14 * s],
    [-15 * s, -4 * s],
    [-8 * s, -15 * s],
    [0, -7 * s],
    [8 * s, -15 * s],
    [15 * s, -4 * s],
  ];
  const i: Vec2[] = [
    [6 * s, 4 * s],
    [0, 7 * s],
    [-6 * s, 0],
    [-3 * s, -5 * s],
    [-5 * s, 0],
    [0, -6 * s],
  ];
  const o: Vec2[] = [
    [-6 * s, 4 * s],
    [0, -6 * s],
    [5 * s, 0],
    [3 * s, -5 * s],
    [6 * s, 0],
    [0, 7 * s],
  ];
  return groupShape(nm, [pathItem(v, i, o, true), fillItem(hex)], { pos });
}

interface LayerSpec {
  ind: number;
  nm: string;
  parent?: number;
  op: number;
  p: unknown;
  a?: unknown;
  s?: unknown;
  r?: unknown;
  o?: unknown;
  shapes: unknown[];
}

function makeLayer(spec: LayerSpec) {
  return {
    ddd: 0,
    ind: spec.ind,
    ty: 4,
    nm: spec.nm,
    ...(spec.parent !== undefined ? { parent: spec.parent } : {}),
    sr: 1,
    ks: {
      o: spec.o ?? staticProp(100),
      r: spec.r ?? staticProp(0),
      p: spec.p,
      a: spec.a ?? staticProp([0, 0, 0]),
      s: spec.s ?? staticProp([100, 100, 100]),
    },
    ao: 0,
    shapes: spec.shapes,
    ip: 0,
    op: spec.op,
    st: 0,
    bm: 0,
  };
}

function makeAnimation(w: number, h: number, op: number, nm: string, layers: unknown[]) {
  return {
    v: "5.7.4",
    fr: 60,
    ip: 0,
    op,
    w,
    h,
    nm,
    ddd: 0,
    assets: [],
    layers,
  };
}

// ============================================================================
// 1. SENDER PUSHING FILES ("Dhakka deke files bhej raha hai")
// ============================================================================
export const LOTTIE_SENDER_PUSH = makeAnimation(
  380,
  180,
  72,
  "SwiftBeamSenderPush",
  [
    // Speed wind streaks zooming right
    makeLayer({
      ind: 10,
      nm: "WindStreaks",
      op: 72,
      p: animProp([
        { t: 0, s: [230, 70, 0] },
        { t: 36, s: [340, 70, 0] },
        { t: 37, s: [210, 70, 0] },
        { t: 72, s: [330, 70, 0] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 10, v: 90 },
        { t: 32, v: 0 },
        { t: 45, v: 90 },
        { t: 72, v: 0 },
      ]),
      shapes: [
        groupShape("Streak1", [rectItem(36, 3, 2, [0, -14]), fillItem("#00E599")]),
        groupShape("Streak2", [rectItem(24, 3, 2, [16, 4]), fillItem("#FFA834")]),
        groupShape("Streak3", [rectItem(42, 3, 2, [-6, 20]), fillItem("#00E599")]),
      ],
    }),

    // Mini flying file packet launching off to right edge
    makeLayer({
      ind: 9,
      nm: "LaunchedPacket",
      op: 72,
      p: animProp([
        { t: 0, s: [235, 112, 0] },
        { t: 35, s: [375, 92, 0] },
        { t: 36, s: [235, 112, 0] },
        { t: 72, s: [375, 92, 0] },
      ]),
      r: animScalar([
        { t: 0, v: 0 },
        { t: 35, v: 18 },
        { t: 36, v: 0 },
        { t: 72, v: 18 },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 6, v: 100 },
        { t: 30, v: 100 },
        { t: 35, v: 0 },
        { t: 42, v: 100 },
        { t: 68, v: 100 },
        { t: 72, v: 0 },
      ]),
      shapes: [
        groupShape("MiniBox", [
          rectItem(34, 26, 6, [0, 0]),
          fillItem("#FFA834"),
        ]),
        groupShape("MiniDoc", [
          rectItem(18, 3, 1.5, [0, -4]),
          rectItem(12, 3, 1.5, [-3, 3]),
          fillItem("#10141B"),
        ]),
      ],
    }),

    // Big glowing file crate being actively pushed ("dhakka")
    makeLayer({
      ind: 8,
      nm: "PushedCrate",
      op: 72,
      p: animProp([
        { t: 0, s: [204, 116, 0] },
        { t: 20, s: [242, 114, 0] },
        { t: 36, s: [256, 116, 0] },
        { t: 54, s: [212, 116, 0] },
        { t: 72, s: [204, 116, 0] },
      ]),
      r: animScalar([
        { t: 0, v: 0 },
        { t: 18, v: 4 },
        { t: 36, v: 0 },
        { t: 56, v: -2 },
        { t: 72, v: 0 },
      ]),
      shapes: [
        groupShape("FolderTab", [
          rectItem(28, 12, 4, [-16, -28]),
          fillItem("#00B87A"),
        ]),
        groupShape("CrateBody", [
          rectItem(68, 54, 10, [0, 0]),
          fillItem("#00E599"),
        ]),
        groupShape("CrateStripes", [
          rectItem(38, 5, 2.5, [0, -8]),
          rectItem(26, 5, 2.5, [-6, 4]),
          fillItem("#06261B"),
        ]),
      ],
    }),

    // Boy Front Arm pushing hard on the crate
    makeLayer({
      ind: 6,
      nm: "BoyFrontArm",
      parent: 2,
      op: 72,
      p: staticProp([14, -14, 0]),
      a: staticProp([0, 0, 0]),
      r: animScalar([
        { t: 0, v: -12 },
        { t: 22, v: -26 },
        { t: 36, v: -18 },
        { t: 54, v: -6 },
        { t: 72, v: -12 },
      ]),
      shapes: [
        groupShape("Arm", [
          rectItem(44, 13, 6.5, [22, 0]),
          fillItem("#00B87A"),
        ]),
        groupShape("Hand", [
          ellipseItem(14, 14, [44, 0]),
          fillItem("#F6C39B"),
        ]),
      ],
    }),

    // Boy Head (parented to Torso)
    makeLayer({
      ind: 4,
      nm: "BoyHead",
      parent: 2,
      op: 72,
      p: staticProp([4, -44, 0]),
      r: animScalar([
        { t: 0, v: -8 },
        { t: 22, v: 6 },
        { t: 48, v: -4 },
        { t: 72, v: -8 },
      ]),
      shapes: [
        groupShape("Face", [ellipseItem(36, 36, [0, 0]), fillItem("#F6C39B")]),
        groupShape("HairTop", [
          ellipseItem(38, 18, [-2, -14]),
          ellipseItem(16, 14, [-16, -6]),
          fillItem("#1E2430"),
        ]),
        groupShape("Eye", [ellipseItem(4.5, 5.5, [9, -2]), fillItem("#10141B")]),
        groupShape("DeterminedMouth", [
          rectItem(8, 3, 1.5, [10, 8]),
          fillItem("#B85549"),
        ]),
        groupShape("EffortDrop", [
          ellipseItem(5, 8, [-14, -8]),
          fillItem("#60D5FF"),
        ]),
      ],
    }),

    // Boy Torso leaning forward dynamically
    makeLayer({
      ind: 2,
      nm: "BoyTorso",
      op: 72,
      p: animProp([
        { t: 0, s: [120, 120, 0] },
        { t: 22, s: [148, 117, 0] },
        { t: 36, s: [154, 119, 0] },
        { t: 54, s: [126, 120, 0] },
        { t: 72, s: [120, 120, 0] },
      ]),
      a: staticProp([0, 0, 0]),
      r: animScalar([
        { t: 0, v: 20 },
        { t: 22, v: 32 },
        { t: 36, v: 28 },
        { t: 54, v: 18 },
        { t: 72, v: 20 },
      ]),
      shapes: [
        groupShape("Hoodie", [
          rectItem(30, 46, 13, [0, -16]),
          fillItem("#00C885"),
        ]),
        groupShape("HoodieStripe", [
          rectItem(6, 34, 3, [6, -16]),
          fillItem("#06261B"),
        ]),
      ],
    }),

    // Boy Legs striding/pushing
    makeLayer({
      ind: 3,
      nm: "BoyLegs",
      op: 72,
      p: animProp([
        { t: 0, s: [116, 124, 0] },
        { t: 22, s: [144, 124, 0] },
        { t: 36, s: [150, 124, 0] },
        { t: 54, s: [122, 124, 0] },
        { t: 72, s: [116, 124, 0] },
      ]),
      shapes: [
        groupShape(
          "BackLeg",
          [
            rectItem(13, 38, 6, [-14, 16]),
            fillItem("#1E293B"),
            rectItem(18, 9, 4, [-12, 34]),
            fillItem("#F3F6FA"),
          ],
          { rot: 24 }
        ),
        groupShape(
          "FrontLeg",
          [
            rectItem(13, 38, 6, [10, 16]),
            fillItem("#334155"),
            rectItem(18, 9, 4, [14, 34]),
            fillItem("#00E599"),
          ],
          { rot: -14 }
        ),
      ],
    }),

    // Track Conveyor Base
    makeLayer({
      ind: 1,
      nm: "TrackFloor",
      op: 72,
      p: staticProp([190, 158, 0]),
      shapes: [
        groupShape("Floor", [
          rectItem(330, 6, 3, [0, 0]),
          fillItem("#263042"),
        ]),
      ],
    }),
  ]
);

// ============================================================================
// 2. RECEIVER PULLING FILES ("Khinch raha/rahi hai rope se")
// ============================================================================
export const LOTTIE_RECEIVER_PULL = makeAnimation(
  380,
  180,
  72,
  "SwiftBeamReceiverPull",
  [
    // Glowing Energy Rope being tugged right
    makeLayer({
      ind: 11,
      nm: "EnergyRope",
      op: 72,
      p: animProp([
        { t: 0, s: [158, 114, 0] },
        { t: 24, s: [184, 112, 0] },
        { t: 48, s: [164, 115, 0] },
        { t: 72, s: [158, 114, 0] },
      ]),
      shapes: [
        groupShape("RopeLine", [
          rectItem(128, 5, 2.5, [0, 0]),
          fillItem("#00E599"),
        ]),
      ],
    }),

    // Incoming Glowing File Folder being pulled rapidly inward
    makeLayer({
      ind: 10,
      nm: "PulledCrate",
      op: 72,
      p: animProp([
        { t: 0, s: [76, 116, 0] },
        { t: 24, s: [122, 113, 0] },
        { t: 48, s: [92, 116, 0] },
        { t: 72, s: [76, 116, 0] },
      ]),
      r: animScalar([
        { t: 0, v: -4 },
        { t: 24, v: 3 },
        { t: 48, v: -2 },
        { t: 72, v: -4 },
      ]),
      shapes: [
        groupShape("Tab", [
          rectItem(26, 11, 4, [-14, -26]),
          fillItem("#E08E24"),
        ]),
        groupShape("Body", [
          rectItem(62, 50, 10, [0, 0]),
          fillItem("#FFA834"),
        ]),
        groupShape("Lines", [
          rectItem(34, 4.5, 2, [0, -7]),
          rectItem(22, 4.5, 2, [-6, 4]),
          fillItem("#1D1305"),
        ]),
      ],
    }),

    // Pull Motion Sparks
    makeLayer({
      ind: 9,
      nm: "PullSparks",
      op: 72,
      p: animProp([
        { t: 0, s: [50, 74, 0] },
        { t: 36, s: [140, 74, 0] },
        { t: 37, s: [40, 74, 0] },
        { t: 72, s: [130, 74, 0] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 12, v: 90 },
        { t: 34, v: 0 },
        { t: 48, v: 90 },
        { t: 72, v: 0 },
      ]),
      shapes: [
        groupShape("S1", [rectItem(30, 3, 2, [0, -10]), fillItem("#00E599")]),
        groupShape("S2", [rectItem(22, 3, 2, [10, 10]), fillItem("#FFA834")]),
      ],
    }),

    // Girl Arms gripping and pulling the rope
    makeLayer({
      ind: 6,
      nm: "GirlPullArms",
      parent: 2,
      op: 72,
      p: staticProp([-10, -14, 0]),
      r: animScalar([
        { t: 0, v: 10 },
        { t: 24, v: 26 },
        { t: 48, v: 14 },
        { t: 72, v: 10 },
      ]),
      shapes: [
        groupShape("Arm", [
          rectItem(46, 12, 6, [-22, 0]),
          fillItem("#FF6B81"),
        ]),
        groupShape("Hands", [
          ellipseItem(14, 14, [-44, 0]),
          fillItem("#F7C6A3"),
        ]),
      ],
    }),

    // Girl Head + Bouncing Ponytail
    makeLayer({
      ind: 4,
      nm: "GirlHead",
      parent: 2,
      op: 72,
      p: staticProp([0, -44, 0]),
      r: animScalar([
        { t: 0, v: 6 },
        { t: 24, v: -10 },
        { t: 48, v: 2 },
        { t: 72, v: 6 },
      ]),
      shapes: [
        groupShape("Ponytail", [
          ellipseItem(16, 28, [20, -2]),
          fillItem("#2B1E30"),
        ]),
        groupShape("HairTie", [
          ellipseItem(7, 7, [16, -12]),
          fillItem("#00E599"),
        ]),
        groupShape("Face", [ellipseItem(36, 36, [0, 0]), fillItem("#F7C6A3")]),
        groupShape("HairBangs", [
          ellipseItem(38, 18, [2, -13]),
          fillItem("#2B1E30"),
        ]),
        groupShape("Eye", [ellipseItem(4.5, 5.5, [-9, -2]), fillItem("#10141B")]),
        groupShape("Blush", [ellipseItem(8, 5, [-6, 6]), fillItem("#FF7A99", 55)]),
        groupShape("Smile", [rectItem(7, 3, 1.5, [-10, 9]), fillItem("#D94B6A")]),
      ],
    }),

    // Girl Torso leaning backward while tugging!
    makeLayer({
      ind: 2,
      nm: "GirlTorso",
      op: 72,
      p: animProp([
        { t: 0, s: [256, 120, 0] },
        { t: 24, s: [274, 122, 0] },
        { t: 48, s: [260, 120, 0] },
        { t: 72, s: [256, 120, 0] },
      ]),
      r: animScalar([
        { t: 0, v: 14 },
        { t: 24, v: 30 },
        { t: 48, v: 18 },
        { t: 72, v: 14 },
      ]),
      shapes: [
        groupShape("Top", [
          rectItem(28, 44, 12, [0, -16]),
          fillItem("#FF6B81"),
        ]),
        groupShape("Collar", [
          ellipseItem(14, 8, [0, -34]),
          fillItem("#FFF2F4"),
        ]),
      ],
    }),

    // Girl Braced Legs pulling back
    makeLayer({
      ind: 3,
      nm: "GirlLegs",
      op: 72,
      p: animProp([
        { t: 0, s: [254, 124, 0] },
        { t: 24, s: [266, 124, 0] },
        { t: 48, s: [256, 124, 0] },
        { t: 72, s: [254, 124, 0] },
      ]),
      shapes: [
        groupShape(
          "FrontBracedLeg",
          [
            rectItem(12, 38, 6, [-12, 16]),
            fillItem("#2B3548"),
            rectItem(17, 9, 4, [-16, 34]),
            fillItem("#FFA834"),
          ],
          { rot: 22 }
        ),
        groupShape(
          "BackLeg",
          [
            rectItem(12, 38, 6, [12, 16]),
            fillItem("#1E2534"),
            rectItem(17, 9, 4, [10, 34]),
            fillItem("#F3F6FA"),
          ],
          { rot: -10 }
        ),
      ],
    }),

    // Track Floor
    makeLayer({
      ind: 1,
      nm: "TrackFloor",
      op: 72,
      p: staticProp([190, 158, 0]),
      shapes: [
        groupShape("Floor", [
          rectItem(330, 6, 3, [0, 0]),
          fillItem("#263042"),
        ]),
      ],
    }),
  ]
);

// ============================================================================
// 3. RECEIVER FLYING KISS CELEBRATION ("Receiver flying kiss kar rahi hai")
// ============================================================================
export const LOTTIE_RECEIVER_FLYING_KISS = makeAnimation(
  340,
  220,
  120,
  "SwiftBeamFlyingKiss",
  [
    // Flying Heart #1 (Big Primary Kiss Heart)
    makeLayer({
      ind: 12,
      nm: "KissHeart1",
      op: 120,
      p: animProp([
        { t: 0, s: [148, 96, 0] },
        { t: 26, s: [152, 92, 0] },
        { t: 75, s: [275, 58, 0] },
        { t: 115, s: [325, 36, 0] },
      ]),
      s: animProp([
        { t: 0, s: [0, 0, 100] },
        { t: 24, s: [0, 0, 100] },
        { t: 38, s: [120, 120, 100] },
        { t: 85, s: [145, 145, 100] },
        { t: 118, s: [70, 70, 100] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 24, v: 0 },
        { t: 32, v: 100 },
        { t: 98, v: 100 },
        { t: 118, v: 0 },
      ]),
      r: animScalar([
        { t: 24, v: -15 },
        { t: 65, v: 12 },
        { t: 115, v: -8 },
      ]),
      shapes: [heartGroup("H1", 1.15, "#FF4D79")],
    }),

    // Flying Heart #2
    makeLayer({
      ind: 11,
      nm: "KissHeart2",
      op: 120,
      p: animProp([
        { t: 0, s: [152, 100, 0] },
        { t: 40, s: [154, 96, 0] },
        { t: 90, s: [255, 108, 0] },
        { t: 120, s: [312, 88, 0] },
      ]),
      s: animProp([
        { t: 0, s: [0, 0, 100] },
        { t: 40, s: [0, 0, 100] },
        { t: 54, s: [90, 90, 100] },
        { t: 120, s: [50, 50, 100] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 40, v: 0 },
        { t: 48, v: 100 },
        { t: 105, v: 90 },
        { t: 120, v: 0 },
      ]),
      shapes: [heartGroup("H2", 0.85, "#FF85A2")],
    }),

    // Flying Heart #3 (Amber sparkle heart)
    makeLayer({
      ind: 10,
      nm: "KissHeart3",
      op: 120,
      p: animProp([
        { t: 0, s: [156, 94, 0] },
        { t: 52, s: [160, 90, 0] },
        { t: 115, s: [290, 134, 0] },
      ]),
      s: animProp([
        { t: 0, s: [0, 0, 100] },
        { t: 52, s: [0, 0, 100] },
        { t: 68, s: [75, 75, 100] },
        { t: 118, s: [40, 40, 100] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 52, v: 0 },
        { t: 62, v: 100 },
        { t: 115, v: 0 },
      ]),
      shapes: [heartGroup("H3", 0.7, "#FFA834")],
    }),

    // Girl Kissing Hand raising to lips then blowing outward!
    makeLayer({
      ind: 6,
      nm: "GirlKissHand",
      parent: 2,
      op: 120,
      p: staticProp([12, -20, 0]),
      r: animScalar([
        { t: 0, v: 25 },
        { t: 22, v: -62 },
        { t: 36, v: -62 },
        { t: 62, v: -14 },
        { t: 100, v: -14 },
        { t: 120, v: 25 },
      ]),
      shapes: [
        groupShape("Arm", [
          rectItem(38, 12, 6, [18, 0]),
          fillItem("#FF6B81"),
        ]),
        groupShape("Palm", [
          ellipseItem(14, 12, [38, 0]),
          fillItem("#F7C6A3"),
        ]),
      ],
    }),

    // Girl Head with cute wink + rosy cheeks + kiss lips
    makeLayer({
      ind: 4,
      nm: "GirlHead",
      parent: 2,
      op: 120,
      p: staticProp([0, -50, 0]),
      r: animScalar([
        { t: 0, v: -4 },
        { t: 24, v: 6 },
        { t: 56, v: -6 },
        { t: 120, v: -4 },
      ]),
      shapes: [
        groupShape("Ponytail", [
          ellipseItem(20, 34, [-24, 2]),
          fillItem("#2B1E30"),
        ]),
        groupShape("Tie", [ellipseItem(8, 8, [-18, -14]), fillItem("#00E599")]),
        groupShape("Face", [ellipseItem(46, 46, [0, 0]), fillItem("#F7C6A3")]),
        groupShape("HairTop", [
          ellipseItem(48, 22, [-2, -16]),
          fillItem("#2B1E30"),
        ]),
        // Left eye open, right eye winking happy arc
        groupShape("EyeL", [ellipseItem(5, 6, [-7, -3]), fillItem("#10141B")]),
        groupShape("WinkR", [rectItem(9, 3, 1.5, [10, -2]), fillItem("#10141B")]),
        // Rosy blush
        groupShape("BlushL", [ellipseItem(10, 6, [-12, 7]), fillItem("#FF6B8B", 55)]),
        groupShape("BlushR", [ellipseItem(10, 6, [13, 7]), fillItem("#FF6B8B", 55)]),
        // Cute O kiss lips
        groupShape("KissLips", [ellipseItem(8, 8, [6, 12]), fillItem("#FF4D79")]),
      ],
    }),

    // Girl Torso
    makeLayer({
      ind: 2,
      nm: "GirlTorso",
      op: 120,
      p: animProp([
        { t: 0, s: [112, 162, 0] },
        { t: 30, s: [112, 156, 0] },
        { t: 65, s: [116, 160, 0] },
        { t: 120, s: [112, 162, 0] },
      ]),
      shapes: [
        groupShape("Dress", [
          rectItem(38, 56, 16, [0, -18]),
          fillItem("#FF6B81"),
        ]),
        groupShape("Collar", [
          ellipseItem(18, 9, [0, -40]),
          fillItem("#FFF0F3"),
        ]),
      ],
    }),

    // Soft glowing backdrop halo
    makeLayer({
      ind: 1,
      nm: "WarmGlow",
      op: 120,
      p: staticProp([112, 126, 0]),
      s: animProp([
        { t: 0, s: [92, 92, 100] },
        { t: 60, s: [108, 108, 100] },
        { t: 120, s: [92, 92, 100] },
      ]),
      shapes: [
        groupShape("Halo", [ellipseItem(130, 130, [0, 0]), fillItem("#FF4D79", 14)]),
      ],
    }),
  ]
);

// ============================================================================
// 4. SENDER BOY RECEIVING FLYING KISS -> HANDS ON CHEST -> SWOON FALLING!
//    ("boy charector flying kiss milne ke baad khushi se sine pe hath rakh ke gir raha hai")
// ============================================================================
export const LOTTIE_BOY_SWOON_FALL = makeAnimation(
  300,
  300,
  120,
  "SwiftBeamBoySwoon",
  [
    // Incoming Flying Kiss Heart hitting the boy & bursting!
    makeLayer({
      ind: 14,
      nm: "IncomingKiss",
      op: 120,
      p: animProp([
        { t: 0, s: [276, 62, 0] },
        { t: 24, s: [168, 118, 0] },
        { t: 36, s: [152, 126, 0] },
      ]),
      s: animProp([
        { t: 0, s: [90, 90, 100] },
        { t: 24, s: [130, 130, 100] },
        { t: 38, s: [0, 0, 100] },
      ]),
      o: animScalar([
        { t: 0, v: 100 },
        { t: 28, v: 100 },
        { t: 38, v: 0 },
      ]),
      shapes: [heartGroup("HitHeart", 1.2, "#FF4D79")],
    }),

    // Joyful Floating Hearts Bursting Around Boy as He Swoons
    makeLayer({
      ind: 13,
      nm: "JoyHeartLeft",
      op: 120,
      p: animProp([
        { t: 24, s: [142, 132, 0] },
        { t: 75, s: [76, 54, 0] },
        { t: 120, s: [54, 20, 0] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 24, v: 0 },
        { t: 32, v: 100 },
        { t: 105, v: 85 },
        { t: 120, v: 0 },
      ]),
      s: animProp([
        { t: 24, s: [20, 20, 100] },
        { t: 54, s: [110, 110, 100] },
        { t: 120, s: [80, 80, 100] },
      ]),
      shapes: [heartGroup("JL", 0.95, "#FF4D79")],
    }),

    makeLayer({
      ind: 12,
      nm: "JoyHeartRight",
      op: 120,
      p: animProp([
        { t: 28, s: [164, 132, 0] },
        { t: 82, s: [232, 48, 0] },
        { t: 120, s: [252, 16, 0] },
      ]),
      o: animScalar([
        { t: 0, v: 0 },
        { t: 28, v: 0 },
        { t: 36, v: 100 },
        { t: 108, v: 80 },
        { t: 120, v: 0 },
      ]),
      s: animProp([
        { t: 28, s: [20, 20, 100] },
        { t: 60, s: [100, 100, 100] },
        { t: 120, s: [70, 70, 100] },
      ]),
      shapes: [heartGroup("JR", 0.85, "#FF85A2")],
    }),

    // Pulsing Heart glowing right over the boy's chest ("seene pe")
    makeLayer({
      ind: 11,
      nm: "ChestHeartPulse",
      parent: 2,
      op: 120,
      p: staticProp([0, -18, 0]),
      s: animProp([
        { t: 0, s: [0, 0, 100] },
        { t: 24, s: [0, 0, 100] },
        { t: 38, s: [120, 120, 100] },
        { t: 54, s: [95, 95, 100] },
        { t: 70, s: [125, 125, 100] },
        { t: 90, s: [95, 95, 100] },
        { t: 110, s: [120, 120, 100] },
      ]),
      shapes: [heartGroup("ChestH", 0.9, "#FF4D79")],
    }),

    // Boy LEFT Hand clutching his chest happily ("seene pe haath")
    makeLayer({
      ind: 8,
      nm: "BoyLeftArmChest",
      parent: 2,
      op: 120,
      p: staticProp([-18, -22, 0]),
      r: animScalar([
        { t: 0, v: 35 },
        { t: 24, v: 35 },
        { t: 38, v: -28 },
        { t: 120, v: -32 },
      ]),
      shapes: [
        groupShape("SleeveL", [
          rectItem(28, 12, 6, [12, 4]),
          fillItem("#00B87A"),
        ]),
        groupShape("HandL", [
          ellipseItem(13, 12, [24, 4]),
          fillItem("#F6C39B"),
        ]),
      ],
    }),

    // Boy RIGHT Hand clutching his chest happily ("seene pe haath")
    makeLayer({
      ind: 7,
      nm: "BoyRightArmChest",
      parent: 2,
      op: 120,
      p: staticProp([18, -22, 0]),
      r: animScalar([
        { t: 0, v: -35 },
        { t: 24, v: -35 },
        { t: 38, v: 28 },
        { t: 120, v: 32 },
      ]),
      shapes: [
        groupShape("SleeveR", [
          rectItem(28, 12, 6, [-12, 4]),
          fillItem("#00B87A"),
        ]),
        groupShape("HandR", [
          ellipseItem(13, 12, [-24, 4]),
          fillItem("#F6C39B"),
        ]),
      ],
    }),

    // Boy Head with Heart-Eyes & Blissful Smile!
    makeLayer({
      ind: 4,
      nm: "BoyHeadSwoon",
      parent: 2,
      op: 120,
      p: staticProp([0, -56, 0]),
      r: animScalar([
        { t: 0, v: 0 },
        { t: 28, v: -12 },
        { t: 65, v: -22 },
        { t: 120, v: -16 },
      ]),
      shapes: [
        groupShape("Face", [ellipseItem(46, 46, [0, 0]), fillItem("#F6C39B")]),
        groupShape("Hair", [
          ellipseItem(48, 20, [0, -16]),
          ellipseItem(16, 16, [-18, -8]),
          fillItem("#1E2430"),
        ]),
        // Heart Eyes!
        heartGroup("HeartEyeL", 0.42, "#FF4D79", [-10, -2]),
        heartGroup("HeartEyeR", 0.42, "#FF4D79", [10, -2]),
        // Big happy rosy blush
        groupShape("BlushL", [ellipseItem(11, 6, [-14, 8]), fillItem("#FF6B8B", 65)]),
        groupShape("BlushR", [ellipseItem(11, 6, [14, 8]), fillItem("#FF6B8B", 65)]),
        // Big blissful smile
        groupShape("JoySmile", [
          pathItem(
            [
              [-9, 10],
              [0, 18],
              [9, 10],
            ],
            [
              [0, 0],
              [-5, 0],
              [0, 0],
            ],
            [
              [0, 0],
              [5, 0],
              [0, 0],
            ],
            false
          ),
          strokeItem("#A83B4A", 3),
        ]),
      ],
    }),

    // Boy Torso swooning backward dramatically!
    makeLayer({
      ind: 2,
      nm: "BoyTorsoSwoon",
      op: 120,
      p: animProp([
        { t: 0, s: [150, 174, 0] },
        { t: 24, s: [150, 174, 0] },
        { t: 55, s: [146, 184, 0] },
        { t: 120, s: [152, 192, 0] },
      ]),
      r: animScalar([
        { t: 0, v: 0 },
        { t: 24, v: 4 },
        { t: 48, v: -28 },
        { t: 84, v: -52 },
        { t: 120, v: -44 },
      ]),
      shapes: [
        groupShape("Hoodie", [
          rectItem(40, 56, 16, [0, -18]),
          fillItem("#00C885"),
        ]),
        groupShape("Pocket", [
          rectItem(22, 10, 4, [0, -4]),
          fillItem("#009965"),
        ]),
      ],
    }),

    // Boy Happy Floating Legs kicking while swooning!
    makeLayer({
      ind: 3,
      nm: "BoyLegsSwoon",
      parent: 2,
      op: 120,
      p: staticProp([0, 10, 0]),
      r: animScalar([
        { t: 0, v: 0 },
        { t: 45, v: 18 },
        { t: 85, v: 32 },
        { t: 120, v: 22 },
      ]),
      shapes: [
        groupShape(
          "LegL",
          [
            rectItem(14, 42, 7, [-10, 20]),
            fillItem("#1E293B"),
            rectItem(19, 10, 5, [-12, 42]),
            fillItem("#F3F6FA"),
          ],
          { rot: 14 }
        ),
        groupShape(
          "LegR",
          [
            rectItem(14, 42, 7, [10, 20]),
            fillItem("#334155"),
            rectItem(19, 10, 5, [12, 42]),
            fillItem("#00E599"),
          ],
          { rot: -16 }
        ),
      ],
    }),

    // Soft celebratory aura behind the swooning boy
    makeLayer({
      ind: 1,
      nm: "SwoonAura",
      op: 120,
      p: staticProp([150, 155, 0]),
      s: animProp([
        { t: 0, s: [70, 70, 100] },
        { t: 35, s: [115, 115, 100] },
        { t: 120, s: [100, 100, 100] },
      ]),
      shapes: [
        groupShape("Aura", [
          ellipseItem(175, 175, [0, 0]),
          fillItem("#FF4D79", 14),
        ]),
      ],
    }),
  ]
);
