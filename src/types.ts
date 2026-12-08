export interface LineItem {
  description: string;
  hsnSac?: string;
  quantity?: number;
  rate?: number;
  taxableAmount: number;
  gstRate: number;
  totalAmount: number;
}

export interface Invoice {
  id: string;
  fileName: string;
  fileData?: string; // base64 for preview
  mimeType?: string;
  supplierName: string;
  supplierGstin: string;
  customerName: string;
  customerGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  description: string;
  hsnSacCode: string;
  taxableValue: number;
  gstRate: number; // 0, 5, 12, 18, 28, 40
  cgst: number;
  sgst: number;
  igst: number;
  invoiceTotal: number;
  placeOfSupply: string;
  isTaxInvoice: boolean;
  currency: string;
  exchangeRate: number;
  category: string;
  lineItems: LineItem[];
  status: 'pending' | 'extracting' | 'extracted' | 'error' | 'verified';
  validationErrors: string[];
  itcStatus: 'Eligible' | 'Blocked';
  itcReason: string;
  userId?: string;
  source?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type TabType = 'dashboard' | 'invoices' | 'upload' | 'analytics' | 'export';
