/**
 * Enhanced Invoice Processing Pipeline with Memory-Driven Learning
 * Works with the new nested invoice structure and reference data
 */
import { MemorySystem } from './memorySystem';
import {
  Invoice, PurchaseOrder, DeliveryNote, NormalizedInvoice,
  ProcessingResult, AuditStep, Decision, POMatch, DNValidation,
  VendorMemory, CorrectionMemory
} from './types';
import {
  normalizeInvoiceForProcessing, findMatchingPO, findDeliveryNoteForPO,
  getPOByVendorAndItem, parseDate
} from './dataLoader';

export class EnhancedInvoiceProcessor {
  private memory: MemorySystem;
  private purchaseOrders: PurchaseOrder[];
  private deliveryNotes: DeliveryNote[];
  private processedInvoices: Map<string, { invoiceId: string; vendor: string; date: string; timestamp: string }> = new Map();

  constructor(
    memorySystem: MemorySystem,
    purchaseOrders: PurchaseOrder[] = [],
    deliveryNotes: DeliveryNote[] = []
  ) {
    this.memory = memorySystem;
    this.purchaseOrders = purchaseOrders;
    this.deliveryNotes = deliveryNotes;
  }

  async processInvoice(
    invoiceRaw: Invoice,
    humanCorrections?: { corrections: Record<string, any> } | null
  ): Promise<ProcessingResult> {
    const auditTrail: AuditStep[] = [];

    // Normalize invoice structure
    const invoice = normalizeInvoiceForProcessing(invoiceRaw);

    // Step 1: Recall - Retrieve relevant memories
    const vendor = invoice.vendor || '';
    const recalledMemories = await this.recall(invoice, auditTrail);

    // Step 2: Apply - Use memories to normalize and suggest corrections
    const { normalized, corrections, reasoning } = this.applyMemories(
      invoice,
      recalledMemories,
      auditTrail
    );

    // Step 3: PO Matching and DN Validation
    const poMatchResult = this.matchPurchaseOrder(normalized, auditTrail);
    if (poMatchResult.matched && poMatchResult.po) {
      corrections.push(`PO Match: ${poMatchResult.po.poNumber} (confidence: ${poMatchResult.confidence.toFixed(2)})`);
      normalized.poNumber = poMatchResult.po.poNumber;
    }

    // Step 4: Delivery Note Quantity Validation
    const dnValidation = this.validateDeliveryNoteQuantities(normalized, auditTrail);
    if (dnValidation.mismatch) {
      corrections.push(`Quantity mismatch with DN: invoice=${dnValidation.invoice_qty}, DN=${dnValidation.dn_qty}`);
    }

    // Step 5: Decide - Determine action
    let { decision, confidence, requiresReview } = this.decide(
      normalized,
      corrections,
      recalledMemories,
      auditTrail
    );

    // Step 6: Check for duplicates
    const duplicateInfo = this.checkDuplicates(normalized);
    if (duplicateInfo.isDuplicate) {
      requiresReview = true;
    }

    // Step 7: Learn - Update memories
    let memoryUpdates: string[] = [];
    if (humanCorrections && humanCorrections.corrections) {
      memoryUpdates = await this.learn(invoice, humanCorrections.corrections, auditTrail);
    } else if (decision.action === 'auto_correct') {
      await this.learnFromAutoCorrection(invoice, corrections, auditTrail);
    }

    // Store processed invoice
    const invoiceNumber = invoice.invoiceNumber || '';
    if (invoiceNumber) {
      this.processedInvoices.set(invoiceNumber, {
        invoiceId: invoice.invoiceId || '',
        vendor: vendor,
        date: invoice.invoiceDate || '',
        timestamp: new Date().toISOString()
      });
    }

    return {
      normalizedInvoice: normalized,
      proposedCorrections: corrections,
      requiresHumanReview: requiresReview,
      reasoning: reasoning + (duplicateInfo.isDuplicate ? ` | Duplicate detected: ${duplicateInfo.reason}` : ''),
      confidenceScore: confidence,
      memoryUpdates: memoryUpdates,
      auditTrail: auditTrail,
      decision: decision,
      poMatch: poMatchResult.matched ? poMatchResult : null,
      dnValidation: dnValidation
    };
  }

