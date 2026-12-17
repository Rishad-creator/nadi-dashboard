import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

type DatabaseGlobal = typeof globalThis & { nadiPool?: Pool }
const globalWithPool = globalThis as DatabaseGlobal

export const pool = globalWithPool.nadiPool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })

if (process.env.NODE_ENV !== 'production') {
  globalWithPool.nadiPool = pool
}

export const db = drizzle(pool, { schema })
