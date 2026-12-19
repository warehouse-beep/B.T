import type { BatchRecord, ItemCatalog } from '../types/domain';

export interface ParsedScanPayload {
  raw: string;
  batchCode?: string;
  sku?: string;
  workOrderCode?: string;
  quantity?: number;
  supplier?: string;
  expiryDate?: string;
  productionDate?: string;
  referenceNo?: string;
}

/**
 * Generates a compact, real QR payload for a batch label so scanning in
 * Receiving, Manufacturing, or Packaging auto-fills fields accurately.
 */
export function buildBatchQrPayload(batch: BatchRecord, item?: ItemCatalog): string {
  return JSON.stringify({
    v: 1,
    b: batch.batchCode,
    s: item?.sku || undefined,
    exp: batch.expiryDate || undefined,
    prd: batch.productionDate || undefined,
  });
}

/**
 * Parses scanned QR Code or Barcode strings from multiple industrial formats:
 * - JSON payloads: {"b":"BT-2026-041","s":"BST-OLV-01","q":500,"wo":"WO-8841"}
 * - Key-Value strings: BATCH:BT-2026-041;SKU:BST-OLV-01;QTY:500
 * - Plain barcodes: BT-2026-041 | WO-8841 | BST-OLV-01
 */
export function parseScanCode(rawInput: string): ParsedScanPayload {
  const raw = rawInput.trim();
  const result: ParsedScanPayload = { raw };

  if (!raw) return result;

  // 1. JSON payload
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const str = (k: string) => (typeof obj[k] === 'string' ? (obj[k] as string).trim() : undefined);
      const num = (k: string) => {
        const v = Number(obj[k]);
        return Number.isFinite(v) && v > 0 ? v : undefined;
      };

      result.batchCode = (str('b') || str('batch') || str('batchCode') || str('batch_code'))?.toUpperCase();
      result.sku = (str('s') || str('sku') || str('itemSku'))?.toUpperCase();
      result.workOrderCode = (str('wo') || str('workOrder') || str('work_order'))?.toUpperCase();
      result.quantity = num('q') ?? num('qty') ?? num('quantity');
      result.supplier = str('sup') || str('supplier');
      result.expiryDate = str('exp') || str('expiryDate');
      result.productionDate = str('prd') || str('productionDate');
      result.referenceNo = str('ref') || str('grn') || str('referenceNo');
      return result;
    } catch {
      // Fall through to key-value or plain text parsing
    }
  }

  // 2. Key-Value format (e.g. BATCH:BT-2026-041;SKU:BST-OLV-01;QTY:250)
  if (raw.includes(':') && (raw.includes(';') || raw.includes('|') || raw.includes('\n'))) {
    const parts = raw.split(/[;|\n]+/).map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      const sepIdx = part.indexOf(':');
      if (sepIdx === -1) continue;
      const key = part.slice(0, sepIdx).trim().toLowerCase();
      const val = part.slice(sepIdx + 1).trim();
      if (!val) continue;

      if (['b', 'batch', 'batchcode', 'lot'].includes(key)) result.batchCode = val.toUpperCase();
      else if (['s', 'sku', 'item'].includes(key)) result.sku = val.toUpperCase();
      else if (['wo', 'workorder', 'order'].includes(key)) result.workOrderCode = val.toUpperCase();
      else if (['q', 'qty', 'quantity'].includes(key)) {
        const parsedQty = Number(val);
        if (Number.isFinite(parsedQty) && parsedQty > 0) result.quantity = parsedQty;
      } else if (['sup', 'supplier'].includes(key)) result.supplier = val;
      else if (['exp', 'expiry'].includes(key)) result.expiryDate = val;
      else if (['prd', 'prod', 'mfg'].includes(key)) result.productionDate = val;
      else if (['ref', 'grn'].includes(key)) result.referenceNo = val;
    }
    if (result.batchCode || result.sku || result.workOrderCode) {
      return result;
    }
  }

  // 3. Plain Barcode / Text
  const upper = raw.toUpperCase();
  if (upper.startsWith('WO-') || upper.startsWith('WO/')) {
    result.workOrderCode = upper;
  } else if (upper.startsWith('BST-')) {
    result.sku = upper;
  } else {
    result.batchCode = upper;
  }

  return result;
}
