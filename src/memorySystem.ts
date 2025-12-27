/**
 * Memory System for Invoice Processing
 * Stores and manages three types of memories: Vendor, Correction, and Resolution
 * Uses MySQL or PostgreSQL for persistence
 */
import { MemoryDatabase } from './database';
import { VendorMemory, CorrectionMemory, ResolutionMemory, MemoryPattern, CorrectionPattern, ResolutionData } from './types';

export class MemorySystem {
  private db: MemoryDatabase;
  private vendorMemoriesCache: Map<string, VendorMemory[]> = new Map();
  private cacheDirty: boolean = true;

  constructor(config?: any) {
    // Support both old SQLite path parameter and new config object
    if (typeof config === 'string') {
      // Legacy: treat as database name, use default config
      this.db = new MemoryDatabase();
    } else {
      this.db = new MemoryDatabase(config);
    }
    // Load memories asynchronously
    this.loadMemories().catch(error => {
      console.error('Error loading memories:', error);
    });
  }

  private async loadMemories(): Promise<void> {
    // Wait for DB initialization (or fallback) to complete if present
    if ((this.db as any).ready) {
      try { await (this.db as any).ready; } catch (e) { /* ready may resolve via fallback */ }
    }
    const conn = this.db.getConnection();
    
    // Load vendor memories
    const vendorRows = await conn.query(`
      SELECT vendor, pattern_type, pattern_data, confidence, created_at, last_used, usage_count, success_count
      FROM vendor_memories
      ORDER BY vendor, pattern_type
    `);

    this.vendorMemoriesCache.clear();
    for (const row of vendorRows) {
      if (!this.vendorMemoriesCache.has(row.vendor)) {
        this.vendorMemoriesCache.set(row.vendor, []);
      }
      this.vendorMemoriesCache.get(row.vendor)!.push({
        pattern: typeof row.pattern_data === 'string' ? JSON.parse(row.pattern_data) : row.pattern_data,
        confidence: parseFloat(row.confidence),
        created_at: row.created_at,
        last_used: row.last_used,
        usage_count: parseInt(row.usage_count) || 0,
        success_count: parseInt(row.success_count) || 0
      });
    }
    
    this.cacheDirty = false;
  }

  async addVendorMemory(vendor: string, pattern: MemoryPattern, confidence: number = 0.5): Promise<void> {
    const conn = this.db.getConnection();
    const now = new Date().toISOString();

    // Check if pattern exists
    const existing = await conn.query(`
      SELECT id FROM vendor_memories 
      WHERE vendor = ? AND pattern_type = ?
    `, [vendor, pattern.type]);

    if (existing && existing.length > 0) {
      // Update existing
      await conn.execute(`
        UPDATE vendor_memories 
        SET confidence = LEAST(0.95, confidence + 0.1),
            last_used = ?,
            pattern_data = ?
        WHERE id = ?
      `, [now, JSON.stringify(pattern), existing[0].id]);
    } else {
      // Insert new
      await conn.execute(`
        INSERT INTO vendor_memories 
        (vendor, pattern_type, pattern_data, confidence, created_at, last_used, usage_count, success_count)
        VALUES (?, ?, ?, ?, ?, ?, 0, 0)
      `, [vendor, pattern.type, JSON.stringify(pattern), confidence, now, now]);
    }

    this.cacheDirty = true;
    await this.loadMemories();
  }

  async addCorrectionMemory(correction: CorrectionPattern, confidence: number = 0.5): Promise<void> {
    const conn = this.db.getConnection();
    const now = new Date().toISOString();

    await conn.execute(`
      INSERT INTO correction_memories 
      (correction_type, correction_data, vendor, confidence, created_at, last_used, usage_count, success_count)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0)
    `, [
      correction.type,
      JSON.stringify(correction),
      correction.vendor || null,
      confidence,
      now,
      now
    ]);
  }

  async addResolutionMemory(resolution: ResolutionData): Promise<void> {
    const conn = this.db.getConnection();
    const now = new Date().toISOString();

    await conn.execute(`
      INSERT INTO resolution_memories 
      (vendor, issue_type, resolution_data, timestamp)
      VALUES (?, ?, ?, ?)
    `, [
      resolution.vendor || null,
      resolution.issue_type || null,
      JSON.stringify(resolution),
      now
    ]);
  }

  async recallVendorMemories(vendor: string, minConfidence: number = 0.3): Promise<VendorMemory[]> {
    if (this.cacheDirty) {
      await this.loadMemories();
    }

    const memories = this.vendorMemoriesCache.get(vendor) || [];
    const currentTime = new Date();
    const filtered: VendorMemory[] = [];

    for (const mem of memories) {
      // Apply confidence decay
      const lastUsed = new Date(mem.last_used);
      const daysOld = Math.floor((currentTime.getTime() - lastUsed.getTime()) / (1000 * 60 * 60 * 24));
      const decayedConfidence = Math.max(0.1, mem.confidence - (daysOld * 0.01));

      if (decayedConfidence >= minConfidence) {
        filtered.push({
          ...mem,
          confidence: decayedConfidence
        });
      }
    }

    // Sort by confidence descending
    filtered.sort((a, b) => b.confidence - a.confidence);
    return filtered;
  }

