/**
 * Data loading utilities for invoice processing
 * Loads invoices, purchase orders, delivery notes, and human corrections from JSON files
 */
import * as fs from 'fs';
import { Invoice, PurchaseOrder, DeliveryNote, HumanCorrection, NormalizedInvoice } from './types';

export function loadInvoices(filePath: string = 'data/invoices_extracted.json'): Invoice[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Invoice file not found: ${filePath}`);
  }
  const data = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(data) as Invoice[];
}

export function loadPurchaseOrders(filePath: string = 'data/purchase_orders.json'): PurchaseOrder[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const data = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(data) as PurchaseOrder[];
}

export function loadDeliveryNotes(filePath: string = 'data/delivery_notes.json'): DeliveryNote[] {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const data = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(data) as DeliveryNote[];
}

export function loadHumanCorrections(filePath: string = 'data/human_corrections.json'): Record<string, { corrections: Record<string, any>; finalDecision: string }> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const data = fs.readFileSync(filePath, 'utf-8');
  const correctionsList = JSON.parse(data) as HumanCorrection[];
  
  const correctionsDict: Record<string, { corrections: Record<string, any>; finalDecision: string }> = {};
  for (const correctionEntry of correctionsList) {
    const invoiceId = correctionEntry.invoiceId;
    if (invoiceId) {
      const corrections: Record<string, any> = {};
      for (const corr of correctionEntry.corrections) {
        const field = corr.field;
        const toValue = corr.to;
        if (field && toValue !== null && toValue !== undefined) {
          corrections[field] = toValue;
        }
      }
      correctionsDict[invoiceId] = {
        corrections: corrections,
        finalDecision: correctionEntry.finalDecision || 'approved'
      };
    }
  }
  return correctionsDict;
}

export function normalizeInvoiceForProcessing(invoice: Invoice): NormalizedInvoice {
  const fields = invoice.fields || {};
  return {
    invoiceId: invoice.invoiceId,
    invoiceNumber: fields.invoiceNumber,
    vendor: invoice.vendor,
    invoiceDate: fields.invoiceDate,
    serviceDate: fields.serviceDate,
    currency: fields.currency,
    poNumber: fields.poNumber,
    netTotal: fields.netTotal,
    taxRate: fields.taxRate,
    taxTotal: fields.taxTotal,
    grossTotal: fields.grossTotal,
    lineItems: fields.lineItems || [],
    confidence: invoice.confidence || 0.0,
    rawText: invoice.rawText || ''
  };
}

export function findMatchingPO(
  poNumber: string | null | undefined,
  vendor: string,
  lineItems: any[],
  purchaseOrders: PurchaseOrder[]
): PurchaseOrder | null {
  if (!poNumber) {
    return null;
  }
  
  for (const po of purchaseOrders) {
    if (po.poNumber === poNumber && po.vendor === vendor) {
      const poItems = po.lineItems || [];
      const invItems = lineItems || [];
      const poSkus = new Set(poItems.map(item => item.sku).filter(sku => sku));
      const invSkus = new Set(invItems.map(item => item.sku).filter(sku => sku));
      
      // Check if any SKU matches
      for (const sku of poSkus) {
        if (invSkus.has(sku)) {
          return po;
        }
      }
    }
  }
  return null;
}

export function findDeliveryNoteForPO(poNumber: string, deliveryNotes: DeliveryNote[]): DeliveryNote | null {
  for (const dn of deliveryNotes) {
    if (dn.poNumber === poNumber) {
      return dn;
    }
  }
  return null;
}

export function getPOByVendorAndItem(
  vendor: string,
  sku: string,
  invoiceDate: string,
  purchaseOrders: PurchaseOrder[],
  withinDays: number = 30
): PurchaseOrder | null {
  try {
    const invDate = parseDate(invoiceDate);
    if (!invDate) {
      return null;
    }

    for (const po of purchaseOrders) {
      if (po.vendor !== vendor) {
        continue;
      }

      const poDate = parseDate(po.date);
      if (!poDate) {
        continue;
      }

      const daysDiff = Math.abs(Math.floor((invDate.getTime() - poDate.getTime()) / (1000 * 60 * 60 * 24)));
      if (daysDiff > withinDays) {
        continue;
      }

      const poItems = po.lineItems || [];
      for (const item of poItems) {
        if (item.sku === sku) {
          return po;
        }
      }
    }
    return null;
  } catch (error) {
    return null;
  }
}

export function parseDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr) {
    return null;
  }

  const formats = [
    { pattern: /^(\d{2})\.(\d{2})\.(\d{4})$/, parse: (m: RegExpMatchArray) => new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1])) },
    { pattern: /^(\d{2})-(\d{2})-(\d{4})$/, parse: (m: RegExpMatchArray) => new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1])) },
    { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, parse: (m: RegExpMatchArray) => new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3])) },
    { pattern: /^(\d{2})\/(\d{2})\/(\d{4})$/, parse: (m: RegExpMatchArray) => new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1])) }
  ];

  for (const format of formats) {
    const match = dateStr.match(format.pattern);
    if (match) {
      try {
        return format.parse(match);
      } catch (e) {
        continue;
      }
    }
  }

  return null;
}

