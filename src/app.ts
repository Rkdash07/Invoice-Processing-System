/**
 * Express web application for invoice processing
 * TypeScript/Node.js version
 */
import express, { Request, Response } from 'express';
import cors from 'cors';
import * as path from 'path';
import { MemorySystem } from './memorySystem';
import { EnhancedInvoiceProcessor } from './enhancedProcessor';
import {
  loadInvoices,
  loadPurchaseOrders,
  loadDeliveryNotes
} from './dataLoader';
import { Invoice, PurchaseOrder, DeliveryNote } from './types';

const app = express();
app.use(cors());
app.use(express.json());

// Serve static files from templates
app.use(express.static(path.join(__dirname, '../templates')));

// Serve index.html at root
app.get('/', (req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, '../templates/index.html'));
});

// Initialize system with real data
const DATA_DIR = path.join(__dirname, '../data');
const memory = new MemorySystem();
let purchaseOrders: any[] = [];
let deliveryNotes: any[] = [];

try {
  purchaseOrders = loadPurchaseOrders(path.join(DATA_DIR, 'purchase_orders.json'));
  deliveryNotes = loadDeliveryNotes(path.join(DATA_DIR, 'delivery_notes.json'));
} catch (error) {
  console.error('Error loading reference data:', error);
}

const processor = new EnhancedInvoiceProcessor(memory, purchaseOrders, deliveryNotes);

// API Routes
app.get('/api/invoices', (req: Request, res: Response) => {
  try {
    const invoices = loadInvoices(path.join(DATA_DIR, 'invoices_extracted.json'));
    const displayInvoices = invoices.map(inv => ({
      invoiceId: inv.invoiceId,
      vendor: inv.vendor,
      invoiceNumber: inv.fields?.invoiceNumber,
      invoiceDate: inv.fields?.invoiceDate,
      raw: inv
    }));
    res.json(displayInvoices);
  } catch (error) {
    console.error('Error loading invoices:', error);
    res.json([]);
  }
});

app.post('/api/process', async (req: Request, res: Response) => {
  try {
    const invoiceRaw = req.body.invoice as Invoice;
    const humanCorrectionsRaw = req.body.humanCorrections;

    let humanCorrections: { corrections: Record<string, any> } | null = null;
    if (humanCorrectionsRaw) {
      if (typeof humanCorrectionsRaw === 'object' && !Array.isArray(humanCorrectionsRaw)) {
        humanCorrections = { corrections: humanCorrectionsRaw };
      } else {
        humanCorrections = { corrections: humanCorrectionsRaw };
      }
    }

    const result = await processor.processInvoice(invoiceRaw, humanCorrections || undefined);
    res.json(result);
  } catch (error) {
    console.error('Error processing invoice:', error);
    res.status(500).json({ error: 'Failed to process invoice' });
  }
});

import { Server } from 'http';

const DEFAULT_PORT = Number(process.env.PORT) || 5000;
let serverInstance: Server | null = null;

function startServer(port: number) {
  serverInstance = app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });

  serverInstance.on('error', (err: any) => {
    if (err && err.code === 'EADDRINUSE') {
      console.warn(`Port ${port} in use, attempting port ${port + 1}...`);
      setTimeout(() => startServer(port + 1), 500);
    } else {
      console.error('Server error:', err);
    }
  });
}

startServer(DEFAULT_PORT);

// Graceful shutdown
process.on('SIGINT', async () => {
  try {
    await memory.close();
  } catch (e) {
    console.warn('Error closing memory:', e);
  }
  if (serverInstance) {
    serverInstance.close(() => process.exit(0));
  } else {
    process.exit(0);
  }
});

