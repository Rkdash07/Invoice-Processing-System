/**
 * Database configuration
 * Supports MySQL and PostgreSQL
 */

export type DatabaseType = 'mysql' | 'postgresql' | 'memory';

export interface DatabaseConfig {
  type: DatabaseType;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl?: boolean;
  connectionLimit?: number;
}

export function getDatabaseConfig(): DatabaseConfig {
  // Read from environment variables or use defaults
  // Default to in-memory mode when no DB configuration provided
  const dbType = (process.env.DB_TYPE || 'memory').toLowerCase() as DatabaseType;
  const isPostgres = dbType === 'postgresql';
  const isMySQL = dbType === 'mysql';

  return {
    type: dbType,
    host: process.env.DB_HOST || (isPostgres || isMySQL ? 'localhost' : ''),
    port: parseInt(process.env.DB_PORT || (isMySQL ? '3306' : isPostgres ? '5432' : '0')),
    database: process.env.DB_NAME || 'invoice_processing',
    user: process.env.DB_USER || (isPostgres ? 'postgres' : isMySQL ? 'root' : ''),
    password: process.env.DB_PASSWORD || '',
    ssl: process.env.DB_SSL === 'true',
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '10')
  };
}

