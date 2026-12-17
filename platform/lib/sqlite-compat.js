'use strict';
/**
 * 小型 better-sqlite3 兼容层：使用 Node.js 22.5+ 内置 node:sqlite。
 * 只实现本项目用到的 API：exec / pragma / prepare / transaction / close。
 * 目的：恢复完整农业平台时无需在本机安装 C++ 编译工具链或原生 better-sqlite3 二进制。
 */
const { DatabaseSync } = require('node:sqlite');

class Statement {
  constructor(stmt) { this.stmt = stmt; }
  run(...args) { return this.stmt.run(...args); }
  get(...args) { return this.stmt.get(...args); }
  all(...args) { return this.stmt.all(...args); }
}

class Database {
  constructor(filename, options = {}) {
    const opts = {};
    if (options.readonly || options.readOnly) opts.readOnly = true;
    this.db = new DatabaseSync(filename, opts);
    this.depth = 0;
  }
  pragma(sql) { this.db.exec(`PRAGMA ${sql}`); return this; }
  exec(sql) { return this.db.exec(sql); }
  prepare(sql) { return new Statement(this.db.prepare(sql)); }
  transaction(fn) {
    return (...args) => {
      const outer = this.depth === 0;
      const savepoint = `sp_${this.depth}`;
      this.db.exec(outer ? 'BEGIN' : `SAVEPOINT ${savepoint}`);
      this.depth += 1;
      try {
        const out = fn(...args);
        this.depth -= 1;
        this.db.exec(outer ? 'COMMIT' : `RELEASE ${savepoint}`);
        return out;
      } catch (e) {
        this.depth -= 1;
        try { this.db.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`); } catch (rollbackError) { /* ignore */ }
        throw e;
      }
    };
  }
  close() { return this.db.close(); }
}

module.exports = Database;
