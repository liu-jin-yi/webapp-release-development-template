import type { DatabaseMigration } from "./database-core.ts";

// Append application migrations here; each statements entry is one SQL statement.
// Keep applied entries unchanged. See README for a complete CRUD example.
// The remote release pipeline applies these before promoting the Worker version.
export const migrations: readonly DatabaseMigration[] = [];
