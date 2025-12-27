/**
 * Demo script using real invoice data
 * TypeScript/Node.js version
 */
import { MemorySystem } from './memorySystem';
import { EnhancedInvoiceProcessor } from './enhancedProcessor';
import {
  loadInvoices,
  loadPurchaseOrders,
  loadDeliveryNotes,
  loadHumanCorrections
} from './dataLoader';
import { ProcessingResult } from './types';
import * as path from 'path';
import * as fs from 'fs';

function printResult(result: ProcessingResult, invoiceId: string): void {
  console.log(`\n${'='.repeat(70)}`);
  console.log(`INVOICE: ${invoiceId}`);
  console.log('='.repeat(70));
  console.log(`Requires Review: ${result.requiresHumanReview}`);
  console.log(`Confidence Score: ${result.confidenceScore.toFixed(2)}`);
  console.log(`\nReasoning: ${result.reasoning}`);

  if (result.proposedCorrections.length > 0) {
    console.log(`\nProposed Corrections (${result.proposedCorrections.length}):`);
    result.proposedCorrections.forEach((correction, i) => {
      console.log(`  ${i + 1}. ${correction}`);
    });
  }

  if (result.poMatch && result.poMatch.matched && result.poMatch.po) {
    console.log(`\nPO Match: ${result.poMatch.po.poNumber} (method: ${result.poMatch.method}, confidence: ${result.poMatch.confidence.toFixed(2)})`);
  }

  if (result.dnValidation && result.dnValidation.mismatch) {
    console.log(`\nDN Validation: Quantity mismatch - Invoice: ${result.dnValidation.invoice_qty}, DN: ${result.dnValidation.dn_qty}`);
  }

  if (result.memoryUpdates.length > 0) {
    console.log(`\nMemory Updates (${result.memoryUpdates.length}):`);
    result.memoryUpdates.forEach(update => {
      console.log(`  - ${update}`);
    });
  }

  console.log(`\nDecision: ${result.decision.action} - ${result.decision.reason}`);

  if (result.auditTrail.length > 0) {
    console.log(`\nAudit Trail:`);
    result.auditTrail.slice(-5).forEach(step => {
      console.log(`  [${step.step}] ${step.details}`);
    });
  }
}

