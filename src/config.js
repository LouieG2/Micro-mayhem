// Game-wide tuning values, car definitions and AI personalities.

export const PHYSICS_STEP = 1 / 120;
export const GRAVITY = 32;
export const CAR_RADIUS = 1.0; // collision circle radius of a car
export const DEFAULT_LAPS = 3;

// Handling stats. Units: world units ~ centimetres on the kitchen table.
//   accel     forward acceleration
//   maxSpeed  top speed on tarmac
//   steer     max yaw rate (rad/s)
//   grip      lateral grip (higher = less sliding)
//   mass      used for car-to-car collisions
//   offroad   0..1 how well it copes off the road (1 = no penalty)
//   driftGrip lateral grip while drifting
// UI bars (0..10) are derived for the car select screen.
export const CARS = [
  {
    id: 'bug', name: 'THE BUG', color: 0xffd21f, accent: 0x2b2b2b,
    blurb: 'Tiny, nippy and full of beans. Explodes off the line.',
    accel: 46, maxSpeed: 35, steer: 2.75, grip: 8.5, mass: 1.0, offroad: 0.62, driftGrip: 1.5,
    bars: { speed: 6, accel: 10, handling: 8, weight: 3, offroad: 6 },
  },
  {
    id: 'muscle', name: 'MUSCLE MINI', color: 0xe8262b, accent: 0xffffff,
    blurb: 'Huge engine, huge top speed. Corners like a shopping trolley.',
    accel: 34, maxSpeed: 40.5, steer: 2.2, grip: 6.8, mass: 1.25, offroad: 0.55, driftGrip: 1.3,
    bars: { speed: 10, accel: 6, handling: 4, weight: 7, offroad: 5 },
  },
  {
    id: 'roadster', name: 'ROADSTER', color: 0x2a7bff, accent: 0xf4f4f4,
    blurb: 'Balanced in every way. The sensible choice. Sort of.',
    accel: 40, maxSpeed: 37.5, steer: 2.55, grip: 8.0, mass: 1.05, offroad: 0.6, driftGrip: 1.45,
    bars: { speed: 8, accel: 8, handling: 7, weight: 5, offroad: 6 },
  },
  {
    id: 'monster', name: 'MONSTER MINI', color: 0x8c3fd6, accent: 0x7cff3a,
    blurb: 'Heavyweight bruiser. Shrugs off bumps and bullies.',
    accel: 35, maxSpeed: 36, steer: 2.35, grip: 7.6, mass: 1.9, offroad: 0.86, driftGrip: 1.4,
    bars: { speed: 7, accel: 6, handling: 5, weight: 10, offroad: 9 },
  },
  {
    id: 'formula', name: 'FORMULA TOY', color: 0xff7a1a, accent: 0xffffff,
    blurb: 'Glued to the table. Carves corners like a hot knife.',
    accel: 41, maxSpeed: 38, steer: 3.0, grip: 10.5, mass: 0.9, offroad: 0.45, driftGrip: 1.7,
    bars: { speed: 8, accel: 8, handling: 10, weight: 2, offroad: 3 },
  },
  {
    id: 'rally', name: 'RALLY BUGGY', color: 0x22b573, accent: 0xffa400,
    blurb: 'Loves crumbs, milk and mess. Grippy everywhere.',
    accel: 40, maxSpeed: 36.5, steer: 2.6, grip: 9.0, mass: 1.15, offroad: 0.95, driftGrip: 1.6,
    bars: { speed: 7, accel: 8, handling: 7, weight: 6, offroad: 10 },
  },
];

// AI personalities. skill: fraction of top speed used; corner: cornering
// confidence; aggro: willingness to bump & fire; line: preferred lateral
// lane; mistakes: chance per second of a blunder; shortcut: chance to try
// a shortcut; drifter: uses handbrake drifts.
export const AI_DRIVERS = [
  { name: 'NITRO NELL', skill: 0.985, corner: 1.06, aggro: 0.9, line: 0.0, mistakes: 0.03, shortcut: 0.7, drifter: true, items: 0.9 },
  { name: 'CAPTAIN CRUMB', skill: 0.965, corner: 0.96, aggro: 0.35, line: -0.25, mistakes: 0.05, shortcut: 0.2, drifter: false, items: 0.5 },
  { name: 'DRIFT KID', skill: 0.955, corner: 1.12, aggro: 0.5, line: 0.2, mistakes: 0.05, shortcut: 0.5, drifter: true, items: 0.7 },
  { name: 'SPROCKET', skill: 0.975, corner: 0.98, aggro: 0.8, line: 0.15, mistakes: 0.06, shortcut: 0.85, drifter: false, items: 1.0 },
  { name: 'DUSTY', skill: 0.94, corner: 0.94, aggro: 0.2, line: -0.1, mistakes: 0.08, shortcut: 0.35, drifter: false, items: 0.6 },
];

export const ITEMS = ['rocket', 'oil', 'turbo', 'spring', 'emp', 'shield'];

export const ITEM_NAMES = {
  rocket: 'ROCKET', oil: 'OIL SLICK', turbo: 'TURBO', spring: 'SPRING', emp: 'EMP', shield: 'SHIELD',
};

// Item odds by race position bucket (front / middle / back).
export const ITEM_WEIGHTS = {
  front: { rocket: 1, oil: 4, turbo: 1, spring: 2, emp: 1, shield: 3 },
  middle: { rocket: 3, oil: 2, turbo: 3, spring: 2, emp: 2, shield: 2 },
  back: { rocket: 4, oil: 1, turbo: 4, spring: 2, emp: 3, shield: 1 },
};
