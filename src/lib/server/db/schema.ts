// Canonical Drizzle schema barrel.
//
// Populated in P3-03 with the domain tables (workouts, measurements, auth, sync).
// Exporting an empty object keeps `drizzle(sqlite, { schema })` and `drizzle.config.ts`
// type-checking cleanly until the first tables land.
export const schema = {};