async function runDemo(): Promise<void> {
  console.log('='.repeat(70));
  console.log('MEMORY-DRIVEN INVOICE PROCESSING DEMO - REAL DATASET');
  console.log('='.repeat(70));

  // Load data
  const DATA_DIR = path.join(__dirname, '../data');
  console.log('\nLoading data files...');
  const invoices = loadInvoices(path.join(DATA_DIR, 'invoices_extracted.json'));
  const purchaseOrders = loadPurchaseOrders(path.join(DATA_DIR, 'purchase_orders.json'));
  const deliveryNotes = loadDeliveryNotes(path.join(DATA_DIR, 'delivery_notes.json'));
  const humanCorrectionsData = loadHumanCorrections(path.join(DATA_DIR, 'human_corrections.json'));

  console.log(`  - ${invoices.length} invoices`);
  console.log(`  - ${purchaseOrders.length} purchase orders`);
  console.log(`  - ${deliveryNotes.length} delivery notes`);
  console.log(`  - ${Object.keys(humanCorrectionsData).length} human corrections`);

  // Initialize system
  const memory = new MemorySystem();
  const processor = new EnhancedInvoiceProcessor(memory, purchaseOrders, deliveryNotes);

  // Process invoices in sequence
  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 1: Initial Processing (No Memory)');
  console.log('='.repeat(70));

  // Invoice 1: INV-A-001
  console.log('\n--- Invoice INV-A-001 (Supplier GmbH) ---');
  const inv1 = invoices.find(inv => inv.invoiceId === 'INV-A-001')!;
  const corrections1 = humanCorrectionsData['INV-A-001'];
  const result1 = await processor.processInvoice(inv1, corrections1);
  printResult(result1, 'INV-A-001');

  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 2: Learning from Human Corrections');
  console.log('='.repeat(70));
  console.log('Human provided corrections for INV-A-001:');
  if (corrections1) {
    console.log(JSON.stringify(corrections1.corrections, null, 2));
  }

  // Invoice 2: INV-A-002
  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 3: Processing with Memory (INV-A-002)');
  console.log('='.repeat(70));
  console.log('\n--- Invoice INV-A-002 (Supplier GmbH) ---');
  const inv2 = invoices.find(inv => inv.invoiceId === 'INV-A-002')!;
  const result2 = await processor.processInvoice(inv2);
  printResult(result2, 'INV-A-002');

  // Invoice 3: INV-A-003
  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 4: PO Matching (INV-A-003)');
  console.log('='.repeat(70));
  console.log('\n--- Invoice INV-A-003 (Supplier GmbH) ---');
  const inv3 = invoices.find(inv => inv.invoiceId === 'INV-A-003')!;
  const corrections3 = humanCorrectionsData['INV-A-003'];
  const result3 = await processor.processInvoice(inv3, corrections3);
  printResult(result3, 'INV-A-003');

  // Invoice 4: INV-A-004
  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 5: Duplicate Detection (INV-A-004)');
  console.log('='.repeat(70));
  console.log('\n--- Invoice INV-A-004 (Supplier GmbH - Duplicate) ---');
  const inv4 = invoices.find(inv => inv.invoiceId === 'INV-A-004')!;
  const result4 = await processor.processInvoice(inv4);
  printResult(result4, 'INV-A-004');

  // Parts AG invoices
  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 6: Parts AG - VAT Included Case (INV-B-001)');
  console.log('='.repeat(70));
  console.log('\n--- Invoice INV-B-001 (Parts AG) ---');
  const invB1 = invoices.find(inv => inv.invoiceId === 'INV-B-001')!;
  const correctionsB1 = humanCorrectionsData['INV-B-001'];
  const resultB1 = await processor.processInvoice(invB1, correctionsB1);
  printResult(resultB1, 'INV-B-001');

  console.log('\n\n' + '='.repeat(70));
  console.log('PHASE 7: Parts AG - After Learning (INV-B-002)');
  console.log('='.repeat(70));
  console.log('\n--- Invoice INV-B-002 (Parts AG) ---');
  const invB2 = invoices.find(inv => inv.invoiceId === 'INV-B-002')!;
  const resultB2 = await processor.processInvoice(invB2);
  printResult(resultB2, 'INV-B-002');

  // Show final memory state
  console.log('\n\n' + '='.repeat(70));
  console.log('FINAL MEMORY STATE');
  console.log('='.repeat(70));
  console.log('\nVendor Memories:');
  const vendorMemories = await memory.getAllVendorMemories();
  for (const [vendor, memories] of vendorMemories.entries()) {
    console.log(`\n  ${vendor}:`);
    memories.forEach(mem => {
      console.log(`    - ${mem.pattern.type}: confidence=${mem.confidence.toFixed(2)}, uses=${mem.usage_count}, successes=${mem.success_count}`);
    });
  }

  console.log('\n\nCorrection Memories:');
  const correctionMemories = await memory.getAllCorrectionMemories();
  correctionMemories.forEach((mem, idx) => {
    console.log(`  ${idx}. ${mem.correction.type}: confidence=${mem.confidence.toFixed(2)}, uses=${mem.usage_count}, successes=${mem.success_count}`);
  });

  console.log('\n\n' + '='.repeat(70));
  console.log('DEMO COMPLETE');
  console.log('='.repeat(70));
  console.log('\nYou can review the learned memories in the database.');

  await memory.close();
}

if (require.main === module) {
  runDemo().catch(error => {
    console.error('Demo error:', error);
    process.exit(1);
  });
}


