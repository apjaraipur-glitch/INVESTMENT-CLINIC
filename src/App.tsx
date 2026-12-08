import React, { useState, useEffect, useRef } from 'react';
import { 
  FileText, Upload, Trash2, CheckCircle2, AlertTriangle, Download, 
  BarChart3, RefreshCw, Plus, Edit3, Eye, Search, Filter, Settings, 
  Layers, ArrowRight, DollarSign, Building2, CheckSquare, XCircle, Camera,
  ShieldCheck, CopyCheck, ShieldAlert, Database, Cloud, Zap, LogIn, LogOut as LogOutIcon,
  ExternalLink, Sparkles
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, PieChart, Pie, Cell, CartesianGrid } from 'recharts';
import { Invoice, TabType, LineItem } from './types';
import { validateInvoice, exportToExcel, exportToCSV, exportToPDF, isDuplicateInvoice, deduplicateInvoiceList } from './utils';
import { User, onAuthStateChanged } from 'firebase/auth';
import { 
  testConnection, 
  signInWithGoogle, 
  logOut, 
  getInvoicesFromFirestore, 
  saveInvoiceToFirestore, 
  deleteInvoiceFromFirestore, 
  auth 
} from './firebase';

const COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#9333ea', '#0891b2', '#4f46e5'];

