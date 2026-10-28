import { numeric, timestamp, uuid } from 'drizzle-orm/pg-core';

export const id = () => uuid('id').primaryKey().defaultRandom();
export const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
export const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
export const tstz = (name: string) => timestamp(name, { withTimezone: true });
/** Weight in kilograms, 3 decimals (gram precision). */
export const kg = (name: string) => numeric(name, { precision: 14, scale: 3, mode: 'number' });
/** Money in KES, 2 decimals. */
export const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: 'number' });
export const ref = (name: string) => uuid(name);
