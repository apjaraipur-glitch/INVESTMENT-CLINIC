import { initializeApp } from 'firebase/app';
import { 
  getFirestore, 
  doc, 
  getDocFromServer, 
  collection, 
  getDocs, 
  setDoc, 
  deleteDoc, 
  query, 
  where, 
  limit 
} from 'firebase/firestore';
import { 
  getAuth, 
  signInWithPopup, 
  signInAnonymously, 
  signOut, 
  GoogleAuthProvider, 
  onAuthStateChanged,
  User 
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import { Invoice } from './types';

// Initialize Firebase
export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Error Handling Infrastructure
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection verification
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log('Firestore connected successfully.');
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client is offline. Please check network or config.');
      return false;
    }
    // A permission-denied or not-found on dummy doc still means network/auth reachability to Firestore
    return true;
  }
}

// Convert application Invoice to Firestore payload (stripping huge base64 images to stay within document limits)
export function sanitizeInvoiceForFirestore(inv: Invoice, userId: string) {
  // Normalize ID to alphanumeric/hyphen/underscore (safe for Firestore path)
  const cleanId = (inv.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `inv_${Date.now()}`;
  return {
    id: cleanId,
    userId,
    fileName: (inv.fileName || 'invoice.pdf').slice(0, 250),
    supplierName: (inv.supplierName || 'Unknown').slice(0, 200),
    supplierGstin: (inv.supplierGstin || '').slice(0, 30),
    customerName: (inv.customerName || '').slice(0, 200),
    customerGstin: (inv.customerGstin || '').slice(0, 30),
    invoiceNumber: (inv.invoiceNumber || 'INV-000').slice(0, 100),
    invoiceDate: (inv.invoiceDate || new Date().toISOString().slice(0, 10)).slice(0, 50),
    description: (inv.description || '').slice(0, 500),
    hsnSacCode: (inv.hsnSacCode || '').slice(0, 50),
    taxableValue: Number(inv.taxableValue) || 0,
    gstRate: Number(inv.gstRate) || 0,
    cgst: Number(inv.cgst) || 0,
    sgst: Number(inv.sgst) || 0,
    igst: Number(inv.igst) || 0,
    invoiceTotal: Number(inv.invoiceTotal) || 0,
    placeOfSupply: (inv.placeOfSupply || '').slice(0, 100),
    isTaxInvoice: Boolean(inv.isTaxInvoice ?? true),
    currency: (inv.currency || 'INR').slice(0, 10),
    exchangeRate: Number(inv.exchangeRate) || 1,
    category: (inv.category || 'General').slice(0, 100),
    status: inv.status || 'extracted',
    itcStatus: inv.itcStatus === 'Blocked' ? 'Blocked' : 'Eligible',
    itcReason: (inv.itcReason || 'Verified under GST rules').slice(0, 500),
    source: (inv.source || 'upload').slice(0, 50),
    createdAt: inv.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// Fetch invoices for authenticated user
export async function getInvoicesFromFirestore(userId: string): Promise<Invoice[]> {
  const path = 'invoices';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId),
      limit(200)
    );
    const snap = await getDocs(q);
    const results: Invoice[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      results.push({
        id: data.id || docSnap.id,
        userId: data.userId,
        fileName: data.fileName || 'invoice.pdf',
        supplierName: data.supplierName || '',
        supplierGstin: data.supplierGstin || '',
        customerName: data.customerName || '',
        customerGstin: data.customerGstin || '',
        invoiceNumber: data.invoiceNumber || '',
        invoiceDate: data.invoiceDate || '',
        description: data.description || '',
        hsnSacCode: data.hsnSacCode || '',
        taxableValue: data.taxableValue ?? 0,
        gstRate: data.gstRate ?? 18,
        cgst: data.cgst ?? 0,
        sgst: data.sgst ?? 0,
        igst: data.igst ?? 0,
        invoiceTotal: data.invoiceTotal ?? 0,
        placeOfSupply: data.placeOfSupply || '',
        isTaxInvoice: data.isTaxInvoice ?? true,
        currency: data.currency || 'INR',
        exchangeRate: data.exchangeRate ?? 1,
        category: data.category || 'General',
        status: data.status || 'extracted',
        itcStatus: data.itcStatus || 'Eligible',
        itcReason: data.itcReason || '',
        lineItems: [],
        validationErrors: [],
      });
    });
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// Save single invoice to Firestore
export async function saveInvoiceToFirestore(inv: Invoice, userId: string): Promise<void> {
  const cleanId = (inv.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `inv_${Date.now()}`;
  const path = `invoices/${cleanId}`;
  try {
    const payload = sanitizeInvoiceForFirestore({ ...inv, id: cleanId }, userId);
    await setDoc(doc(db, 'invoices', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Delete invoice from Firestore
export async function deleteInvoiceFromFirestore(invoiceId: string): Promise<void> {
  const cleanId = invoiceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const path = `invoices/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'invoices', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Auth Helpers
export async function signInWithGoogle() {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err: any) {
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
      // User closed the popup, handle gracefully without uncaught rejection
      return null;
    }
    throw err;
  }
}

export async function signInGuest() {
  try {
    return await signInAnonymously(auth);
  } catch (err: any) {
    console.warn('Anonymous sign-in note:', err);
    return null;
  }
}

export async function logOut() {
  return await signOut(auth);
}