  async recallCorrectionMemories(invoiceContext: { vendor: string; issues: string[] }, minConfidence: number = 0.3): Promise<CorrectionMemory[]> {
    const conn = this.db.getConnection();
    const rows = await conn.query(`
      SELECT id, correction_type, correction_data, vendor, confidence, created_at, last_used, usage_count, success_count
      FROM correction_memories
      WHERE confidence >= ?
      ORDER BY confidence DESC
    `, [minConfidence]);

    const relevant: CorrectionMemory[] = [];
    for (const row of rows) {
      const correction = typeof row.correction_data === 'string' 
        ? JSON.parse(row.correction_data) 
        : row.correction_data as CorrectionPattern;
      let matches = false;

      // Check vendor match
      if (correction.vendor && correction.vendor === invoiceContext.vendor) {
        matches = true;
      }

      // Check issue type match
      if (correction.type) {
        const issues = invoiceContext.issues || [];
        if (issues.some(issue => issue.includes(correction.type))) {
          matches = true;
        }
      }

      if (matches) {
        relevant.push({
          correction: correction,
          confidence: parseFloat(row.confidence),
          created_at: row.created_at,
          last_used: row.last_used,
          usage_count: parseInt(row.usage_count) || 0,
          success_count: parseInt(row.success_count) || 0
        });
      }
    }

    return relevant;
  }

  async recallResolutionMemories(vendor: string, issueType: string): Promise<ResolutionMemory[]> {
    const conn = this.db.getConnection();
    const rows = await conn.query(`
      SELECT resolution_data, timestamp
      FROM resolution_memories
      WHERE vendor = ? AND issue_type = ?
      ORDER BY timestamp DESC
    `, [vendor, issueType]);

    return rows.map(row => ({
      resolution: typeof row.resolution_data === 'string' 
        ? JSON.parse(row.resolution_data) 
        : row.resolution_data as ResolutionData,
      timestamp: row.timestamp
    }));
  }

  async reinforceMemory(memoryType: 'vendor' | 'correction', identifier: string, success: boolean): Promise<void> {
    const conn = this.db.getConnection();
    const now = new Date().toISOString();

    if (memoryType === 'vendor') {
      const [vendor, patternType] = identifier.split(':', 2);
      await conn.execute(`
        UPDATE vendor_memories 
        SET usage_count = usage_count + 1,
            success_count = CASE WHEN ? THEN success_count + 1 ELSE success_count END,
            confidence = CASE 
              WHEN ? THEN LEAST(0.95, confidence + 0.05)
              ELSE GREATEST(0.1, confidence - 0.1)
            END,
            last_used = ?
        WHERE vendor = ? AND pattern_type = ?
      `, [success, success, now, vendor, patternType]);
    } else if (memoryType === 'correction') {
      const idx = parseInt(identifier);
      const current = await conn.query(`
        SELECT confidence, success_count FROM correction_memories
        WHERE id = ?
      `, [idx]);

      if (current && current.length > 0) {
        const currentConfidence = parseFloat(current[0].confidence);
        const currentSuccessCount = parseInt(current[0].success_count) || 0;
        const newConfidence = success 
          ? Math.min(0.95, currentConfidence + 0.05)
          : Math.max(0.1, currentConfidence - 0.1);
        const newSuccessCount = success ? currentSuccessCount + 1 : currentSuccessCount;

        await conn.execute(`
          UPDATE correction_memories 
          SET usage_count = usage_count + 1,
              success_count = ?,
              confidence = ?,
              last_used = ?
          WHERE id = ?
        `, [newSuccessCount, newConfidence, now, idx]);
      }
    }

    this.cacheDirty = true;
  }

  async getAllVendorMemories(): Promise<Map<string, VendorMemory[]>> {
    if (this.cacheDirty) {
      await this.loadMemories();
    }
    return new Map(this.vendorMemoriesCache);
  }

  async getAllCorrectionMemories(): Promise<CorrectionMemory[]> {
    const conn = this.db.getConnection();
    const rows = await conn.query(`
      SELECT id, correction_type, correction_data, vendor, confidence, created_at, last_used, usage_count, success_count
      FROM correction_memories
      ORDER BY id
    `);

    return rows.map(row => ({
      correction: typeof row.correction_data === 'string' 
        ? JSON.parse(row.correction_data) 
        : row.correction_data as CorrectionPattern,
      confidence: parseFloat(row.confidence),
      created_at: row.created_at,
      last_used: row.last_used,
      usage_count: parseInt(row.usage_count) || 0,
      success_count: parseInt(row.success_count) || 0
    }));
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}
