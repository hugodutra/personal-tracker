// Canonical Drizzle schema barrel.
//
// Re-exports all Drizzle tables and relations and bundles them into `schema`
// for `drizzle(sqlite, { schema })` and Better Auth's `drizzleAdapter`.
import * as authSchema from './auth-schema.ts';

export * from './auth-schema.ts';

export const schema = {
  ...authSchema
};
