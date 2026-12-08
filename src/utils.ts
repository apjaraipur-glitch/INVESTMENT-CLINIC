import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Invoice } from './types';

// GSTIN format validation regex (15 chars: 2 state digits, 10 PAN, 1 entity num, 1 letter, Z, 1 checksum)
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function normalizeInvoiceNumber(num?: string): string {
  if (!num) return '';
  return num.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().trim();
}

export function isDuplicateInvoice(
  candidate: { 
    invoiceNumber?: string; 
    supplierName?: string; 
    supplierGstin?: string; 
    invoiceDate?: string; 
    invoiceTotal?: number; 
    fileName?: string;
    id?: string;
  },
  existingList: Invoice[]
): { isDuplicate: boolean; reason?: string; matchedWith?: Invoice } {
  const cNumNorm = normalizeInvoiceNumber(candidate.invoiceNumber);
  const cGstin = candidate.supplierGstin?.trim().toUpperCase();
  const cSupplier = candidate.supplierName?.trim().toLowerCase();
  const cDate = candidate.invoiceDate?.trim();
  const cTotal = Number(candidate.invoiceTotal) || 0;
  const cFileName = candidate.fileName?.trim().toLowerCase();

  for (const existing of existingList) {
    if (existing.id && candidate.id && existing.id === candidate.id) continue;
    if (existing.status === 'error') continue;

    const eNumNorm = normalizeInvoiceNumber(existing.invoiceNumber);
    const eGstin = existing.supplierGstin?.trim().toUpperCase();
    const eSupplier = existing.supplierName?.trim().toLowerCase();
    const eDate = existing.invoiceDate?.trim();
    const eTotal = Number(existing.invoiceTotal) || 0;
    const eFileName = existing.fileName?.trim().toLowerCase();

    // Condition 1: Same supplier GSTIN + same Invoice Number (Statutory GST duplicate rule)
    if (cNumNorm && eNumNorm && cNumNorm === eNumNorm && cGstin && eGstin && cGstin === eGstin) {
      return { 
        isDuplicate: true, 
        matchedWith: existing, 
        reason: `Duplicate invoice #${existing.invoiceNumber} under Supplier GSTIN ${existing.supplierGstin}` 
      };
    }

    // Condition 2: Same supplier name + same Invoice Number
    if (cNumNorm && eNumNorm && cNumNorm === eNumNorm && cSupplier && eSupplier && cSupplier === eSupplier) {
      return { 
        isDuplicate: true, 
        matchedWith: existing, 
        reason: `Duplicate invoice #${existing.invoiceNumber} from supplier ${existing.supplierName}` 
      };
    }

    // Condition 3: Same Invoice Number + same Total amount + same Date
    if (cNumNorm && eNumNorm && cNumNorm === eNumNorm && Math.abs(cTotal - eTotal) < 1 && cDate && eDate && cDate === eDate) {
      return { 
        isDuplicate: true, 
        matchedWith: existing, 
        reason: `Duplicate invoice #${existing.invoiceNumber} with identical date (${existing.invoiceDate}) & total (₹${existing.invoiceTotal})` 
      };
    }

    // Condition 4: Identical file name already successfully extracted
    if (cFileName && eFileName && cFileName === eFileName) {
      return { 
        isDuplicate: true, 
        matchedWith: existing, 
        reason: `File "${existing.fileName}" has already been processed as invoice #${existing.invoiceNumber}` 
      };
    }

    // Condition 5: Same invoice number if supplier name contains common root
    if (cNumNorm && eNumNorm && cNumNorm.length >= 4 && cNumNorm === eNumNorm) {
      if (cSupplier && eSupplier && (cSupplier.includes(eSupplier) || eSupplier.includes(cSupplier))) {
        return { 
          isDuplicate: true, 
          matchedWith: existing, 
          reason: `Invoice #${existing.invoiceNumber} already recorded for ${existing.supplierName}` 
        };
      }
    }
  }

  return { isDuplicate: false };
}

export function deduplicateInvoiceList(invoices: Invoice[]): { cleanList: Invoice[]; removedCount: number } {
  const cleanList: Invoice[] = [];
  let removedCount = 0;

  for (const inv of invoices) {
    const dupCheck = isDuplicateInvoice(inv, cleanList);
    if (dupCheck.isDuplicate) {
      removedCount++;
    } else {
      cleanList.push(inv);
    }
  }
  return { cleanList, removedCount };
}

export function validateInvoice(inv: Invoice): string[] {
  const errors: string[] = [];
  if (!inv.invoiceNumber) errors.push('Missing invoice number');
  if (!inv.supplierName) errors.push('Missing supplier name');
  if (!inv.invoiceDate) errors.push('Missing invoice date');
  if (inv.supplierGstin && !GSTIN_REGEX.test(inv.supplierGstin)) {
    errors.push('Invalid Supplier GSTIN format (must be 15 chars)');
  }
  if (inv.customerGstin && !GSTIN_REGEX.test(inv.customerGstin)) {
    errors.push('Invalid Customer GSTIN format');
  }

  const calculatedTax = (inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0);
  const expectedTaxable = inv.taxableValue || 0;
  const expectedTotal = expectedTaxable + calculatedTax;
  
  if (inv.invoiceTotal && Math.abs(inv.invoiceTotal - expectedTotal) > 5) {
    errors.push(`Total mismatch: Taxable (${expectedTaxable}) + Tax (${calculatedTax}) != Total (${inv.invoiceTotal})`);
  }

  return errors;
}

