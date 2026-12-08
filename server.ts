import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Initialize Gemini AI client server-side
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || '',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // API endpoint for invoice extraction with CGST Act ITC eligibility check (Sec 16 & 17(5))
  app.post('/api/extract-invoice', async (req, res) => {
    try {
      const { fileData, mimeType, fileName } = req.body;
      if (!fileData) {
        return res.status(400).json({ error: 'No file data provided' });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'GEMIN_API_KEY is not configured in server environment.' });
      }

      const imagePart = {
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: fileData,
        },
      };

      const prompt = `You are an expert Indian GST tax accountant and OCR specialist. Analyze this document thoroughly. Extract ALL invoices, bills, or tax receipts found in this file accurately into an array of invoice objects.

Extraction rules & details per invoice:
1. supplierName: Name of the vendor/supplier.
2. supplierGstin: 15-character GSTIN of supplier (e.g. 27AAAPA1234A1Z5). If missing, set empty string.
3. customerName: Name of the buyer/recipient/customer.
4. customerGstin: 15-character GSTIN of customer if present.
5. invoiceNumber: Unique invoice/bill number.
6. invoiceDate: Date of invoice in YYYY-MM-DD format.
7. description: Summary description of goods or services.
8. hsnSacCode: HSN or SAC code (4 to 8 digits).
9. taxableValue: Numerical taxable amount before tax in invoice currency.
10. gstRate: Applicable GST rate percentage number (0, 5, 12, 18, 28, 40, or 0 for exempt/nil-rated).
11. cgst: Central GST amount.
12. sgst: State GST / UTGST amount.
13. igst: Integrated GST amount.
14. invoiceTotal: Total invoice amount including all taxes.
15. placeOfSupply: Indian State name or code where supply is made.
16. isTaxInvoice: Boolean (true if marked as "Tax Invoice" or contains tax breakdown, false otherwise).
17. currency: Currency code (INR, USD, EUR, GBP). Default INR.
18. exchangeRate: Exchange rate to INR.
19. category: One of ['Raw Materials', 'Software & IT', 'Office Supplies', 'Travel & Transport', 'Utilities', 'Marketing', 'Professional Services', 'Equipment', 'Other'].
20. lineItems: Array of line items if available.
21. itcStatus: Exactly either "Eligible" or "Blocked" based on Indian CGST Act, 2017 (Sections 16 and 17(5)). ITC is Blocked under Section 17(5) for motor vehicles (except transportation of goods/passengers/training), food and beverages, outdoor catering, beauty treatment, health services, club memberships, travel benefits to employees on vacation, gifts exceeding ₹50,000, personal consumption, works contract services for construction of immovable property (other than plant & machinery), and Section 16 for invoices without a valid tax invoice or missing supplier GSTIN where required.
22. itcReason: Short reason explaining why ITC is Eligible or Blocked with reference to CGST Act Section 16 or 17(5).`;

      const invoiceSchema = {
        type: Type.OBJECT,
        properties: {
          supplierName: { type: Type.STRING },
          supplierGstin: { type: Type.STRING },
          customerName: { type: Type.STRING },
          customerGstin: { type: Type.STRING },
          invoiceNumber: { type: Type.STRING },
          invoiceDate: { type: Type.STRING },
          description: { type: Type.STRING },
          hsnSacCode: { type: Type.STRING },
          taxableValue: { type: Type.NUMBER },
          gstRate: { type: Type.NUMBER },
          cgst: { type: Type.NUMBER },
          sgst: { type: Type.NUMBER },
          igst: { type: Type.NUMBER },
          invoiceTotal: { type: Type.NUMBER },
          placeOfSupply: { type: Type.STRING },
          isTaxInvoice: { type: Type.BOOLEAN },
          currency: { type: Type.STRING },
          exchangeRate: { type: Type.NUMBER },
          category: { type: Type.STRING },
          itcStatus: { type: Type.STRING },
          itcReason: { type: Type.STRING },
          lineItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                hsnSac: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                rate: { type: Type.NUMBER },
                taxableAmount: { type: Type.NUMBER },
                gstRate: { type: Type.NUMBER },
                totalAmount: { type: Type.NUMBER },
              },
            },
          },
        },
        required: [
          'supplierName',
          'invoiceNumber',
          'invoiceDate',
          'taxableValue',
          'invoiceTotal',
          'itcStatus',
          'itcReason',
        ],
      };

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          invoices: {
            type: Type.ARRAY,
            items: invoiceSchema,
          },
        },
        required: ['invoices'],
      };

      let response;
      let lastError;
      const modelsToTry = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];

      for (const modelName of modelsToTry) {
        let attempts = 0;
        while (attempts < 3) {
          try {
            response = await ai.models.generateContent({
              model: modelName,
              contents: {
                parts: [
                  imagePart,
                  { text: prompt },
                ],
              },
              config: {
                responseMimeType: 'application/json',
                responseSchema,
              },
            });
            if (response && response.text) {
              break;
            }
          } catch (err: any) {
            lastError = err;
            console.warn(`Model ${modelName} attempt ${attempts + 1} failed:`, err.message);
            attempts++;
            if (attempts < 3) {
              await new Promise((r) => setTimeout(r, attempts * 1500));
            }
          }
        }
        if (response && response.text) {
          break;
        }
      }

      if (!response || !response.text) {
        throw new Error(lastError?.message || 'Gemini model is currently experiencing high demand (503). Please try again in a few moments.');
      }

      const textResult = response.text;
      const parsedData = JSON.parse(textResult);
      return res.json({ success: true, data: parsedData, fileName });
    } catch (error: any) {
      console.error('Extraction error:', error);
      return res.status(500).json({ success: false, error: error.message || 'Failed to extract invoice' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

startServer();