  private async recall(invoice: NormalizedInvoice, auditTrail: AuditStep[]): Promise<{
    vendorMemories: VendorMemory[];
    correctionMemories: CorrectionMemory[];
  }> {
    const vendor = invoice.vendor || '';
    const vendorMemories = await this.memory.recallVendorMemories(vendor);
    const correctionMemories = await this.memory.recallCorrectionMemories({
      vendor: vendor,
      issues: this.detectIssues(invoice)
    });

    auditTrail.push({
      step: 'recall',
      timestamp: new Date().toISOString(),
      details: `Recalled ${vendorMemories.length} vendor memories, ${correctionMemories.length} correction memories`
    });

    return { vendorMemories, correctionMemories };
  }

  private applyMemories(
    invoice: NormalizedInvoice,
    memories: { vendorMemories: VendorMemory[]; correctionMemories: CorrectionMemory[] },
    auditTrail: AuditStep[]
  ): { normalized: NormalizedInvoice; corrections: string[]; reasoning: string } {
    const normalized = { ...invoice };
    const corrections: string[] = [];
    const reasoningParts: string[] = [];

    // Apply vendor memories
    for (const mem of memories.vendorMemories) {
      const pattern = mem.pattern;
      const patternType = pattern.type;
      const confidence = mem.confidence;

      if (patternType === 'field_mapping') {
        const sourceField = pattern.source_field as string;
        const targetField = pattern.target_field as string;

        if (sourceField && invoice.rawText && invoice.rawText.includes(sourceField)) {
          if (sourceField === 'Leistungsdatum' && invoice.rawText.includes('Leistungsdatum:')) {
            const match = invoice.rawText.match(/Leistungsdatum:\s*(\d{2}\.\d{2}\.\d{4})/);
            if (match) {
              const dateStr = match[1];
              const dateObj = parseDate(dateStr);
              if (dateObj) {
                (normalized as any)[targetField] = dateObj.toISOString().split('T')[0];
                corrections.push(`Mapped '${sourceField}' -> '${targetField}': ${(normalized as any)[targetField]} (confidence: ${confidence.toFixed(2)})`);
                reasoningParts.push(`Vendor pattern: ${sourceField} maps to ${targetField}`);
              }
            }
          }
        }
      } else if (patternType === 'currency_detection') {
        const currency = pattern.currency as string;
        if (!normalized.currency && currency && invoice.rawText) {
          if (invoice.rawText.includes(currency) || invoice.rawText.includes('Currency:')) {
            normalized.currency = currency;
            corrections.push(`Detected currency: ${currency} (confidence: ${confidence.toFixed(2)})`);
            reasoningParts.push(`Currency pattern detected: ${currency}`);
          }
        }
      } else if (patternType === 'skonto_pattern') {
        const skonto = pattern.skonto as string;
        if (skonto && invoice.rawText && invoice.rawText.includes(skonto) && !(normalized as any).discountTerms) {
          (normalized as any).discountTerms = `${skonto} Skonto within 10 days`;
          corrections.push(`Applied skonto pattern: ${skonto} (confidence: ${confidence.toFixed(2)})`);
          reasoningParts.push(`Skonto pattern: ${skonto}`);
        }
      }
    }

    // Apply correction memories
    for (const mem of memories.correctionMemories) {
      const correction = mem.correction;
      const correctionType = correction.type;
      const confidence = mem.confidence;

      if (correctionType === 'tax_recomputation') {
        if (invoice.rawText && (
          invoice.rawText.includes('MwSt. inkl') ||
          invoice.rawText.includes('Prices incl. VAT') ||
          invoice.rawText.includes('VAT already included')
        )) {
          const gross = normalized.grossTotal || 0;
          if (gross > 0) {
            const net = gross / 1.19;
            const tax = gross - net;
            normalized.netTotal = Math.round(net * 100) / 100;
            normalized.taxTotal = Math.round(tax * 100) / 100;
            corrections.push(`Recomputed tax: net=${normalized.netTotal}, tax=${normalized.taxTotal} (confidence: ${confidence.toFixed(2)})`);
            reasoningParts.push('Correction pattern: VAT included -> recompute tax');
          }
        }
      } else if (correctionType === 'sku_mapping') {
        const lineItems = normalized.lineItems || [];
        const sku = correction.sku as string;
        const patternText = correction.pattern as string;

        for (const item of lineItems) {
          const description = item.description || '';
          if (patternText && description.toLowerCase().includes(patternText.toLowerCase()) && !item.sku) {
            item.sku = sku;
            corrections.push(`Mapped description '${description}' to SKU: ${sku} (confidence: ${confidence.toFixed(2)})`);
            reasoningParts.push(`SKU mapping pattern: '${patternText}' -> ${sku}`);
          }
        }
      }
    }

    const reasoning = reasoningParts.length > 0 ? reasoningParts.join(' | ') : 'No memory patterns applied';

    auditTrail.push({
      step: 'apply',
      timestamp: new Date().toISOString(),
      details: `Applied ${corrections.length} corrections`
    });

    return { normalized, corrections, reasoning };
  }

