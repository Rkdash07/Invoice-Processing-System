/**
 * TypeScript type definitions for invoice processing
 */

export interface InvoiceField {
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  serviceDate?: string | null;
  currency?: string | null;
  poNumber?: string | null;
  netTotal?: number | null;
  taxRate?: number | null;
  taxTotal?: number | null;
  grossTotal?: number | null;
  lineItems?: LineItem[];
}

export interface LineItem {
  sku?: string | null;
  description?: string | null;
  qty?: number;
  unitPrice?: number;
  qtyDelivered?: number;
}

export interface Invoice {
  invoiceId: string;
  vendor: string;
  fields: InvoiceField;
  confidence?: number;
  rawText?: string;
}

export interface PurchaseOrder {
  poNumber: string;
  vendor: string;
  date: string;
  lineItems: LineItem[];
}

export interface DeliveryNote {
  dnNumber: string;
  vendor: string;
  poNumber: string;
  date: string;
  lineItems: LineItem[];
}

export interface HumanCorrection {
  invoiceId: string;
  vendor: string;
  corrections: Correction[];
  finalDecision: string;
}

export interface Correction {
  field: string;
  from: any;
  to: any;
  reason: string;
}

export interface VendorMemory {
  pattern: MemoryPattern;
  confidence: number;
  created_at: string;
  last_used: string;
  usage_count: number;
  success_count: number;
}

export interface MemoryPattern {
  type: string;
  [key: string]: any;
}

export interface CorrectionMemory {
  correction: CorrectionPattern;
  confidence: number;
  created_at: string;
  last_used: string;
  usage_count: number;
  success_count: number;
}

export interface CorrectionPattern {
  type: string;
  vendor?: string;
  [key: string]: any;
}

export interface ResolutionMemory {
  resolution: ResolutionData;
  timestamp: string;
}

export interface ResolutionData {
  vendor?: string;
  issue_type?: string;
  corrections?: Record<string, any>;
}

export interface ProcessingResult {
  normalizedInvoice: any;
  proposedCorrections: string[];
  requiresHumanReview: boolean;
  reasoning: string;
  confidenceScore: number;
  memoryUpdates: string[];
  auditTrail: AuditStep[];
  decision: Decision;
  poMatch?: POMatch | null;
  dnValidation?: DNValidation;
}

export interface AuditStep {
  step: string;
  timestamp: string;
  details: string;
}

export interface Decision {
  action: string;
  reason: string;
}

export interface POMatch {
  matched: boolean;
  po?: PurchaseOrder | null;
  confidence: number;
  method?: string | null;
}

export interface DNValidation {
  mismatch: boolean;
  invoice_qty?: number | null;
  dn_qty?: number | null;
  sku?: string | null;
}

export interface NormalizedInvoice extends InvoiceField {
  invoiceId?: string;
  vendor?: string;
  confidence?: number;
  rawText?: string;
}



