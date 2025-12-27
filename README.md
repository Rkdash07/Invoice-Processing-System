# Memory-Driven Invoice Processing System

A learning system that stores and applies reusable insights from past invoice corrections to improve automation rates over time.

**TypeScript/Node.js with MySQL and PostgreSQL support**

## Features

- Memory-driven learning from human corrections
- Support for MySQL and PostgreSQL databases
- Automatic pattern recognition and application
- PO matching and delivery note validation
- Duplicate detection
- Full audit trail

## Prerequisites

- Node.js 18+ and npm
- MySQL 8+ or PostgreSQL 12+ database

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Database

Create a `.env` file in the project root (or use environment variables):

```env
# Database Type: 'mysql' or 'postgresql'
DB_TYPE=postgresql

# Database Connection
DB_HOST=localhost
DB_PORT=5432
DB_NAME=invoice_processing
DB_USER=postgres
DB_PASSWORD=your_password

# Optional
DB_SSL=false
DB_CONNECTION_LIMIT=10
```

For MySQL:
```env
DB_TYPE=mysql
DB_PORT=3306
DB_USER=root
```

### 3. Create Database

**PostgreSQL:**
```sql
CREATE DATABASE invoice_processing;
```

**MySQL:**
```sql
CREATE DATABASE invoice_processing;
```

The application will automatically create the required tables on first run.

### 4. Build and Run

```bash
# Build TypeScript
npm run build

# Run application
npm start

# Or run in development mode (auto-reload)
npm run dev

# Run demo
npm run demo
```

Then open: **http://localhost:5000**

## Project Structure

```
Flowbitai_assignment/
├── data/                    # JSON data files
│   ├── invoices_extracted.json
│   ├── purchase_orders.json
│   ├── delivery_notes.json
│   └── human_corrections.json
│
├── src/                     # TypeScript source
│   ├── types.ts             # Type definitions
│   ├── dbConfig.ts          # Database configuration
│   ├── database.ts          # Database connection (MySQL/PostgreSQL)
│   ├── memorySystem.ts      # Memory storage and retrieval
│   ├── enhancedProcessor.ts # Invoice processing pipeline
│   ├── dataLoader.ts        # Data loading utilities
│   ├── app.ts               # Express web server
│   └── runRealDemo.ts       # Demo script
│
├── templates/               # HTML templates
│   └── index.html
│
├── package.json
├── tsconfig.json
└── README.md
```

## API Endpoints

### GET /api/invoices
Returns list of all invoices.

### POST /api/process
Process an invoice with optional human corrections.

**Request:**
```json
{
  "invoice": {
    "invoiceId": "INV-A-001",
    "vendor": "Supplier GmbH",
    "fields": { ... }
  },
  "humanCorrections": {
    "corrections": {
      "serviceDate": "2024-01-15",
      "currency": "EUR"
    }
  }
}
```

**Response:**
```json
{
  "normalizedInvoice": { ... },
  "proposedCorrections": [ ... ],
  "requiresHumanReview": false,
  "confidenceScore": 0.85,
  "reasoning": "...",
  "memoryUpdates": [ ... ],
  "auditTrail": [ ... ],
  "decision": { ... },
  "poMatch": { ... },
  "dnValidation": { ... }
}
```

## How It Works

1. **Recall**: System retrieves relevant memories based on vendor and invoice context
2. **Apply**: Memories are used to normalize data and suggest corrections
3. **Match**: Purchase orders and delivery notes are matched and validated
4. **Decide**: System determines action (auto-accept, auto-correct, or escalate)
5. **Learn**: Human corrections are stored as new memories for future use

## Memory Types

- **Vendor Memories**: Vendor-specific patterns (field mappings, currency, etc.)
- **Correction Memories**: Reusable correction patterns (tax recomputation, SKU mapping, etc.)
- **Resolution Memories**: Historical resolution data

## Database Schema

The system creates three main tables:

- `vendor_memories`: Vendor-specific patterns
- `correction_memories`: Correction patterns
- `resolution_memories`: Resolution history

All tables include confidence scores, usage counts, and timestamps for learning over time.

## Development

```bash
# Development mode with auto-reload
npm run dev

# Build for production
npm run build

# Run demo
npm run demo
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DB_TYPE` | Database type: `mysql` or `postgresql` | `postgresql` |
| `DB_HOST` | Database host | `localhost` |
| `DB_PORT` | Database port | `5432` (PostgreSQL) or `3306` (MySQL) |
| `DB_NAME` | Database name | `invoice_processing` |
| `DB_USER` | Database user | `postgres` |
| `DB_PASSWORD` | Database password | (empty) |
| `DB_SSL` | Enable SSL | `false` |
| `DB_CONNECTION_LIMIT` | Connection pool size | `10` |
| `PORT` | Web server port | `5000` |

## License

ISC