  private matchPurchaseOrder(invoice: NormalizedInvoice, auditTrail: AuditStep[]): POMatch {
    const poNumber = invoice.poNumber;
    const vendor = invoice.vendor || '';
    const lineItems = invoice.lineItems || [];

    // If PO number already exists, validate it
    if (poNumber) {
      const po = findMatchingPO(poNumber, vendor, lineItems, this.purchaseOrders);
      if (po) {
        auditTrail.push({
          step: 'po_match',
          timestamp: new Date().toISOString(),
          details: `Validated existing PO: ${poNumber}`
        });
        return {
          matched: true,
          po: po,
          confidence: 0.9,
          method: 'existing_po'
        };
      }
    }

    // Try to find PO by vendor and item
    if (!poNumber && lineItems.length > 0) {
      const firstItem = lineItems[0];
      const sku = firstItem.sku;
      const invoiceDate = invoice.invoiceDate;

      if (sku && invoiceDate) {
        const po = getPOByVendorAndItem(vendor, sku, invoiceDate, this.purchaseOrders, 30);
        if (po) {
          auditTrail.push({
            step: 'po_match',
            timestamp: new Date().toISOString(),
            details: `Found matching PO by vendor+item: ${po.poNumber}`
          });
          return {
            matched: true,
            po: po,
            confidence: 0.85,
            method: 'vendor_item_match'
          };
        }
      }
    }

    auditTrail.push({
      step: 'po_match',
      timestamp: new Date().toISOString(),
      details: 'No PO match found'
    });

    return { matched: false, po: null, confidence: 0.0, method: null };
  }

  private validateDeliveryNoteQuantities(invoice: NormalizedInvoice, auditTrail: AuditStep[]): DNValidation {
    const poNumber = invoice.poNumber;
    if (!poNumber) {
      return { mismatch: false, invoice_qty: null, dn_qty: null };
    }

    const dn = findDeliveryNoteForPO(poNumber, this.deliveryNotes);
    if (!dn) {
      return { mismatch: false, invoice_qty: null, dn_qty: null };
    }

    const invoiceItems = invoice.lineItems || [];
    const dnItems = dn.lineItems || [];

    for (const invItem of invoiceItems) {
      const invSku = invItem.sku;
      const invQty = invItem.qty || 0;

      for (const dnItem of dnItems) {
        if (dnItem.sku === invSku) {
          const dnQty = dnItem.qtyDelivered || 0;
          if (invQty !== dnQty) {
            auditTrail.push({
              step: 'dn_validation',
              timestamp: new Date().toISOString(),
              details: `Quantity mismatch for ${invSku}: invoice=${invQty}, DN=${dnQty}`
            });
            return {
              mismatch: true,
              invoice_qty: invQty,
              dn_qty: dnQty,
              sku: invSku || undefined
            };
          }
        }
      }
    }

    return { mismatch: false, invoice_qty: null, dn_qty: null };
  }