export function exportToExcel(invoices: Invoice[]) {
  const exportData = invoices.map((inv, index) => ({
    'Sr No': index + 1,
    'Voucher Type': inv.isTaxInvoice ? 'Purchase Tax Invoice' : 'Bill of Supply',
    'Invoice Number': inv.invoiceNumber,
    'Invoice Date': inv.invoiceDate,
    'Supplier Name': inv.supplierName,
    'Supplier GSTIN': inv.supplierGstin,
    'Customer Name': inv.customerName,
    'Customer GSTIN': inv.customerGstin,
    'Place of Supply': inv.placeOfSupply,
    'Category': inv.category,
    'ITC Status (CGST Sec 16/17(5))': inv.itcStatus || 'Eligible',
    'ITC Reason': inv.itcReason || 'Standard business supply eligible under Section 16',
    'Currency': inv.currency || 'INR',
    'Exchange Rate': inv.exchangeRate || 1,
    'Taxable Value (INR)': (inv.taxableValue || 0) * (inv.exchangeRate || 1),
    'GST Rate (%)': inv.gstRate,
    'CGST (INR)': (inv.cgst || 0) * (inv.exchangeRate || 1),
    'SGST/UTGST (INR)': (inv.sgst || 0) * (inv.exchangeRate || 1),
    'IGST (INR)': (inv.igst || 0) * (inv.exchangeRate || 1),
    'Total Invoice Amount (INR)': (inv.invoiceTotal || 0) * (inv.exchangeRate || 1),
    'HSN/SAC Code': inv.hsnSacCode,
    'Description': inv.description,
    'Validation Status': inv.validationErrors.length === 0 ? 'Valid' : 'Errors Found',
    'Errors': inv.validationErrors.join('; '),
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'GST Invoices & ITC');
  
  // Auto-fit column widths
  const maxLenMap: { [key: string]: number } = {};
  exportData.forEach((row) => {
    Object.keys(row).forEach((key) => {
      const val = String(row[key as keyof typeof row] || '');
      maxLenMap[key] = Math.max(maxLenMap[key] || key.length, val.length);
    });
  });
  worksheet['!cols'] = Object.keys(exportData[0] || {}).map((key) => ({
    wch: Math.min(Math.max(maxLenMap[key] || 10, 10), 30),
  }));

  XLSX.writeFile(workbook, `IPT_GST_ITC_Invoices_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportToCSV(invoices: Invoice[]) {
  const exportData = invoices.map((inv) => ({
    InvoiceNo: inv.invoiceNumber,
    Date: inv.invoiceDate,
    Supplier: inv.supplierName,
    SupplierGSTIN: inv.supplierGstin,
    PlaceOfSupply: inv.placeOfSupply,
    TaxableValue: inv.taxableValue,
    GSTRate: inv.gstRate,
    TotalTax: (inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0),
    Total: inv.invoiceTotal,
    ITCStatus: inv.itcStatus || 'Eligible',
    ITCReason: inv.itcReason || '',
    Category: inv.category,
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `IPT_Invoices_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function exportToPDF(invoices: Invoice[]) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(18);
  doc.setTextColor(30, 41, 59);
  doc.text('Invoice Processing Tool (IPT) - GST & ITC Compliance Report', 14, 15);

  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated on: ${new Date().toLocaleString()} | Total Invoices: ${invoices.length}`, 14, 22);

  const totalSpend = invoices.reduce((acc, inv) => acc + (inv.invoiceTotal || 0) * (inv.exchangeRate || 1), 0);
  const eligibleITC = invoices.filter(i => (i.itcStatus || 'Eligible') === 'Eligible').reduce((acc, inv) => acc + ((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)) * (inv.exchangeRate || 1), 0);
  const blockedITC = invoices.filter(i => i.itcStatus === 'Blocked').reduce((acc, inv) => acc + ((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)) * (inv.exchangeRate || 1), 0);

  doc.text(`Total Spend: INR ${totalSpend.toLocaleString('en-IN', { maximumFractionDigits: 2 })} | Eligible ITC: INR ${eligibleITC.toLocaleString('en-IN', { maximumFractionDigits: 2 })} | Blocked ITC: INR ${blockedITC.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, 14, 28);

  const tableData = invoices.map((inv, idx) => [
    idx + 1,
    inv.invoiceNumber,
    inv.invoiceDate,
    inv.supplierName,
    `₹${((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)).toLocaleString('en-IN')}`,
    inv.itcStatus || 'Eligible',
    inv.itcReason || 'Sec 16 Eligible',
    `₹${(inv.invoiceTotal || 0).toLocaleString('en-IN')}`,
  ]);

  autoTable(doc, {
    startY: 34,
    head: [['#', 'Inv No', 'Date', 'Supplier Name', 'Total Tax', 'ITC Status', 'ITC Reason (Sec 16 / 17(5))', 'Total']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235] },
    styles: { fontSize: 8, cellPadding: 2 },
  });

  doc.save(`IPT_ITC_Compliance_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}
