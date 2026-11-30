/**
 * The narrow slice of a database the app actually uses. `tauri-plugin-sql`
 * satisfies it in the app; a `node:sqlite` adapter satisfies it in tests, which
 * is how repository logic gets tested without booting Tauri.
 */
export interface SqlDriver {
  execute(sql: string, params?: unknown[]): Promise<ExecuteResult>;
  /** Runs a multi-statement script (a migration). No parameters, no result. */
  executeScript(sql: string): Promise<void>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

export interface ExecuteResult {
  rowsAffected: number;
  lastInsertId: number;
}