  private decide(
    normalized: NormalizedInvoice,
    corrections: string[],
    memories: { vendorMemories: VendorMemory[]; correctionMemories: CorrectionMemory[] },
    auditTrail: AuditStep[]
  ): { decision: Decision; confidence: number; requiresReview: boolean } {
    let decision: Decision = { action: 'escalate', reason: 'Default: requires review' };
    let confidence = 0.5;
    let requiresReview = true;

    // Start with extraction confidence
    const extractionConfidence = normalized.confidence || 0.5;
    confidence = extractionConfidence;

    // Calculate confidence based on memories
    if (memories.vendorMemories.length > 0) {
      const avgVendorConfidence = memories.vendorMemories.reduce((sum, m) => sum + m.confidence, 0) / memories.vendorMemories.length;
      confidence = Math.max(confidence, avgVendorConfidence * 0.8 + extractionConfidence * 0.2);
    }

    if (memories.correctionMemories.length > 0) {
      const avgCorrectionConfidence = memories.correctionMemories.reduce((sum, m) => sum + m.confidence, 0) / memories.correctionMemories.length;
      confidence = Math.max(confidence, avgCorrectionConfidence * 0.8 + extractionConfidence * 0.2);
    }

    // Decision logic
    if (corrections.length === 0) {
      decision = { action: 'auto_accept', reason: 'No issues detected' };
      requiresReview = confidence < 0.7;
    } else if (corrections.length > 0 && confidence >= 0.7) {
      decision = { action: 'auto_correct', reason: `High confidence (${confidence.toFixed(2)}) corrections available` };
      requiresReview = false;
    } else if (corrections.length > 0 && confidence >= 0.5) {
      decision = { action: 'suggest_correct', reason: `Medium confidence (${confidence.toFixed(2)}) corrections suggested` };
      requiresReview = true;
    } else {
      decision = { action: 'escalate', reason: `Low confidence (${confidence.toFixed(2)}) - requires human review` };
      requiresReview = true;
    }

    auditTrail.push({
      step: 'decide',
      timestamp: new Date().toISOString(),
      details: `Decision: ${decision.action}, Confidence: ${confidence.toFixed(2)}`
    });

    return { decision, confidence, requiresReview };
  }

  private async learn(
    invoice: NormalizedInvoice,
    corrections: Record<string, any>,
    auditTrail: AuditStep[]
  ): Promise<string[]> {
    const vendor = invoice.vendor || '';
    const memoryUpdates: string[] = [];

    // Learn vendor-specific patterns
    for (const [field, correctionValue] of Object.entries(corrections)) {
      if (field === 'serviceDate' && invoice.rawText && invoice.rawText.includes('Leistungsdatum')) {
        await this.memory.addVendorMemory(vendor, {
          type: 'field_mapping',
          source_field: 'Leistungsdatum',
          target_field: 'serviceDate'
        }, 0.7);
        memoryUpdates.push(`Learned vendor pattern: Leistungsdatum -> serviceDate for ${vendor}`);
      } else if (field === 'currency') {
        await this.memory.addVendorMemory(vendor, {
          type: 'currency_detection',
          currency: correctionValue
        }, 0.6);
        memoryUpdates.push(`Learned currency pattern for ${vendor}: ${correctionValue}`);
      } else if (field === 'poNumber') {
        await this.memory.addVendorMemory(vendor, {
          type: 'po_matching',
          method: 'vendor_item_match'
        }, 0.7);
        memoryUpdates.push(`Learned PO matching pattern for ${vendor}`);
      } else if (field === 'discountTerms' || field.toLowerCase().includes('skonto')) {
        if (invoice.rawText) {
          const skontoMatch = invoice.rawText.match(/(\d+)%\s*Skonto/i);
          if (skontoMatch) {
            const skontoValue = `${skontoMatch[1]}%`;
            await this.memory.addVendorMemory(vendor, {
              type: 'skonto_pattern',
              skonto: skontoValue
            }, 0.6);
            memoryUpdates.push(`Learned skonto pattern for ${vendor}: ${skontoValue}`);
          }
        }
      } else if (field.startsWith('lineItems[') && field.endsWith('.sku')) {
        const lineItems = invoice.lineItems || [];
        const description = lineItems[0]?.description || '';
        const sku = correctionValue;
        if (description) {
          await this.memory.addCorrectionMemory({
            type: 'sku_mapping',
            vendor: vendor,
            sku: sku,
            pattern: description
          }, 0.7);
          memoryUpdates.push(`Learned SKU mapping: '${description}' -> ${sku} for ${vendor}`);
        }
      }
    }

    // Learn tax recomputation pattern
    if ('taxTotal' in corrections || 'grossTotal' in corrections) {
      if (invoice.rawText && (
        invoice.rawText.includes('MwSt. inkl') ||
        invoice.rawText.includes('Prices incl. VAT') ||
        invoice.rawText.includes('VAT already included')
      )) {
        await this.memory.addCorrectionMemory({
          type: 'tax_recomputation',
          vendor: vendor
        }, 0.7);
        memoryUpdates.push(`Learned correction pattern: tax recomputation for ${vendor}`);
      }
    }

    // Learn resolution
    await this.memory.addResolutionMemory({
      vendor: vendor,
      issue_type: 'human_corrected',
      corrections: corrections
    });

    auditTrail.push({
      step: 'learn',
      timestamp: new Date().toISOString(),
      details: `Learned ${memoryUpdates.length} new patterns`
    });

    return memoryUpdates;
  }

