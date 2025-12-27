/**
 * Database setup and schema for memory persistence
 * Supports MySQL and PostgreSQL
 */
import { Pool, PoolClient } from 'pg';
import mysql from 'mysql2/promise';
import { DatabaseConfig, getDatabaseConfig, DatabaseType } from './dbConfig';

export interface DatabaseConnection {
  query(sql: string, params?: any[]): Promise<any[]>;
  execute(sql: string, params?: any[]): Promise<any>;
  close(): Promise<void>;
}

class PostgreSQLConnection implements DatabaseConnection {
  private pool: Pool;
  private config: DatabaseConfig;

  constructor(config: DatabaseConfig) {
    this.config = config;
    this.pool = new Pool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      ssl: config.ssl ? { rejectUnauthorized: false } : false,
      max: config.connectionLimit || 10
    });
  }

  async query(sql: string, params?: any[]): Promise<any[]> {
    const client = await this.pool.connect();
    try {
      // Convert SQLite-style placeholders (?) to PostgreSQL ($1, $2, ...)
      let pgSql = sql;
      if (params && params.length > 0) {
        let paramIndex = 1;
        pgSql = sql.replace(/\?/g, () => `$${paramIndex++}`);
      }
      const result = await client.query(pgSql, params);
      return result.rows;
    } finally {
      client.release();
    }
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    const client = await this.pool.connect();
    try {
      // Convert SQLite-style placeholders (?) to PostgreSQL ($1, $2, ...)
      let pgSql = sql;
      if (params && params.length > 0) {
        let paramIndex = 1;
        pgSql = sql.replace(/\?/g, () => `$${paramIndex++}`);
      }
      const result = await client.query(pgSql, params);
      return result;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class MySQLConnection implements DatabaseConnection {
  private pool: mysql.Pool;
  private config: DatabaseConfig;

  constructor(config: DatabaseConfig) {
    this.config = config;
    this.pool = mysql.createPool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      ssl: config.ssl,
      connectionLimit: config.connectionLimit || 10,
      waitForConnections: true,
      queueLimit: 0
    });
  }

  async query(sql: string, params?: any[]): Promise<any[]> {
    const [rows] = await this.pool.execute(sql, params);
    return rows as any[];
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    const [result] = await this.pool.execute(sql, params);
    // MySQL returns result with affectedRows, insertId, etc.
    return { rows: [], affectedRows: (result as any).affectedRows || 0 };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

// Simple in-memory implementation used as a fallback when real DB is unavailable
class InMemoryConnection implements DatabaseConnection {
  private vendor: any[] = [];
  private correction: any[] = [];
  private resolution: any[] = [];
  private vendorId = 1;
  private correctionId = 1;
  private resolutionId = 1;

  async query(sql: string, params?: any[]): Promise<any[]> {
    const s = sql.trim().toLowerCase();

    if (s.includes('from vendor_memories')) {
      // SELECT vendor mems
      if (s.includes('where vendor') && s.includes('and pattern_type')) {
        const vendor = params ? params[0] : null;
        const patternType = params ? params[1] : null;
        return this.vendor.filter(v => v.vendor === vendor && v.pattern_type === patternType).map(v => ({ id: v.id }));
      }
      // default: return vendor list
      return this.vendor.map(v => ({
        vendor: v.vendor,
        pattern_type: v.pattern_type,
        pattern_data: v.pattern_data,
        confidence: v.confidence,
        created_at: v.created_at,
        last_used: v.last_used,
        usage_count: v.usage_count,
        success_count: v.success_count,
        id: v.id
      }));
    }

    if (s.includes('from correction_memories')) {
      if (s.includes('where confidence')) {
        const min = params ? params[0] : 0;
        return this.correction.filter(c => c.confidence >= min).map(c => ({
          id: c.id,
          correction_type: c.correction_type,
          correction_data: c.correction_data,
          vendor: c.vendor,
          confidence: c.confidence,
          created_at: c.created_at,
          last_used: c.last_used,
          usage_count: c.usage_count,
          success_count: c.success_count
        }));
      }

      if (s.includes('where id =')) {
        const id = params ? params[0] : null;
        return this.correction.filter(c => c.id === id).map(c => ({ confidence: c.confidence, success_count: c.success_count }));
      }

      // default: return all
      return this.correction.map(c => ({
        id: c.id,
        correction_type: c.correction_type,
        correction_data: c.correction_data,
        vendor: c.vendor,
        confidence: c.confidence,
        created_at: c.created_at,
        last_used: c.last_used,
        usage_count: c.usage_count,
        success_count: c.success_count
      }));
    }

    if (s.includes('from resolution_memories')) {
      if (s.includes('where vendor') && s.includes('and issue_type')) {
        const vendor = params ? params[0] : null;
        const issue = params ? params[1] : null;
        return this.resolution.filter(r => r.vendor === vendor && r.issue_type === issue).map(r => ({ resolution_data: r.resolution_data, timestamp: r.timestamp }));
      }
      return this.resolution.map(r => ({ resolution_data: r.resolution_data, timestamp: r.timestamp }));
    }

    // Fallback empty
    return [];
  }

  async execute(sql: string, params?: any[]): Promise<any> {
    const s = sql.trim().toLowerCase();

    if (s.startsWith('create table') || s.startsWith('create index')) {
      return { rows: [], affectedRows: 0 };
    }

    if (s.startsWith('insert into vendor_memories')) {
      const [vendor, pattern_type, pattern_data, confidence, created_at, last_used] = params || [];
      const rec = {
        id: this.vendorId++,
        vendor,
        pattern_type,
        pattern_data,
        confidence: parseFloat(confidence) || 0.5,
        created_at,
        last_used,
        usage_count: 0,
        success_count: 0
      };
      this.vendor.push(rec);
      return { rows: [], affectedRows: 1 };
    }

    if (s.startsWith('update vendor_memories')) {
      // Expect WHERE id = ? at end
      const id = params ? params[params.length - 1] : null;
      const rec = this.vendor.find(v => v.id === id);
      if (rec) {
        // naive: apply known params - try to find pattern_data and last_used and confidence
        if (params && params.length >= 3) {
          // pattern: [now, JSON.stringify(pattern), existing[0].id] or similar
          const maybeLastUsed = params[0];
          const maybePatternData = params[1];
          rec.last_used = maybeLastUsed || rec.last_used;
          try { rec.pattern_data = JSON.parse(maybePatternData); } catch(e) { rec.pattern_data = maybePatternData; }
        }
      }
      return { rows: [], affectedRows: rec ? 1 : 0 };
    }

    if (s.startsWith('insert into correction_memories')) {
      const [correction_type, correction_data, vendor, confidence, created_at, last_used] = params || [];
      const rec = {
        id: this.correctionId++,
        correction_type,
        correction_data,
        vendor,
        confidence: parseFloat(confidence) || 0.5,
        created_at,
        last_used,
        usage_count: 0,
        success_count: 0
      };
      this.correction.push(rec);
      return { rows: [], affectedRows: 1 };
    }

    if (s.startsWith('insert into resolution_memories')) {
      const [vendor, issue_type, resolution_data, timestamp] = params || [];
      const rec = {
        id: this.resolutionId++,
        vendor,
        issue_type,
        resolution_data,
        timestamp
      };
      this.resolution.push(rec);
      return { rows: [], affectedRows: 1 };
    }

    if (s.startsWith('update correction_memories')) {
      // UPDATE correction_memories SET usage_count = usage_count + 1, success_count = ?, confidence = ?, last_used = ? WHERE id = ?
      const id = params ? params[params.length - 1] : null;
      const rec = this.correction.find(c => c.id === id);
      if (rec) {
        // params: [newSuccessCount, newConfidence, now, idx]
        const newSuccess = params[0];
        const newConf = params[1];
        const now = params[2];
        rec.usage_count = (rec.usage_count || 0) + 1;
        rec.success_count = newSuccess !== undefined ? newSuccess : rec.success_count;
        rec.confidence = newConf !== undefined ? newConf : rec.confidence;
        rec.last_used = now || rec.last_used;
      }
      return { rows: [], affectedRows: rec ? 1 : 0 };
    }

    // Default noop
    return { rows: [], affectedRows: 0 };
  }

  async close(): Promise<void> {
    // nothing to close for in-memory
  }
}

export class MemoryDatabase {
  private connection: DatabaseConnection;
  private config: DatabaseConfig;
  private dbType: DatabaseType;
  public ready: Promise<void>;

  constructor(config?: DatabaseConfig) {
    this.config = config || getDatabaseConfig();
    this.dbType = this.config.type;

    if (this.dbType === 'postgresql') {
      this.connection = new PostgreSQLConnection(this.config);
    } else if (this.dbType === 'memory') {
      this.connection = new InMemoryConnection();
    } else if (this.dbType === 'mysql') {
      this.connection = new MySQLConnection(this.config);
    } else {
      throw new Error(`Unsupported database type: ${this.dbType}`);
    }

    // Initialize schema asynchronously and expose readiness
    if (this.dbType === 'memory') {
      // immediate ready for in-memory
      this.ready = Promise.resolve();
    } else {
      this.ready = this.initializeSchema().catch(error => {
        console.error('Error initializing database schema:', error);
        console.warn('Falling back to in-memory database implementation.');
        // If initialization fails (e.g., cannot connect), switch to in-memory connection
        this.connection = new InMemoryConnection();
      });
    }
  }

  private async initializeSchema(): Promise<void> {
    const idType = this.dbType === 'postgresql' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTO_INCREMENT';
    const textType = this.dbType === 'postgresql' ? 'TEXT' : 'TEXT';
    const realType = this.dbType === 'postgresql' ? 'REAL' : 'DOUBLE';
    const intType = this.dbType === 'postgresql' ? 'INTEGER' : 'INT';

    // Vendor memories table
    if (this.dbType === 'postgresql') {
      await this.connection.execute(`
        CREATE TABLE IF NOT EXISTS vendor_memories (
          id ${idType},
          vendor ${textType} NOT NULL,
          pattern_type ${textType} NOT NULL,
          pattern_data ${textType} NOT NULL,
          confidence ${realType} NOT NULL DEFAULT 0.5,
          created_at ${textType} NOT NULL,
          last_used ${textType} NOT NULL,
          usage_count ${intType} NOT NULL DEFAULT 0,
          success_count ${intType} NOT NULL DEFAULT 0,
          UNIQUE(vendor, pattern_type)
        )
      `);
    } else {
      await this.connection.execute(`
        CREATE TABLE IF NOT EXISTS vendor_memories (
          id ${idType},
          vendor ${textType} NOT NULL,
          pattern_type ${textType} NOT NULL,
          pattern_data ${textType} NOT NULL,
          confidence ${realType} NOT NULL DEFAULT 0.5,
          created_at ${textType} NOT NULL,
          last_used ${textType} NOT NULL,
          usage_count ${intType} NOT NULL DEFAULT 0,
          success_count ${intType} NOT NULL DEFAULT 0,
          UNIQUE KEY unique_vendor_pattern (vendor, pattern_type)
        )
      `);
    }

    // Correction memories table
    await this.connection.execute(`
      CREATE TABLE IF NOT EXISTS correction_memories (
        id ${idType},
        correction_type ${textType} NOT NULL,
        correction_data ${textType} NOT NULL,
        vendor ${textType},
        confidence ${realType} NOT NULL DEFAULT 0.5,
        created_at ${textType} NOT NULL,
        last_used ${textType} NOT NULL,
        usage_count ${intType} NOT NULL DEFAULT 0,
        success_count ${intType} NOT NULL DEFAULT 0
      )
    `);

    // Resolution memories table
    await this.connection.execute(`
      CREATE TABLE IF NOT EXISTS resolution_memories (
        id ${idType},
        vendor ${textType},
        issue_type ${textType},
        resolution_data ${textType} NOT NULL,
        timestamp ${textType} NOT NULL
      )
    `);

    // Create indexes
    try {
      if (this.dbType === 'postgresql') {
        await this.connection.execute(`
          CREATE INDEX IF NOT EXISTS idx_vendor_memories_vendor ON vendor_memories(vendor)
        `);
        await this.connection.execute(`
          CREATE INDEX IF NOT EXISTS idx_correction_memories_vendor ON correction_memories(vendor)
        `);
        await this.connection.execute(`
          CREATE INDEX IF NOT EXISTS idx_resolution_memories_vendor ON resolution_memories(vendor)
        `);
      } else {
        // MySQL - check if index exists before creating
        await this.connection.execute(`
          CREATE INDEX idx_vendor_memories_vendor ON vendor_memories(vendor)
        `).catch(() => {}); // Ignore if exists
        await this.connection.execute(`
          CREATE INDEX idx_correction_memories_vendor ON correction_memories(vendor)
        `).catch(() => {}); // Ignore if exists
        await this.connection.execute(`
          CREATE INDEX idx_resolution_memories_vendor ON resolution_memories(vendor)
        `).catch(() => {}); // Ignore if exists
      }
    } catch (error) {
      // Indexes might already exist, ignore error
      console.warn('Index creation warning (may already exist):', error);
    }
  }

  getConnection(): DatabaseConnection {
    return this.connection;
  }

  async close(): Promise<void> {
    await this.connection.close();
  }
}
