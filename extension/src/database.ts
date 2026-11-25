import initSqlJs, { type Database, type SqlJsConfig, type SqlValue } from "sql.js";
import { migrate, type DB, type SqlStatement } from "../../server/src/schema.ts";

export class PortableDatabase implements DB {
  private sequence = 0;
  private readonly raw: Database;

  constructor(raw: Database) {
    this.raw = raw;
    this.pragma("foreign_keys = ON");
    migrate(this);
    this.exec(`CREATE TABLE IF NOT EXISTS telegram_replies (
      update_id INTEGER PRIMARY KEY, chat_id TEXT NOT NULL, text TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0
    )`);
  }

  prepare(sql: string): SqlStatement {
    const read = (params: unknown[], first: boolean) => {
      const stmt = this.raw.prepare(sql);
      try {
        const named = params.length === 1 && params[0] !== null && typeof params[0] === "object" && !(params[0] instanceof Uint8Array);
        stmt.bind(named
          ? Object.fromEntries(Object.entries(params[0] as Record<string, SqlValue>).flatMap(([key, value]) => ["@", ":", "$"].map((prefix) => [prefix + key, value])))
          : params as SqlValue[]);
        const rows: Record<string, SqlValue>[] = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject());
          if (first) break;
        }
        return rows;
      } finally {
        stmt.free();
      }
    };
    return {
      get: (...params) => read(params, true)[0],
      all: (...params) => read(params, false),
      run: (...params) => {
        read(params, false);
        const row = this.raw.exec("SELECT changes(), last_insert_rowid()")[0].values[0];
        return { changes: Number(row[0]), lastInsertRowid: Number(row[1]) };
      },
    };
  }

  exec(sql: string) { return this.raw.exec(sql); }

  pragma(sql: string, options?: { simple?: boolean }) {
    const rows = this.prepare(`PRAGMA ${sql}`).all();
    return options?.simple ? Object.values((rows[0] ?? {}) as Record<string, SqlValue>)[0] : rows;
  }

  transaction<T>(fn: () => T): () => T {
    return () => {
      const savepoint = `transaction_${++this.sequence}`;
      this.exec(`SAVEPOINT ${savepoint}`);
      try {
        const result = fn();
        if (result instanceof Promise) throw new Error("数据库事务不能包含异步操作");
        this.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (err) {
        this.exec(`ROLLBACK TO ${savepoint}`);
        this.exec(`RELEASE ${savepoint}`);
        throw err;
      }
    };
  }

  export() { return this.raw.export(); }
  close() { this.raw.close(); }
}

export async function openPortableDb(bytes?: Uint8Array, options?: SqlJsConfig) {
  const SQL = await initSqlJs(options);
  return new PortableDatabase(bytes ? new SQL.Database(bytes) : new SQL.Database());
}