  private async learnFromAutoCorrection(invoice: NormalizedInvoice, corrections: string[], auditTrail: AuditStep[]): Promise<void> {
    const vendor = invoice.vendor || '';

    for (const correction of corrections) {
      if (correction.includes('Mapped') && correction.includes('Leistungsdatum')) {
        await this.memory.reinforceMemory('vendor', `${vendor}:field_mapping`, true);
      } else if (correction.includes('Recomputed tax')) {
        // Find correction memory index (simplified - would need to track IDs)
        const allCorrections = await this.memory.getAllCorrectionMemories();
        for (let idx = 0; idx < allCorrections.length; idx++) {
          if (allCorrections[idx].correction.type === 'tax_recomputation') {
            await this.memory.reinforceMemory('correction', idx.toString(), true);
            break;
          }
        }
      }
    }
  }

  private detectIssues(invoice: NormalizedInvoice): string[] {
    const issues: string[] = [];

    if (!invoice.currency) {
      issues.push('missing_currency');
    }
    if (!invoice.serviceDate && invoice.rawText && invoice.rawText.includes('Leistungsdatum')) {
      issues.push('missing_service_date');
    }
    if (!invoice.poNumber) {
      issues.push('missing_po');
    }
    if (invoice.rawText && (
      invoice.rawText.includes('MwSt. inkl') ||
      invoice.rawText.includes('Prices incl. VAT')
    )) {
      issues.push('vat_included');
    }

    return issues;
  }

  private checkDuplicates(invoice: NormalizedInvoice): { isDuplicate: boolean; reason: string } {
    const invoiceNumber = invoice.invoiceNumber || '';
    const vendor = invoice.vendor || '';
    const dateStr = invoice.invoiceDate || '';

    if (!invoiceNumber) {
      return { isDuplicate: false, reason: '' };
    }

    for (const [invNum, info] of this.processedInvoices.entries()) {
      if (invNum === invoiceNumber && info.vendor === vendor) {
        try {
          const dateObj = parseDate(dateStr);
          const storedDateObj = parseDate(info.date);
          if (dateObj && storedDateObj) {
            const daysDiff = Math.abs(Math.floor((dateObj.getTime() - storedDateObj.getTime()) / (1000 * 60 * 60 * 24)));
            if (daysDiff < 7) {
              return {
                isDuplicate: true,
                reason: `Matches processed invoice ${invNum} from ${info.date}`
              };
            }
          }
        } catch (e) {
          // Ignore parse errors
        }
      }
    }

    return { isDuplicate: false, reason: '' };
  }
}