export default function App() {
  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    const saved = localStorage.getItem('ipt_invoices');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { console.error(e); }
    }
    return [];
  });

  const [activeTab, setActiveTab] = useState<TabType>('dashboard');
  const [selectedFiles, setSelectedFiles] = useState<{ file: File; base64: string; mimeType: string }[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionProgress, setExtractionProgress] = useState({ current: 0, total: 0 });
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [duplicateBanner, setDuplicateBanner] = useState<{ message: string; type: 'warning' | 'info' | 'success' } | null>(null);
  const [skippedDuplicatesCount, setSkippedDuplicatesCount] = useState<number>(0);

  // Database & User Auth state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isDbOnline, setIsDbOnline] = useState(true);
  const [isSyncingDb, setIsSyncingDb] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Check if app is embedded in an iframe (which can restrict getUserMedia)
  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;

  // Initialize Firestore connection & listen to Auth state
  useEffect(() => {
    testConnection().then((online) => setIsDbOnline(online));

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (user) {
        try {
          setIsSyncingDb(true);
          const dbInvoices = await getInvoicesFromFirestore(user.uid);
          if (dbInvoices && dbInvoices.length > 0) {
            setInvoices((prev) => {
              const existingIds = new Set(prev.map((i) => i.id));
              const existingKeys = new Set(
                prev.map((i) => `${(i.invoiceNumber || '').trim().toLowerCase()}_${(i.supplierName || '').trim().toLowerCase()}`)
              );
              const newFromDb = dbInvoices.filter(
                (d) =>
                  !existingIds.has(d.id) &&
                  !existingKeys.has(`${(d.invoiceNumber || '').trim().toLowerCase()}_${(d.supplierName || '').trim().toLowerCase()}`)
              );
              return [...newFromDb, ...prev];
            });
          }
        } catch (err) {
          console.error('Error fetching invoices from Firestore:', err);
        } finally {
          setIsSyncingDb(false);
        }
      }
    });

    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      const res = await signInWithGoogle();
      if (!res) return; // user closed popup or cancelled
    } catch (err: any) {
      console.warn('Google sign-in dismissed or failed:', err?.message || err);
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setCameraLoading(true);
    setIsCameraOpen(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera access is not supported by your browser environment.');
        setCameraLoading(false);
        return;
      }

      let stream: MediaStream;
      try {
        // High resolution capture
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false
        });
      } catch {
        // Fallback to standard video stream
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: true,
          audio: false
        });
      }

      setCameraStream(stream);
      setCameraLoading(false);
    } catch (err: any) {
      // Handle camera permission denial gracefully without throwing fatal errors
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        console.warn('Camera permission was denied or blocked by iframe permissions policy.');
        setCameraError('Camera permission was denied. In embedded browser preview windows, webcam access may be restricted by the browser iframe.');
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        console.warn('No camera device found on system.');
        setCameraError('No camera device found on this laptop or computer.');
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        console.warn('Camera is in use by another application.');
        setCameraError('Camera is currently in use by another application. Please close other camera apps and retry.');
      } else {
        console.warn('Camera connection note:', err.message || err);
        setCameraError('Could not connect to laptop camera. Please check camera permissions in your browser.');
      }
      setCameraLoading(false);
    }
  };

  // Bind media stream to video element whenever camera modal opens and stream is ready
  useEffect(() => {
    if (isCameraOpen && cameraStream && videoRef.current) {
      videoRef.current.srcObject = cameraStream;
      videoRef.current.play().catch((e) => console.log('Video autoplay note:', e));
    }
  }, [isCameraOpen, cameraStream]);

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
    setIsCameraOpen(false);
    setCameraError(null);
    setCameraLoading(false);
  };

  // Process a single captured invoice (from live webcam or native camera snapshot)
  const processSingleCapturedInvoice = async (base64: string, mimeType: string, fileName: string) => {
    setIsExtracting(true);
    setExtractionProgress({ current: 1, total: 1 });
    setActiveTab('invoices');

    // Duplicate check on file name
    const alreadyInLedger = invoices.some(
      (inv) => inv.status !== 'error' && inv.fileName.toLowerCase().trim() === fileName.toLowerCase().trim()
    );
    if (alreadyInLedger) {
      setDuplicateBanner({
        message: `Camera bill "${fileName}" was already extracted in your ledger. Skipped to prevent duplication.`,
        type: 'warning',
      });
      setIsExtracting(false);
      return;
    }

    try {
      const res = await fetch('/api/extract-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileData: base64,
          mimeType,
          fileName,
        }),
      });

      const data = await res.json();
      if (data.success && data.data) {
        const rawItems = Array.isArray(data.data.invoices) ? data.data.invoices : [data.data];
        const newExtracted: Invoice[] = [];

        for (const raw of rawItems) {
          const invoiceNumber = raw.invoiceNumber || 'INV-' + Math.floor(1000 + Math.random() * 9000);
          const supplierName = raw.supplierName || 'Scanned Supplier';

          const candidate = {
            invoiceNumber,
            supplierName,
            supplierGstin: raw.supplierGstin || '',
            invoiceDate: raw.invoiceDate || '',
            invoiceTotal: Number(raw.invoiceTotal) || 0,
            fileName,
          };

          const dupCheck = isDuplicateInvoice(candidate, invoices);
          if (dupCheck.isDuplicate) {
            setDuplicateBanner({
              message: `Camera captured bill is Invoice #${invoiceNumber} (${supplierName}), which already exists in your ledger! (${dupCheck.reason})`,
              type: 'warning',
            });
            setIsExtracting(false);
            return;
          }

          const invoice: Invoice = {
            id: 'inv_' + Math.random().toString(36).substr(2, 9),
            fileName,
            fileData: `data:${mimeType};base64,${base64}`,
            mimeType,
            supplierName,
            supplierGstin: raw.supplierGstin || '',
            customerName: raw.customerName || '',
            customerGstin: raw.customerGstin || '',
            invoiceNumber,
            invoiceDate: raw.invoiceDate || new Date().toISOString().slice(0, 10),
            description: raw.description || '',
            hsnSacCode: raw.hsnSacCode || '',
            taxableValue: Number(raw.taxableValue) || 0,
            gstRate: Number(raw.gstRate) || 18,
            cgst: Number(raw.cgst) || 0,
            sgst: Number(raw.sgst) || 0,
            igst: Number(raw.igst) || 0,
            invoiceTotal: Number(raw.invoiceTotal) || 0,
            placeOfSupply: raw.placeOfSupply || 'Maharashtra',
            isTaxInvoice: raw.isTaxInvoice ?? true,
            currency: raw.currency || 'INR',
            exchangeRate: Number(raw.exchangeRate) || 1,
            category: raw.category || 'General',
            itcStatus: raw.itcStatus === 'Blocked' ? 'Blocked' : 'Eligible',
            itcReason: raw.itcReason || (raw.itcStatus === 'Blocked' ? 'Blocked under CGST Sec 17(5)' : 'Eligible under CGST Sec 16'),
            lineItems: raw.lineItems || [],
            status: 'extracted',
            validationErrors: [],
            source: 'camera',
            createdAt: new Date().toISOString(),
          };
          invoice.validationErrors = validateInvoice(invoice);
          newExtracted.push(invoice);

          // Save to Firestore if user is authenticated
          if (auth.currentUser) {
            saveInvoiceToFirestore(invoice, auth.currentUser.uid).catch((e) =>
              console.error('Firestore save error:', e)
            );
          }
        }

        setInvoices((prev) => [...prev, ...newExtracted]);
        setDuplicateBanner({
          message: `Camera invoice captured & processed successfully! Extracted ${newExtracted.length} bill(s)${auth.currentUser ? ' & persisted to Cloud Database' : ''}.`,
          type: 'success',
        });
      } else {
        throw new Error(data.error || 'Failed to extract invoice from camera image.');
      }
    } catch (err: any) {
      console.error('Camera invoice processing error:', err);
      setDuplicateBanner({
        message: `Could not process camera invoice: ${err.message || 'Image unreadable'}. Please ensure lighting is bright and retry.`,
        type: 'warning',
      });
    } finally {
      setIsExtracting(false);
    }
  };

  // Live video frame snapshot & instant OCR process
  const captureAndProcessLiveCamera = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);

    const base64 = canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
    const fileName = `Camera_Invoice_${Date.now()}.jpg`;

    stopCamera();
    processSingleCapturedInvoice(base64, 'image/jpeg', fileName);
  };

  // Device native camera snapshot fallback (opens native camera app on laptop/phone)
  const handleDeviceCameraCaptured = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = reader.result as string;
          const b64 = res.includes(',') ? res.split(',')[1] : res;
          resolve(b64);
        };
        reader.readAsDataURL(file);
      });
      stopCamera();
      processSingleCapturedInvoice(base64, file.type || 'image/jpeg', `Camera_${file.name}`);
      e.target.value = '';
    }
  };

  // Snap and queue for batch extraction
  const capturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `Camera_Invoice_${Date.now()}.jpg`, { type: 'image/jpeg' });
      handleFilesSelected([file]);
      stopCamera();
    }, 'image/jpeg', 0.95);
  };

  // Sync entire local ledger to Firestore database
  const handleSyncAllToFirestore = async () => {
    if (!auth.currentUser) {
      try {
        const res = await signInWithGoogle();
        if (!res && !auth.currentUser) return;
      } catch (err: any) {
        console.warn('Google sign-in cancelled or dismissed:', err);
        return;
      }
    }
    const user = auth.currentUser;
    if (!user) return;
    setIsSyncingDb(true);
    try {
      for (const inv of invoices) {
        await saveInvoiceToFirestore(inv, user.uid);
      }
      setDuplicateBanner({
        message: `All ${invoices.length} invoices successfully synchronized with Cloud Database (Firebase Firestore)!`,
        type: 'success',
      });
    } catch (err: any) {
      console.error('Error syncing to Firestore:', err);
      setDuplicateBanner({
        message: `Cloud sync error: ${err.message}`,
        type: 'warning',
      });
    } finally {
      setIsSyncingDb(false);
    }
  };

  useEffect(() => {
    localStorage.setItem('ipt_invoices', JSON.stringify(invoices));
  }, [invoices]);

  // Handle file drop / browse / camera capture with strict duplicate prevention
  const handleFilesSelected = async (files: FileList | File[]) => {
    const rawFiles = Array.from(files);
    const nonDuplicateFiles: File[] = [];
    const skippedAlreadyInLedger: string[] = [];
    const skippedAlreadyInQueue: string[] = [];

    for (const file of rawFiles) {
      const fileNameLower = file.name.toLowerCase().trim();

      // Check 1: Has this file already been uploaded and extracted in current ledger?
      const existsInLedger = invoices.some(
        (inv) => inv.status !== 'error' && inv.fileName.toLowerCase().trim() === fileNameLower
      );
      if (existsInLedger) {
        skippedAlreadyInLedger.push(file.name);
        continue;
      }

      // Check 2: Is this file already in the upload queue?
      const existsInQueue = selectedFiles.some(
        (item) => item.file.name.toLowerCase().trim() === fileNameLower && item.file.size === file.size
      );
      if (existsInQueue) {
        skippedAlreadyInQueue.push(file.name);
        continue;
      }

      nonDuplicateFiles.push(file);
    }

    if (skippedAlreadyInLedger.length > 0 || skippedAlreadyInQueue.length > 0) {
      const totalSkipped = skippedAlreadyInLedger.length + skippedAlreadyInQueue.length;
      setDuplicateBanner({
        message: `Prevented ${totalSkipped} duplicate file(s) from uploading. ${
          skippedAlreadyInLedger.length > 0
            ? `${skippedAlreadyInLedger.length} file(s) already extracted in your ledger (${skippedAlreadyInLedger.slice(0, 2).join(', ')}${skippedAlreadyInLedger.length > 2 ? '...' : ''}). `
            : ''
        }${
          skippedAlreadyInQueue.length > 0 ? `${skippedAlreadyInQueue.length} file(s) already in queue.` : ''
        }`,
        type: 'warning',
      });
    }

    if (nonDuplicateFiles.length === 0) return;

    const processed = await Promise.all(
      nonDuplicateFiles.map(async (file) => {
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = reader.result as string;
            const b64 = res.includes(',') ? res.split(',')[1] : res;
            resolve(b64);
          };
          reader.readAsDataURL(file);
        });
        return { file, base64, mimeType: file.type || 'image/jpeg' };
      })
    );
    setSelectedFiles((prev) => [...prev, ...processed]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  // Start Extraction API call with multi-point duplicate prevention
  const startExtraction = async () => {
    if (selectedFiles.length === 0) return;
    setIsExtracting(true);
    setExtractionProgress({ current: 0, total: selectedFiles.length });

    const newExtractedInvoices: Invoice[] = [];
    let duplicatesSkippedDuringExtraction = 0;
    const skippedDetails: string[] = [];

    for (let i = 0; i < selectedFiles.length; i++) {
      const item = selectedFiles[i];
      setExtractionProgress({ current: i + 1, total: selectedFiles.length });

      // Pre-check: In case file has already been extracted in ledger
      const fileAlreadyInLedger = invoices.some(
        (inv) => inv.status !== 'error' && inv.fileName.toLowerCase().trim() === item.file.name.toLowerCase().trim()
      );
      if (fileAlreadyInLedger) {
        duplicatesSkippedDuringExtraction++;
        skippedDetails.push(`File "${item.file.name}" (already in ledger)`);
        continue;
      }

      try {
        const res = await fetch('/api/extract-invoice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileData: item.base64,
            mimeType: item.mimeType,
            fileName: item.file.name,
          }),
        });

        const data = await res.json();
        if (data.success && data.data) {
          const rawItems = Array.isArray(data.data.invoices) ? data.data.invoices : [data.data];
          
          for (const raw of rawItems) {
            const invoiceNumber = raw.invoiceNumber || 'INV-' + Math.floor(Math.random() * 10000);
            const supplierName = raw.supplierName || 'Unknown Supplier';

            const candidate = {
              invoiceNumber,
              supplierName,
              supplierGstin: raw.supplierGstin || '',
              invoiceDate: raw.invoiceDate || '',
              invoiceTotal: Number(raw.invoiceTotal) || 0,
              fileName: item.file.name,
            };

            const dupCheck = isDuplicateInvoice(candidate, [...invoices, ...newExtractedInvoices]);
            if (dupCheck.isDuplicate) {
              console.log(`Duplicate detected and skipped:`, dupCheck.reason);
              duplicatesSkippedDuringExtraction++;
              skippedDetails.push(`Invoice #${invoiceNumber} (${supplierName})`);
              continue;
            }

            const invoice: Invoice = {
              id: 'inv_' + Math.random().toString(36).substr(2, 9),
              fileName: item.file.name,
              fileData: `data:${item.mimeType};base64,${item.base64}`,
              mimeType: item.mimeType,
              supplierName,
              supplierGstin: raw.supplierGstin || '',
              customerName: raw.customerName || '',
              customerGstin: raw.customerGstin || '',
              invoiceNumber,
              invoiceDate: raw.invoiceDate || new Date().toISOString().slice(0, 10),
              description: raw.description || '',
              hsnSacCode: raw.hsnSacCode || '',
              taxableValue: Number(raw.taxableValue) || 0,
              gstRate: Number(raw.gstRate) || 18,
              cgst: Number(raw.cgst) || 0,
              sgst: Number(raw.sgst) || 0,
              igst: Number(raw.igst) || 0,
              invoiceTotal: Number(raw.invoiceTotal) || 0,
              placeOfSupply: raw.placeOfSupply || 'Maharashtra',
              isTaxInvoice: raw.isTaxInvoice ?? true,
              currency: raw.currency || 'INR',
              exchangeRate: Number(raw.exchangeRate) || 1,
              category: raw.category || 'General',
              itcStatus: raw.itcStatus === 'Blocked' ? 'Blocked' : 'Eligible',
              itcReason: raw.itcReason || (raw.itcStatus === 'Blocked' ? 'Blocked under CGST Sec 17(5)' : 'Eligible under CGST Sec 16'),
              lineItems: raw.lineItems || [],
              status: 'extracted',
              validationErrors: [],
            };
            invoice.validationErrors = validateInvoice(invoice);
            newExtractedInvoices.push(invoice);
          }
        } else {
          throw new Error(data.error || 'Extraction failed');
        }
      } catch (err: any) {
        console.error(`Error extracting ${item.file.name}:`, err);
        // Add placeholder with error
        newExtractedInvoices.push({
          id: 'inv_' + Math.random().toString(36).substr(2, 9),
          fileName: item.file.name,
          supplierName: 'Failed Extraction',
          supplierGstin: '',
          customerName: '',
          customerGstin: '',
          invoiceNumber: item.file.name,
          invoiceDate: new Date().toISOString().slice(0, 10),
          description: 'Failed to extract data',
          hsnSacCode: '',
          taxableValue: 0,
          gstRate: 18,
          cgst: 0,
          sgst: 0,
          igst: 0,
          invoiceTotal: 0,
          placeOfSupply: '',
          isTaxInvoice: true,
          currency: 'INR',
          exchangeRate: 1,
          category: 'Other',
          itcStatus: 'Eligible',
          itcReason: 'Pending review',
          lineItems: [],
          status: 'error',
          validationErrors: [err.message || 'AI Extraction failed'],
        });
      }
    }

    if (duplicatesSkippedDuringExtraction > 0) {
      setSkippedDuplicatesCount((prev) => prev + duplicatesSkippedDuringExtraction);
      setDuplicateBanner({
        message: `Extracted ${newExtractedInvoices.length} unique invoice(s). Blocked & skipped ${duplicatesSkippedDuringExtraction} duplicate invoice(s): ${skippedDetails.slice(0, 3).join(', ')}${skippedDetails.length > 3 ? '...' : ''}.`,
        type: 'warning',
      });
    } else if (newExtractedInvoices.length > 0) {
      setDuplicateBanner({
        message: `Successfully extracted ${newExtractedInvoices.length} unique invoice(s). Zero duplicates detected.`,
        type: 'success',
      });
    }

    setInvoices((prev) => [...prev, ...newExtractedInvoices]);

    // Persist to Cloud Database if signed in
    if (auth.currentUser) {
      for (const inv of newExtractedInvoices) {
        if (inv.status !== 'error') {
          saveInvoiceToFirestore(inv, auth.currentUser.uid).catch((err) =>
            console.error('Error saving extracted invoice to Firestore:', err)
          );
        }
      }
    }

    setSelectedFiles([]);
    setIsExtracting(false);
    setActiveTab('invoices');
  };

  // Remove any duplicates existing in the ledger
  const handleRemoveAllDuplicates = () => {
    const { cleanList, removedCount } = deduplicateInvoiceList(invoices);
    if (removedCount > 0) {
      const removedIds = invoices.filter((inv) => !cleanList.some((c) => c.id === inv.id)).map((i) => i.id);
      setInvoices(cleanList);
      if (auth.currentUser) {
        for (const remId of removedIds) {
          deleteInvoiceFromFirestore(remId).catch((err) => console.error('Error removing duplicate from Firestore:', err));
        }
      }
      setDuplicateBanner({
        message: `Successfully cleaned ledger: Removed ${removedCount} duplicate invoice entry/entries from ledger & Cloud Database.`,
        type: 'success',
      });
    } else {
      setDuplicateBanner({
        message: `No duplicate invoices found in your ledger. All records are 100% unique!`,
        type: 'info',
      });
    }
  };

  // Delete invoice
  const deleteInvoice = (id: string) => {
    setInvoices(invoices.filter((inv) => inv.id !== id));
    if (auth.currentUser) {
      deleteInvoiceFromFirestore(id).catch((err) => console.error('Error deleting from Firestore:', err));
    }
  };

  // Save edited invoice
  const handleSaveEdit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingInvoice) return;
    const updated = { ...editingInvoice, validationErrors: validateInvoice(editingInvoice) };
    setInvoices(invoices.map((inv) => (inv.id === updated.id ? updated : inv)));
    setEditingInvoice(null);
    if (auth.currentUser) {
      saveInvoiceToFirestore(updated, auth.currentUser.uid).catch((err) => console.error('Error updating in Firestore:', err));
    }
  };

  // Filtered invoices
  const filteredInvoices = invoices.filter((inv) => {
    const matchesSearch = 
      inv.supplierName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inv.invoiceNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inv.supplierGstin.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inv.category.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesCategory = filterCategory === 'ALL' || inv.category === filterCategory;
    const matchesStatus = filterStatus === 'ALL' || 
      (filterStatus === 'VALID' && inv.validationErrors.length === 0) ||
      (filterStatus === 'ERRORS' && inv.validationErrors.length > 0);

    return matchesSearch && matchesCategory && matchesStatus;
  });

  // Summary Metrics
  const totalInvoices = invoices.length;
  const totalSpendINR = invoices.reduce((acc, inv) => acc + (inv.invoiceTotal || 0) * (inv.exchangeRate || 1), 0);
  const totalTaxableINR = invoices.reduce((acc, inv) => acc + (inv.taxableValue || 0) * (inv.exchangeRate || 1), 0);
  const totalGSTINR = invoices.reduce((acc, inv) => acc + ((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)) * (inv.exchangeRate || 1), 0);
  const eligibleITCINR = invoices
    .filter((inv) => (inv.itcStatus || 'Eligible') === 'Eligible')
    .reduce((acc, inv) => acc + ((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)) * (inv.exchangeRate || 1), 0);
  const blockedITCINR = invoices
    .filter((inv) => inv.itcStatus === 'Blocked')
    .reduce((acc, inv) => acc + ((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)) * (inv.exchangeRate || 1), 0);
  const errorCount = invoices.filter((inv) => inv.validationErrors.length > 0).length;

  // Chart data: Monthly Spend (group by month from invoiceDate)
  const monthlySpendMap: { [month: string]: number } = {};
  invoices.forEach((inv) => {
    const month = inv.invoiceDate ? inv.invoiceDate.slice(0, 7) : 'Unknown';
    monthlySpendMap[month] = (monthlySpendMap[month] || 0) + (inv.invoiceTotal || 0) * (inv.exchangeRate || 1);
  });
  const monthlyData = Object.keys(monthlySpendMap).sort().map((month) => ({
    month,
    spend: Math.round(monthlySpendMap[month]),
  }));

  // Chart data: Category Spend
  const categoryMap: { [cat: string]: number } = {};
  invoices.forEach((inv) => {
    const cat = inv.category || 'General';
    categoryMap[cat] = (categoryMap[cat] || 0) + (inv.invoiceTotal || 0) * (inv.exchangeRate || 1);
  });
  const categoryData = Object.keys(categoryMap).map((cat) => ({
    name: cat,
    value: Math.round(categoryMap[cat]),
  }));

  // Chart data: GST Rate Distribution
  const gstRateMap: { [rate: string]: number } = {};
  invoices.forEach((inv) => {
    const rate = `${inv.gstRate || 0}%`;
    gstRateMap[rate] = (gstRateMap[rate] || 0) + ((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0)) * (inv.exchangeRate || 1);
  });
  const gstRateData = Object.keys(gstRateMap).map((rate) => ({
    rate,
    tax: Math.round(gstRateMap[rate]),
  }));

  const { removedCount: ledgerDuplicatesCount } = deduplicateInvoiceList(invoices);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="bg-blue-600 text-white p-2 rounded-xl shadow-md flex items-center justify-center">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">Invoice Processing Tool <span className="text-blue-600 text-sm font-semibold px-2 py-0.5 bg-blue-50 rounded-full border border-blue-200 ml-1">IPT India</span></h1>
              <p className="text-xs text-slate-500">Automated Indian GST Invoice Extraction & Accounting Export (Tally, Zoho, Marg)</p>
            </div>
          </div>

          <div className="flex items-center space-x-2.5">
            {/* Cloud Database Status Pill */}
            <div className="hidden lg:flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-800 rounded-lg border border-emerald-200 text-xs font-semibold" title="Persistent Firebase Firestore Database">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <Database className="w-3.5 h-3.5 text-emerald-600" />
              <span>Cloud DB: Active</span>
              {isSyncingDb && <RefreshCw className="w-3 h-3 animate-spin text-emerald-600 ml-1" />}
            </div>

            {/* User Auth / Cloud Sync */}
            {currentUser ? (
              <div className="flex items-center space-x-2">
                <div className="flex items-center space-x-1.5 bg-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700" title={currentUser.email || ''}>
                  <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">
                    {(currentUser.displayName || currentUser.email || 'U')[0].toUpperCase()}
                  </div>
                  <span className="hidden sm:inline max-w-[100px] truncate">{currentUser.displayName || currentUser.email}</span>
                </div>
                <button 
                  onClick={handleSyncAllToFirestore}
                  disabled={isSyncingDb}
                  className="hidden md:inline-flex items-center space-x-1 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold border border-blue-200 transition cursor-pointer"
                  title="Sync local invoices to Cloud Database"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>{isSyncingDb ? 'Syncing...' : 'Sync Cloud'}</span>
                </button>
                <button 
                  onClick={() => logOut()} 
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer" 
                  title="Sign Out"
                >
                  <LogOutIcon className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={handleGoogleSignIn}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold border border-slate-200 transition cursor-pointer"
                title="Sign in with Google to enable persistent cloud database synchronization"
              >
                <LogIn className="w-3.5 h-3.5 text-slate-600" />
                <span className="hidden sm:inline">Sign in (Cloud DB)</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab('upload')}
              className="inline-flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 rounded-lg font-medium text-sm transition shadow-sm"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Upload</span>
            </button>
            <button
              onClick={() => {
                if (invoices.length === 0) {
                  alert('No invoices to export');
                  return;
                }
                exportToExcel(invoices);
              }}
              className="inline-flex items-center space-x-2 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg font-medium text-sm transition shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex space-x-8 border-t border-slate-100">
          {[
            { id: 'dashboard', label: 'Dashboard & Insights', icon: BarChart3 },
            { id: 'invoices', label: `Invoices Table (${invoices.length})`, icon: Layers },
            { id: 'upload', label: 'Upload & Extract', icon: Upload },
            { id: 'export', label: 'Accounting & Exports', icon: Download },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`flex items-center space-x-2 py-3.5 border-b-2 font-medium text-sm transition ${
                  isActive
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Duplicate Prevention Alert Banner */}
        {duplicateBanner && (
          <div className={`p-4 rounded-xl border flex items-center justify-between transition shadow-xs ${
            duplicateBanner.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : duplicateBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}>
            <div className="flex items-center space-x-3">
              {duplicateBanner.type === 'warning' ? (
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
              ) : duplicateBanner.type === 'success' ? (
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
              )}
              <span className="text-sm font-medium">{duplicateBanner.message}</span>
            </div>
            <button
              onClick={() => setDuplicateBanner(null)}
              className="text-slate-400 hover:text-slate-700 text-sm font-bold ml-4 p-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* Existing Ledger Duplicates Warning & Action */}
        {ledgerDuplicatesCount > 0 && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between shadow-xs">
            <div className="flex items-center space-x-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <div>
                <span className="text-sm font-semibold">{ledgerDuplicatesCount} duplicate invoice(s) detected in your ledger!</span>
                <p className="text-xs text-rose-600">Invoices with matching invoice numbers, supplier GSTINs, or identical billing amounts were found.</p>
              </div>
            </div>
            <button
              onClick={handleRemoveAllDuplicates}
              className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
            >
              <CopyCheck className="w-4 h-4 mr-1" />
              Clean & Remove Duplicates
            </button>
          </div>
        )}
        
        {/* DASHBOARD TAB */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                  <span>Total Invoices</span>
                  <FileText className="w-5 h-5 text-blue-500" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold text-slate-900">{totalInvoices}</div>
                  <div className="text-xs text-slate-500 mt-1">{errorCount} with issues</div>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                  <span>Total Spend</span>
                  <DollarSign className="w-5 h-5 text-emerald-500" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold text-slate-900">₹{totalSpendINR.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  <div className="text-xs text-emerald-600 mt-1 font-medium">Normalized INR</div>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                  <span>Total GST Paid</span>
                  <CheckSquare className="w-5 h-5 text-amber-500" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold text-slate-900">₹{totalGSTINR.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  <div className="text-xs text-slate-500 mt-1">CGST+SGST+IGST</div>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                  <span>Eligible ITC</span>
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold text-emerald-700">₹{eligibleITCINR.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  <div className="text-xs text-slate-500 mt-1">CGST Sec 16</div>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                  <span>Blocked ITC</span>
                  <AlertTriangle className="w-5 h-5 text-rose-500" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold text-rose-600">₹{blockedITCINR.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  <div className="text-xs text-slate-500 mt-1">CGST Sec 17(5)</div>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase tracking-wider">
                  <span>Validation</span>
                  {errorCount === 0 ? <CheckCircle2 className="w-5 h-5 text-emerald-500" /> : <AlertTriangle className="w-5 h-5 text-amber-500" />}
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold text-slate-900">{totalInvoices - errorCount} Valid</div>
                  <div className={`text-xs mt-1 font-medium ${errorCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {errorCount > 0 ? `${errorCount} need review` : 'All valid'}
                  </div>
                </div>
              </div>
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Monthly Spend Trend */}
              <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
                <h3 className="text-base font-bold text-slate-900 mb-4 flex items-center justify-between">
                  <span>Monthly Spend Trends (INR)</span>
                  <span className="text-xs font-normal text-slate-500">Based on invoice date</span>
                </h3>
                <div className="h-72 w-full">
                  {monthlyData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="month" stroke="#64748b" fontSize={12} />
                        <YAxis stroke="#64748b" fontSize={12} tickFormatter={(v) => `₹${v/1000}k`} />
                        <Tooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Spend']} />
                        <Bar dataKey="spend" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                      No invoice data available yet. Upload invoices to view trends.
                    </div>
                  )}
                </div>
              </div>

              {/* Expense Category Spend */}
              <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
                <h3 className="text-base font-bold text-slate-900 mb-4">Spend by Expense Category</h3>
                <div className="h-72 w-full flex items-center justify-center">
                  {categoryData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={90}
                          label={({ name, percent }: { name?: string; percent?: number }) => `${name || 'Category'} (${((percent || 0) * 100).toFixed(0)}%)`}
                        >
                          {categoryData.map((_, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Amount']} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="text-slate-400 text-sm">No category data available.</div>
                  )}
                </div>
              </div>
            </div>

            {/* GST Rate Distribution */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
              <h3 className="text-base font-bold text-slate-900 mb-4">GST Tax Distribution by Rate (0%, 5%, 12%, 18%, 28%, 40%)</h3>
              <div className="h-64 w-full">
                {gstRateData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={gstRateData} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                      <XAxis type="number" stroke="#64748b" fontSize={12} tickFormatter={(v) => `₹${v}`} />
                      <YAxis dataKey="rate" type="category" stroke="#64748b" fontSize={12} />
                      <Tooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'GST Tax']} />
                      <Bar dataKey="tax" fill="#16a34a" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                    No GST tax distribution data available.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* INVOICES TABLE TAB */}
        {activeTab === 'invoices' && (
          <div className="space-y-6">
            {/* Filters & Actions Bar */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                <div className="relative flex-1 md:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Search by supplier, GSTIN, invoice #..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Raw Materials">Raw Materials</option>
                  <option value="Software & IT">Software & IT</option>
                  <option value="Office Supplies">Office Supplies</option>
                  <option value="Travel & Transport">Travel & Transport</option>
                  <option value="Utilities">Utilities</option>
                  <option value="Marketing">Marketing</option>
                  <option value="Professional Services">Professional Services</option>
                  <option value="Equipment">Equipment</option>
                  <option value="Other">Other</option>
                </select>

                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="VALID">Valid Only</option>
                  <option value="ERRORS">Has Validation Errors</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center space-x-2 w-full md:w-auto justify-end">
                {ledgerDuplicatesCount > 0 ? (
                  <button
                    onClick={handleRemoveAllDuplicates}
                    className="inline-flex items-center space-x-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2 rounded-lg text-sm font-medium transition cursor-pointer shadow-xs"
                    title="Remove duplicate entries from ledger"
                  >
                    <CopyCheck className="w-4 h-4" />
                    <span>Deduplicate ({ledgerDuplicatesCount})</span>
                  </button>
                ) : invoices.length > 0 ? (
                  <span className="hidden lg:inline-flex items-center px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <ShieldCheck className="w-4 h-4 mr-1 text-emerald-600" />
                    Ledger Clean (0 Duplicates)
                  </span>
                ) : null}
                <button
                  onClick={() => exportToExcel(invoices)}
                  className="inline-flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg text-sm font-medium transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Excel (Tally/Zoho)</span>
                </button>
                <button
                  onClick={() => exportToCSV(invoices)}
                  className="inline-flex items-center space-x-1.5 bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-2 rounded-lg text-sm font-medium transition"
                >
                  <Download className="w-4 h-4" />
                  <span>CSV</span>
                </button>
                <button
                  onClick={() => exportToPDF(invoices)}
                  className="inline-flex items-center space-x-1.5 bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 rounded-lg text-sm font-medium transition"
                >
                  <FileText className="w-4 h-4" />
                  <span>PDF Report</span>
                </button>
              </div>
            </div>

            {/* Invoices Table */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold uppercase tracking-wider">
                      <th className="py-3.5 px-4">Invoice # / Date</th>
                      <th className="py-3.5 px-4">Supplier & GSTIN</th>
                      <th className="py-3.5 px-4">Place of Supply</th>
                      <th className="py-3.5 px-4">Category</th>
                      <th className="py-3.5 px-4">ITC Status (Sec 16 / 17(5))</th>
                      <th className="py-3.5 px-4 text-right">Taxable (₹)</th>
                      <th className="py-3.5 px-4 text-right">GST Rate</th>
                      <th className="py-3.5 px-4 text-right">Total (₹)</th>
                      <th className="py-3.5 px-4 text-center">Status</th>
                      <th className="py-3.5 px-4 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                    {filteredInvoices.length > 0 ? (
                      filteredInvoices.map((inv) => {
                        const hasErr = inv.validationErrors.length > 0;
                        const finalTotal = (inv.invoiceTotal || 0) * (inv.exchangeRate || 1);
                        const finalTaxable = (inv.taxableValue || 0) * (inv.exchangeRate || 1);

                        return (
                          <tr key={inv.id} className="hover:bg-slate-50/75 transition">
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-slate-900">{inv.invoiceNumber}</div>
                              <div className="text-xs text-slate-500">{inv.invoiceDate}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-900">{inv.supplierName}</div>
                              <div className="text-xs text-slate-500 font-mono">{inv.supplierGstin || 'No GSTIN'}</div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-medium">
                                {inv.placeOfSupply || 'N/A'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded text-xs font-medium">
                                {inv.category}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              {inv.itcStatus === 'Blocked' ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200" title={inv.itcReason}>
                                  <AlertTriangle className="w-3 h-3 mr-1 text-rose-500 shrink-0" />
                                  <span className="truncate max-w-[150px]">Blocked: {inv.itcReason}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200" title={inv.itcReason || 'Eligible under Sec 16'}>
                                  <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-500 shrink-0" />
                                  <span>Eligible (Sec 16)</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono">
                              ₹{finalTaxable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3.5 px-4 text-right font-medium">
                              {inv.gstRate}%
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900">
                              ₹{finalTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                              {inv.currency && inv.currency !== 'INR' && (
                                <div className="text-[10px] text-amber-600 font-normal">({inv.currency} @ {inv.exchangeRate})</div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              {hasErr ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200" title={inv.validationErrors.join(', ')}>
                                  <AlertTriangle className="w-3 h-3 mr-1 text-amber-500" />
                                  <span>Issues ({inv.validationErrors.length})</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-500" />
                                  <span>Valid</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center space-x-2">
                                {inv.fileData && (
                                  <button
                                    onClick={() => setPreviewInvoice(inv)}
                                    className="p-1.5 hover:bg-slate-200 text-slate-600 rounded-lg transition"
                                    title="Preview Original"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  onClick={() => setEditingInvoice(inv)}
                                  className="p-1.5 hover:bg-blue-50 text-blue-600 rounded-lg transition"
                                  title="Edit Invoice"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => deleteInvoice(inv.id)}
                                  className="p-1.5 hover:bg-rose-50 text-rose-600 rounded-lg transition"
                                  title="Delete"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={9} className="py-12 text-center text-slate-400 text-sm">
                          No invoices found. Upload invoices or extract data to get started.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* UPLOAD & EXTRACT TAB */}
        {activeTab === 'upload' && (
          <div className="max-w-3xl mx-auto space-y-8">
            <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm text-center">
              <div 
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className="border-2 border-dashed border-blue-300 rounded-xl p-10 bg-blue-50/50 hover:bg-blue-50 transition flex flex-col items-center justify-center cursor-pointer"
                onClick={() => fileInputRef.current?.click()}
              >
                <div className="bg-blue-600 text-white p-4 rounded-full shadow-md mb-4">
                  <Upload className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-1">Upload or Capture Indian Invoices</h3>
                <p className="text-sm text-slate-500 max-w-md mb-2">
                  Drag & drop files, browse from your computer, or capture a photo directly from your camera.
                </p>
                <div className="mb-4 inline-flex items-center space-x-1.5 px-3.5 py-1.5 bg-blue-50 text-blue-700 rounded-full text-xs font-semibold border border-blue-200">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  <span>Zero-Duplicate Guarantee: Invoices and files already uploaded are automatically blocked from re-extraction.</span>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <span className="inline-flex items-center px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium shadow-sm transition cursor-pointer">
                    <Upload className="w-4 h-4 mr-2" />
                    Browse Files
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      startCamera();
                    }}
                    className="inline-flex items-center px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
                  >
                    <Camera className="w-4 h-4 mr-2" />
                    <span>Live Laptop Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      nativeCameraInputRef.current?.click();
                    }}
                    className="inline-flex items-center px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium shadow-sm transition cursor-pointer"
                    title="Take photo directly using device camera app"
                  >
                    <Zap className="w-4 h-4 mr-2 text-amber-300 fill-amber-300" />
                    <span>Take Photo & Process</span>
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,image/jpeg,image/png,image/jpg"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleFilesSelected(e.target.files);
                  }}
                />
                <input
                  ref={nativeCameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleDeviceCameraCaptured}
                />
              </div>

              {/* Selected Files Queue */}
              {selectedFiles.length > 0 && (
                <div className="mt-6 text-left">
                  <h4 className="font-semibold text-slate-900 text-sm mb-3">Selected Files ({selectedFiles.length} ready):</h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-2">
                    {selectedFiles.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 text-sm">
                        <div className="flex items-center space-x-3 truncate">
                          <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                          <span className="font-medium text-slate-700 truncate">{item.file.name}</span>
                          <span className="text-xs text-slate-400">({(item.file.size / 1024).toFixed(1)} KB)</span>
                        </div>
                        <button
                          onClick={() => setSelectedFiles(selectedFiles.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600 transition p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-6 flex items-center justify-end space-x-3">
                    <button
                      onClick={() => setSelectedFiles([])}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                    >
                      Clear All
                    </button>
                    <button
                      disabled={isExtracting}
                      onClick={startExtraction}
                      className="inline-flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg text-sm font-medium shadow-sm transition disabled:opacity-50"
                    >
                      {isExtracting ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Extracting ({extractionProgress.current}/{extractionProgress.total})...</span>
                        </>
                      ) : (
                        <>
                          <span>Start AI Extraction</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* EXPORT & ACCOUNTING TAB */}
        {activeTab === 'export' && (
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
              <h3 className="text-lg font-bold text-slate-900 mb-2">Indian Accounting Software Integration & Export</h3>
              <p className="text-sm text-slate-500 mb-6">
                Export processed invoice data in formats fully compatible with Indian ERP and accounting software like Tally ERP / Tally Prime, Zoho Books, Marg ERP, and ClearTax.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Tally ERP */}
                <div className="border border-slate-200 rounded-xl p-5 flex flex-col justify-between hover:border-blue-500 transition">
                  <div>
                    <div className="bg-blue-50 text-blue-700 w-10 h-10 rounded-lg flex items-center justify-center font-bold mb-3">
                      T
                    </div>
                    <h4 className="font-bold text-slate-900 mb-1">Tally ERP / Prime</h4>
                    <p className="text-xs text-slate-500 mb-4">
                      Exports Excel with Voucher Type, Party Name, GSTIN, HSN/SAC, Taxable Value, CGST, SGST, IGST columns required for Tally Excel import.
                    </p>
                  </div>
                  <button
                    onClick={() => exportToExcel(invoices)}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2 rounded-lg text-sm font-medium transition shadow-sm"
                  >
                    Export for Tally (.xlsx)
                  </button>
                </div>

                {/* Zoho Books */}
                <div className="border border-slate-200 rounded-xl p-5 flex flex-col justify-between hover:border-emerald-500 transition">
                  <div>
                    <div className="bg-emerald-50 text-emerald-700 w-10 h-10 rounded-lg flex items-center justify-center font-bold mb-3">
                      Z
                    </div>
                    <h4 className="font-bold text-slate-900 mb-1">Zoho Books & Marg</h4>
                    <p className="text-xs text-slate-500 mb-4">
                      Standard CSV export mapped to bill items, Place of Supply, reverse charge status, and GST breakdown.
                    </p>
                  </div>
                  <button
                    onClick={() => exportToCSV(invoices)}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-lg text-sm font-medium transition shadow-sm"
                  >
                    Export CSV
                  </button>
                </div>

                {/* PDF Summary */}
                <div className="border border-slate-200 rounded-xl p-5 flex flex-col justify-between hover:border-indigo-500 transition">
                  <div>
                    <div className="bg-indigo-50 text-indigo-700 w-10 h-10 rounded-lg flex items-center justify-center font-bold mb-3">
                      PDF
                    </div>
                    <h4 className="font-bold text-slate-900 mb-1">GST Audit Summary PDF</h4>
                    <p className="text-xs text-slate-500 mb-4">
                      Complete audit summary report with invoice totals, tax rates, and verification status for chartered accountants.
                    </p>
                  </div>
                  <button
                    onClick={() => exportToPDF(invoices)}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-lg text-sm font-medium transition shadow-sm"
                  >
                    Download Audit PDF
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <h4 className="font-bold text-slate-900">Clear All Invoices</h4>
                <p className="text-xs text-slate-500">Remove all processed invoice records from local storage.</p>
              </div>
              <button
                onClick={() => {
                  if (confirm('Are you sure you want to clear all invoices?')) {
                    setInvoices([]);
                  }
                }}
                className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-sm font-medium transition"
              >
                Clear Data
              </button>
            </div>
          </div>
        )}

      </main>

      {/* EDIT MODAL */}
      {editingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6">
            <h3 className="text-lg font-bold text-slate-900 mb-4">Edit Invoice Details</h3>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice Number</label>
                  <input
                    type="text"
                    value={editingInvoice.invoiceNumber}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, invoiceNumber: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice Date</label>
                  <input
                    type="date"
                    value={editingInvoice.invoiceDate}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, invoiceDate: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier Name</label>
                  <input
                    type="text"
                    value={editingInvoice.supplierName}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, supplierName: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier GSTIN (15 chars)</label>
                  <input
                    type="text"
                    value={editingInvoice.supplierGstin}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, supplierGstin: e.target.value.toUpperCase() })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase font-mono"
                    maxLength={15}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Taxable Value (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingInvoice.taxableValue}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, taxableValue: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">GST Rate (%)</label>
                  <select
                    value={editingInvoice.gstRate}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, gstRate: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value={0}>0% (Exempt/Nil)</option>
                    <option value={5}>5%</option>
                    <option value={12}>12%</option>
                    <option value={18}>18%</option>
                    <option value={28}>28%</option>
                    <option value={40}>40%</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice Total (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingInvoice.invoiceTotal}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, invoiceTotal: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">CGST (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingInvoice.cgst}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, cgst: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">SGST (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingInvoice.sgst}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, sgst: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">IGST (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingInvoice.igst}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, igst: Number(e.target.value) })}
                    className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Place of Supply</label>
                  <input
                    type="text"
                    value={editingInvoice.placeOfSupply}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, placeOfSupply: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={editingInvoice.category}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, category: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="Raw Materials">Raw Materials</option>
                    <option value="Software & IT">Software & IT</option>
                    <option value="Office Supplies">Office Supplies</option>
                    <option value="Travel & Transport">Travel & Transport</option>
                    <option value="Utilities">Utilities</option>
                    <option value="Marketing">Marketing</option>
                    <option value="Professional Services">Professional Services</option>
                    <option value="Equipment">Equipment</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">HSN/SAC Code</label>
                  <input
                    type="text"
                    value={editingInvoice.hsnSacCode}
                    onChange={(e) => setEditingInvoice({ ...editingInvoice, hsnSacCode: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingInvoice(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium shadow-sm"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PREVIEW MODAL */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 flex flex-col">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">Original Invoice Preview: {previewInvoice.fileName}</h3>
              <button
                onClick={() => setPreviewInvoice(null)}
                className="text-slate-400 hover:text-slate-700 p-1 font-bold text-lg"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 flex items-center justify-center bg-slate-100 rounded-xl p-4 min-h-[400px]">
              {previewInvoice.mimeType?.includes('pdf') ? (
                <iframe src={previewInvoice.fileData} className="w-full h-[500px] rounded-lg border border-slate-300" title="PDF Preview" />
              ) : (
                <img src={previewInvoice.fileData} alt="Invoice Document" className="max-h-[500px] object-contain rounded-lg shadow-sm" />
              )}
            </div>
          </div>
        </div>
      )}

      {/* CAMERA MODAL */}
      {isCameraOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex flex-col items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl p-6 flex flex-col items-center">
            <div className="w-full flex items-center justify-between mb-4 pb-3 border-b border-slate-200">
              <div className="flex items-center space-x-2">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Laptop Camera Invoice Scanner</h3>
                  <p className="text-xs text-slate-500">Hold invoice in front of camera and ensure text & numbers are clear</p>
                </div>
              </div>
              <button
                onClick={stopCamera}
                className="text-slate-400 hover:text-slate-700 p-1 font-bold text-lg"
              >
                ✕
              </button>
            </div>

            <div className="relative w-full bg-slate-950 rounded-xl overflow-hidden min-h-[280px] md:aspect-video flex items-center justify-center mb-5 border border-slate-800">
              {cameraLoading ? (
                <div className="flex flex-col items-center justify-center text-slate-300 space-y-3 p-6 text-center">
                  <RefreshCw className="w-8 h-8 animate-spin text-indigo-400" />
                  <p className="text-sm font-medium">Connecting to laptop camera...</p>
                  <p className="text-xs text-slate-400">Please click 'Allow' if your browser prompts for camera access.</p>
                </div>
              ) : cameraError ? (
                <div className="flex flex-col items-center justify-center text-slate-200 space-y-4 p-6 text-center max-w-lg">
                  <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center border border-rose-500/30">
                    <AlertTriangle className="w-6 h-6 text-rose-400" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white mb-1">Camera Access Restricted in Preview</h4>
                    <p className="text-xs text-slate-300 leading-relaxed mb-1">
                      Web browsers often block direct webcam streaming inside embedded preview windows (iframes).
                    </p>
                    <p className="text-[11px] text-amber-300 font-medium">
                      You can instantly capture invoices using any of the two methods below:
                    </p>
                  </div>

                  {/* Immediate Action Solutions */}
                  <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        stopCamera();
                        nativeCameraInputRef.current?.click();
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold shadow-md transition cursor-pointer"
                    >
                      <Camera className="w-4 h-4 mr-1.5" />
                      <span>Take Photo via Camera App</span>
                    </button>

                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto inline-flex items-center justify-center px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                      <span>Open in Full Tab</span>
                    </a>

                    <button
                      type="button"
                      onClick={startCamera}
                      className="w-full sm:w-auto inline-flex items-center justify-center px-3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium border border-slate-700 transition cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1" />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {/* Viewfinder invoice alignment frame overlay */}
                  <div className="absolute inset-4 sm:inset-6 border-2 border-dashed border-white/60 rounded-lg pointer-events-none flex flex-col justify-between p-3">
                    <div className="flex justify-between items-center">
                      <span className="bg-emerald-600/90 text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider flex items-center shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse mr-1.5"></span>
                        Live Camera
                      </span>
                      <span className="text-white/80 text-[10px] bg-black/40 px-2 py-0.5 rounded backdrop-blur-xs">
                        Hold bill steady
                      </span>
                    </div>
                    <div className="text-center text-white/90 text-xs font-medium bg-black/50 py-1 px-3 rounded-full self-center backdrop-blur-xs">
                      Align bill / invoice within frame
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 w-full pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-500 flex items-center space-x-1.5 self-start sm:self-center">
                <Database className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Captured invoices auto-save to Cloud Database</span>
              </div>

              <div className="flex items-center space-x-2.5 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>

                {cameraError ? (
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      nativeCameraInputRef.current?.click();
                    }}
                    className="inline-flex items-center px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold shadow-md transition cursor-pointer"
                  >
                    <Camera className="w-4 h-4 mr-1.5" />
                    <span>Snap Photo (Camera App)</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={cameraLoading || !!cameraError}
                      onClick={capturePhoto}
                      className="inline-flex items-center px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium border border-slate-300 transition disabled:opacity-50 cursor-pointer"
                      title="Queue photo to process later with other files"
                    >
                      <Camera className="w-4 h-4 mr-1.5" />
                      <span>Snap & Queue</span>
                    </button>
                    <button
                      type="button"
                      disabled={cameraLoading || !!cameraError}
                      onClick={captureAndProcessLiveCamera}
                      className="inline-flex items-center px-5 py-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-lg text-sm font-semibold shadow-md hover:shadow-lg transition disabled:opacity-50 cursor-pointer"
                      title="Instantly snap frame and extract GST invoice details with AI"
                    >
                      <Zap className="w-4 h-4 mr-1.5 text-amber-300 fill-amber-300" />
                      <span>Snap & Process Invoice</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        Invoice Processing Tool (IPT) &bull; Built for Indian GST Accounting & Compliance &bull; Tally ERP, Zoho Books, & Marg compatible.
      </footer>
    </div>
  );
}
