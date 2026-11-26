import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Patient } from '../types';
import { supabase } from '../services/supabaseClient';
import { backblazeService } from '../services/backblaze';
import MapaOdontograma2D, {
  MapaOdontograma2DPatientMeta,
  MapaOdontograma2DStatusMessage,
  captureMapaOdontograma2DDataUrl,
  cargarEstadoJsonOdontograma2D,
  descargarEstadoJsonOdontograma2D,
  descargarMapaOdontograma2D,
  descargarMapaOdontograma2DPdf,
  generarPdfClinicoOdontograma2D,
  obtenerEstadoJsonOdontograma2D,
  obtenerSnapshotOdontograma2D,
  suscribirCambiosOdontograma2D,
} from './MapaOdontograma2D';

type Tool = 'black' | 'red' | 'blue' | 'green' | 'white' | 'circle-red' | 'circle-blue' | 'x-blue' | 'x-red';
type Surface = 'top' | 'bottom' | 'left' | 'right' | 'center';

interface ToothDetail {
  surfaces: { [key in Surface]?: string };
  mark?: 'circle-red' | 'circle-blue' | 'x-blue' | 'x-red';
}

interface ToothState {
  [toothId: number]: ToothDetail;
}

interface ClinicalComment {
  id: string;
  text: string;
  timestamp: string;
}

export interface OdontogramSessionStatus {
  patientName?: string;
  mode: '2d' | 'classic';
  hasUnsavedChanges: boolean;
}

interface OdontogramDigitalProps {
  patients: Patient[];
  onAssociateCapture?: (patientId: string, dataUrl: string, notes: string) => void | Promise<void>;
  onExit?: () => void;
  onMinimize?: () => void;
  isMinimized?: boolean;
  onSessionStatusChange?: (status: OdontogramSessionStatus) => void;
}

const normalizeDob2D = (raw?: string | null): string | null => {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
};

const getLocalTodayIso = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const buildPatientMeta2D = (patient?: Patient): MapaOdontograma2DPatientMeta | undefined => {
  if (!patient) return undefined;
  const dob = normalizeDob2D(patient.fecha_nacimiento);
  const examDate = getLocalTodayIso();
  let age: number | null =
    typeof patient.age === 'number' && patient.age > 0 && patient.age <= 120
      ? patient.age
      : null;

  if (dob) {
    const [by, bm, bd] = dob.split('-').map(Number);
    const [ey, em, ed] = examDate.split('-').map(Number);
    let computed = ey - by;
    if (em < bm || (em === bm && ed < bd)) computed -= 1;
    if (computed >= 0 && computed <= 120) age = computed;
  }

  return {
    patientName: patient.name || null,
    patientDob: dob,
    examDate,
    age,
    ...(patient.medicalFlags?.diabetes ? { diabetesStatus: 'present' as const } : {}),
  };
};

const parseObservaciones = (raw: unknown): Record<string, any> => {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, any>) : {};
};

type PendingUnsavedAction =
  | { type: 'select-patient'; patientId: string; description: string }
  | { type: 'switch-mode'; mode: '2d' | 'classic'; description: string }
  | { type: 'exit'; description: string }
  | { type: 'navigate'; targetButton: HTMLElement; description: string };

const OdontogramDigital: React.FC<OdontogramDigitalProps> = ({
  patients,
  onAssociateCapture,
  onExit,
  onMinimize,
  isMinimized = false,
  onSessionStatusChange,
}) => {
  const [odontogramMode, setOdontogramMode] = useState<'2d' | 'classic'>('2d');
  const [isCapturing2D, setIsCapturing2D] = useState(false);
  const [captureError2D, setCaptureError2D] = useState('');
  const [selectedPatientId2D, setSelectedPatientId2D] = useState('');
  const [saved2DPatientIds, setSaved2DPatientIds] = useState<Set<string>>(() => new Set());
  const [isLoadingPatient2D, setIsLoadingPatient2D] = useState(false);
  const [isQuickSaving2D, setIsQuickSaving2D] = useState(false);
  const [hasUnsavedChanges2D, setHasUnsavedChanges2D] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingUnsavedAction | null>(null);
  const [fallbackSavePatientId, setFallbackSavePatientId] = useState('');
  const [modalSaveError, setModalSaveError] = useState('');
  const [isSavingBeforeContinue, setIsSavingBeforeContinue] = useState(false);
  const [patient2DStatus, setPatient2DStatus] = useState<MapaOdontograma2DStatusMessage | null>(null);
  const [currentTool, setCurrentTool] = useState<Tool>('red');
  const [toothData, setToothData] = useState<ToothState>({});
  const [comments, setComments] = useState<ClinicalComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [showPatientModal, setShowPatientModal] = useState(false);
  const [searchPatient, setSearchPatient] = useState('');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [associateFormat2D, setAssociateFormat2D] = useState<'photo' | 'pdf'>('photo');
  const [isExportingPdf2D, setIsExportingPdf2D] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const patient2DReqRef = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const savedSnapshotRef = useRef('');
  const bypassNavGuardRef = useRef(false);

  const selectedPatient2D = useMemo(
    () => patients.find((p) => p.id === selectedPatientId2D),
    [patients, selectedPatientId2D]
  );

  useEffect(() => {
    if (odontogramMode !== '2d') return;
    let cancelled = false;

    supabase
      .from('pacientes_activos')
      .select('id, observaciones')
      .then(({ data }) => {
        if (cancelled || !data) return;
        const ids = new Set<string>();
        for (const row of data as Array<{ id: string; observaciones?: unknown }>) {
          const obs = parseObservaciones(row.observaciones);
          if (obs?.odontograma2D?.payload) {
            ids.add(row.id);
          }
        }
        setSaved2DPatientIds(ids);
      });

    return () => {
      cancelled = true;
    };
  }, [odontogramMode]);

  useEffect(() => {
    if (odontogramMode !== '2d') return;
    if (!savedSnapshotRef.current) {
      savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
    }
    const unsubscribe = suscribirCambiosOdontograma2D(() => {
      const current = obtenerSnapshotOdontograma2D();
      setHasUnsavedChanges2D(
        Boolean(savedSnapshotRef.current && current !== savedSnapshotRef.current)
      );
    });
    return unsubscribe;
  }, [odontogramMode]);

  useEffect(() => {
    onSessionStatusChange?.({
      patientName: selectedPatient2D?.name,
      mode: odontogramMode,
      hasUnsavedChanges: hasUnsavedChanges2D,
    });
  }, [onSessionStatusChange, selectedPatient2D?.name, odontogramMode, hasUnsavedChanges2D]);

  useEffect(() => {
    if (isMinimized) return;
    const rafId = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isMinimized]);

  useEffect(() => {
    if (isMinimized || odontogramMode !== '2d' || !hasUnsavedChanges2D) return;

    const handleDocumentClickCapture = (event: MouseEvent) => {
      if (bypassNavGuardRef.current || pendingAction || showPatientModal) return;
      const target = event.target as HTMLElement | null;
      const clickable = target?.closest('button, a') as HTMLElement | null;
      if (!clickable) return;
      if (rootRef.current?.contains(clickable)) return;
      if (!clickable.closest('aside')) return;
      const titleLower = (clickable.getAttribute('title') || '').toLowerCase();
      if (titleLower.includes('ocultar menú')) return;

      event.preventDefault();
      event.stopPropagation();
      setModalSaveError('');
      setFallbackSavePatientId(selectedPatientId2D || '');
      setPendingAction({
        type: 'navigate',
        targetButton: clickable,
        description: 'salir del odontograma hacia otra sección',
      });
    };

    document.addEventListener('click', handleDocumentClickCapture, true);
    return () => {
      document.removeEventListener('click', handleDocumentClickCapture, true);
    };
  }, [isMinimized, odontogramMode, hasUnsavedChanges2D, pendingAction, showPatientModal, selectedPatientId2D]);

  useEffect(() => {
    if (odontogramMode !== '2d' || !hasUnsavedChanges2D) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [odontogramMode, hasUnsavedChanges2D]);

  // Incrementado para mejor visibilidad y evitar que los números toquen el borde
  const toothBoxSize = 24; 

  const quadrants = [
    [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
    [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
    [85, 84, 83, 82, 81, 71, 72, 73, 74, 75],
    [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]
  ];

  const handleAction = (num: number, surface: Surface) => {
    setToothData(prev => {
      const current = prev[num] || { surfaces: {} };
      if (['circle-red', 'circle-blue', 'x-blue', 'x-red'].includes(currentTool)) {
        const newMark = current.mark === currentTool ? undefined : currentTool as any;
        return { ...prev, [num]: { ...current, mark: newMark } };
      } else if (currentTool === 'white') {
        return { ...prev, [num]: { surfaces: {}, mark: undefined } };
      } else {
        return { ...prev, [num]: { ...current, surfaces: { ...current.surfaces, [surface]: currentTool } } };
      }
    });
  };

  const handleAddComment = () => {
    if (!newComment.trim()) return;
    setComments([{ id: Math.random().toString(36).substr(2, 9), text: newComment, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }, ...comments]);
    setNewComment('');
  };

  const toggleVoiceRecording = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    if (isRecording) { recognitionRef.current?.stop(); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = 'es-ES';
    recognition.continuous = true;
    recognition.onstart = () => setIsRecording(true);
    recognition.onend = () => setIsRecording(false);
    recognition.onresult = (event: any) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) if (event.results[i].isFinal) transcript += event.results[i][0].transcript;
      if (transcript) setNewComment(prev => prev + (prev ? ' ' : '') + transcript);
    };
    recognitionRef.current = recognition;
    recognition.start();
  };

  const getColorHex = (color?: string) => {
    switch (color) {
      case 'black': return '#000000';
      case 'red': return '#991b1b'; 
      case 'blue': return '#1e3a8a'; 
      case 'green': return '#14532d'; 
      default: return 'transparent';
    }
  };

  const handleCapture = () => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 1000;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 48px Times New Roman, serif';
    ctx.textAlign = 'center';
    ctx.fillText('ODONTOGRAMA DIGITAL', c.width / 2, 80);
    
    const drawSize = 60; 
    const horizontalGap = 16;
    const rowGap = 180;
    const startY = 240;

    quadrants.forEach((fila, rowIndex) => {
      const rowWidth = fila.length * (drawSize + horizontalGap) - horizontalGap;
      const startX = (c.width - rowWidth) / 2;
      const y = startY + (rowIndex * rowGap);

      if (rowIndex === 2) {
        ctx.setLineDash([12, 6]);
        ctx.strokeStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(150, y - 50);
        ctx.lineTo(c.width - 150, y - 50);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      fila.forEach((num, colIndex) => {
        const x = startX + (colIndex * (drawSize + horizontalGap));
        const data = toothData[num] || { surfaces: {} };

        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 14px Inter';
        ctx.textAlign = 'center';
        ctx.fillText(num.toString(), x + drawSize / 2, y - 15);

        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x, y, drawSize, drawSize);

        const s = drawSize / 4;

        const drawSurf = (surf: Surface) => {
          const color = data.surfaces[surf];
          ctx.fillStyle = color ? getColorHex(color) : '#ffffff';
          ctx.strokeStyle = '#f1f5f9'; 
          ctx.lineWidth = 1;

          ctx.beginPath();
          if (surf === 'top') { ctx.moveTo(x, y); ctx.lineTo(x + drawSize, y); ctx.lineTo(x + drawSize - s, y + s); ctx.lineTo(x + s, y + s); }
          else if (surf === 'left') { ctx.moveTo(x, y); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s, y + drawSize - s); ctx.lineTo(x, y + drawSize); }
          else if (surf === 'right') { ctx.moveTo(x + drawSize, y); ctx.lineTo(x + drawSize - s, y + s); ctx.lineTo(x + drawSize - s, y + drawSize - s); ctx.lineTo(x + drawSize, y + drawSize); }
          else if (surf === 'bottom') { ctx.moveTo(x, y + drawSize); ctx.lineTo(x + s, y + drawSize - s); ctx.lineTo(x + drawSize - s, y + drawSize - s); ctx.lineTo(x + drawSize, y + drawSize); }
          else if (surf === 'center') { ctx.rect(x + s, y + s, drawSize - (s * 2), drawSize - (s * 2)); }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        };

        ['top', 'left', 'right', 'bottom', 'center'].forEach(s => drawSurf(s as Surface));

        if (data.mark === 'circle-red') { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x + drawSize / 2, y + drawSize / 2, drawSize / 2.2, 0, Math.PI * 2); ctx.stroke(); }
        if (data.mark === 'circle-blue') { ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x + drawSize / 2, y + drawSize / 2, drawSize / 2.2, 0, Math.PI * 2); ctx.stroke(); }
        if (data.mark === 'x-blue') { ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + drawSize, y + drawSize); ctx.moveTo(x + drawSize, y); ctx.lineTo(x, y + drawSize); ctx.stroke(); }
        if (data.mark === 'x-red') { ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + drawSize, y + drawSize); ctx.moveTo(x + drawSize, y); ctx.lineTo(x, y + drawSize); ctx.stroke(); }
      });
    });

    setCapturedImage(c.toDataURL('image/png'));
    setShowPatientModal(true);
  };

  const uploadBrandedPdfToBackblaze = async (
    patient: Patient,
    chartPngDataUrl?: string
  ): Promise<string | undefined> => {
    try {
      const clinicalNotes = comments.map((c) => c.text).join(' | ');
      const { pdfDataUrl } = await generarPdfClinicoOdontograma2D({
        patientName: patient.name,
        patientDob: normalizeDob2D(patient.fecha_nacimiento) || undefined,
        patientDni: patient.dni,
        clinicalNotes,
        chartPngDataUrl,
        download: false,
      });
      const uploadRes = await backblazeService.uploadClinicalImage({
        dataUrl: pdfDataUrl,
        patientId: patient.id,
        patientName: patient.name,
        label: 'PDF Odontograma 2D',
        mimeType: 'application/pdf',
      });
      if (uploadRes?.url && uploadRes.url.startsWith('http')) {
        return uploadRes.url;
      }
    } catch (err) {
      console.warn('[Odontograma2D] No se pudo respaldar el PDF en Backblaze B2:', err);
    }
    return undefined;
  };

  const save2DJsonToPatient = async (
    patientId: string,
    options?: { pdfUrl?: string }
  ) => {
    const payload = obtenerEstadoJsonOdontograma2D();
    const { data: current, error: readErr } = await supabase
      .from('pacientes')
      .select('observaciones')
      .eq('id', patientId)
      .single();
    if (readErr) throw readErr;

    const currentObs = parseObservaciones(current?.observaciones);
    const { odontograma2DHistory: _omitLegacyHistory, ...restObs } = currentObs;
    const savedAt = new Date().toISOString();

    const nextObs = {
      ...restObs,
      odontograma2D: {
        savedAt,
        payload,
        ...(options?.pdfUrl ? { pdfUrl: options.pdfUrl } : {}),
      },
    };

    const { error: writeErr } = await supabase
      .from('pacientes')
      .update({ observaciones: nextObs })
      .eq('id', patientId);
    if (writeErr) throw writeErr;

    setSaved2DPatientIds((prev) => {
      const next = new Set(prev);
      next.add(patientId);
      return next;
    });
    savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
    setHasUnsavedChanges2D(false);
  };

  const executeSelectPatient2D = useCallback(async (patientId: string) => {
    const reqId = ++patient2DReqRef.current;
    setSelectedPatientId2D(patientId);
    setCaptureError2D('');

    if (!patientId) {
      cargarEstadoJsonOdontograma2D();
      savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
      setHasUnsavedChanges2D(false);
      setPatient2DStatus(null);
      return;
    }

    const patient = patients.find((p) => p.id === patientId);
    const patientMeta = buildPatientMeta2D(patient);

    setIsLoadingPatient2D(true);
    setPatient2DStatus({ text: 'Cargando…', tone: 'info' });
    try {
      const { data, error } = await supabase
        .from('pacientes')
        .select('observaciones')
        .eq('id', patientId)
        .single();

      if (reqId !== patient2DReqRef.current) return;
      if (error) throw error;

      const obs = parseObservaciones(data?.observaciones);
      if (obs?.odontograma2DHistory) {
        // Purgar historial antiguo en la base de datos para ahorrar espacio
        const { odontograma2DHistory: _legacy, ...cleanedObs } = obs;
        void supabase.from('pacientes').update({ observaciones: cleanedObs }).eq('id', patientId);
      }

      const savedEntry = obs?.odontograma2D;
      if (savedEntry?.payload) {
        cargarEstadoJsonOdontograma2D(savedEntry.payload, patientMeta);
        savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
        setHasUnsavedChanges2D(false);
        setSaved2DPatientIds((prev) => {
          const next = new Set(prev);
          next.add(patientId);
          return next;
        });
        setPatient2DStatus({ text: '✓ Cargada', tone: 'success' });
      } else {
        cargarEstadoJsonOdontograma2D(undefined, patientMeta);
        savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
        setHasUnsavedChanges2D(false);
        setPatient2DStatus({ text: '✓ Cargada', tone: 'success' });
      }
    } catch {
      if (reqId !== patient2DReqRef.current) return;
      cargarEstadoJsonOdontograma2D(undefined, patientMeta);
      savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
      setHasUnsavedChanges2D(false);
      setPatient2DStatus({ text: 'Error al cargar', tone: 'error' });
    } finally {
      if (reqId === patient2DReqRef.current) {
        setIsLoadingPatient2D(false);
      }
    }
  }, [patients]);

  const handleSelectPatient2D = (patientId: string) => {
    if (patientId === selectedPatientId2D) return;
    if (odontogramMode === '2d' && hasUnsavedChanges2D) {
      setModalSaveError('');
      setFallbackSavePatientId(selectedPatientId2D || '');
      setPendingAction({
        type: 'select-patient',
        patientId,
        description: patientId ? 'cambiar de paciente' : 'limpiar el odontograma',
      });
      return;
    }
    void executeSelectPatient2D(patientId);
  };

  const handleExitRequest = () => {
    if (odontogramMode === '2d' && hasUnsavedChanges2D) {
      setModalSaveError('');
      setFallbackSavePatientId(selectedPatientId2D || '');
      setPendingAction({
        type: 'exit',
        description: 'salir del odontograma hacia la clínica',
      });
      return;
    }
    if (onExit) onExit();
  };

  const handleModeChangeRequest = (nextMode: '2d' | 'classic') => {
    if (nextMode === odontogramMode) return;
    if (odontogramMode === '2d' && hasUnsavedChanges2D) {
      setModalSaveError('');
      setFallbackSavePatientId(selectedPatientId2D || '');
      setPendingAction({
        type: 'switch-mode',
        mode: nextMode,
        description: 'cambiar al modo Clásico',
      });
      return;
    }
    setOdontogramMode(nextMode);
  };

  const handleQuickDownloadPdf2D = async () => {
    setCaptureError2D('');
    const ok = await handleDownloadPdf2D(
      selectedPatient2D?.name,
      normalizeDob2D(selectedPatient2D?.fecha_nacimiento) || undefined,
      selectedPatient2D?.dni
    );
    if (ok) {
      setPatient2DStatus({
        text: '✓ PDF descargado',
        tone: 'success',
      });
    }
  };

  const save2DFullForPatient = async (patient: Patient): Promise<{ pdfBackedUp: boolean }> => {
    const dataUrl = await captureMapaOdontograma2DDataUrl();
    const pdfUrl = await uploadBrandedPdfToBackblaze(patient, dataUrl);
    await save2DJsonToPatient(patient.id, { pdfUrl });

    const baseNotes = comments.map((c) => c.text).join(' | ');
    if (onAssociateCapture) {
      await onAssociateCapture(
        patient.id,
        dataUrl,
        baseNotes ? `[Odontograma 2D] ${baseNotes}` : 'Odontograma 2D'
      );
    }
    return { pdfBackedUp: Boolean(pdfUrl) };
  };

  const handleQuickSave2D = async () => {
    if (!selectedPatientId2D) {
      setPatient2DStatus({ text: 'Elige un paciente primero', tone: 'error' });
      await handleCapture2D();
      return;
    }

    const patient = patients.find((p) => p.id === selectedPatientId2D);
    if (!patient) return;

    setIsQuickSaving2D(true);
    setCaptureError2D('');
    setPatient2DStatus({ text: 'Guardando…', tone: 'info' });

    try {
      await save2DFullForPatient(patient);
      setPatient2DStatus({
        text: '✓ Guardado',
        tone: 'success',
      });
    } catch {
      setPatient2DStatus({ text: 'Error al guardar', tone: 'error' });
      setCaptureError2D(
        'No se pudo guardar el odontograma 2D del paciente. Verifica la conexión y vuelve a intentar.'
      );
    } finally {
      setIsQuickSaving2D(false);
    }
  };

  const runPendingAction = async (action: PendingUnsavedAction) => {
    setPendingAction(null);
    setModalSaveError('');
    if (action.type === 'select-patient') {
      await executeSelectPatient2D(action.patientId);
    } else if (action.type === 'switch-mode') {
      setOdontogramMode(action.mode);
    } else if (action.type === 'exit') {
      if (onExit) onExit();
    } else if (action.type === 'navigate') {
      bypassNavGuardRef.current = true;
      setHasUnsavedChanges2D(false);
      window.setTimeout(() => {
        action.targetButton.click();
        bypassNavGuardRef.current = false;
      }, 0);
    }
  };

  const handleConfirmSaveAndContinue = async () => {
    if (!pendingAction) return;
    const targetPatientId = selectedPatientId2D || fallbackSavePatientId;
    const patient = patients.find((p) => p.id === targetPatientId);
    if (!patient) {
      setModalSaveError('Selecciona a qué paciente deseas guardar los cambios.');
      return;
    }

    setIsSavingBeforeContinue(true);
    setModalSaveError('');
    try {
      await save2DFullForPatient(patient);
      setPatient2DStatus({
        text: '✓ Guardado',
        tone: 'success',
      });
      await runPendingAction(pendingAction);
    } catch {
      setModalSaveError('No se pudo guardar en este momento. Intenta de nuevo.');
    } finally {
      setIsSavingBeforeContinue(false);
    }
  };

  const handleConfirmDiscardAndContinue = async () => {
    if (!pendingAction) return;
    savedSnapshotRef.current = obtenerSnapshotOdontograma2D();
    setHasUnsavedChanges2D(false);
    await runPendingAction(pendingAction);
  };

  const handleCapture2D = async () => {
    setIsCapturing2D(true);
    setCaptureError2D('');
    try {
      const dataUrl = await captureMapaOdontograma2DDataUrl();
      setCapturedImage(dataUrl);
      setShowPatientModal(true);
    } catch {
      try {
        await descargarMapaOdontograma2D();
      } catch {
        setCaptureError2D('No se pudo capturar el mapa 2D. Espera a que se muestre el odontograma y vuelve a intentar.');
      }
    } finally {
      setIsCapturing2D(false);
    }
  };

  const handleDownloadPreview = () => {
    if (!capturedImage) return;
    const link = document.createElement('a');
    link.href = capturedImage;
    link.download = `Odontograma2D_${Date.now()}.png`;
    link.click();
  };

  const handleDownloadPdf2D = async (
    patientName?: string,
    patientDob?: string,
    patientDni?: string
  ): Promise<boolean> => {
    setIsExportingPdf2D(true);
    try {
      const clinicalNotes = comments.map((c) => c.text).join(' | ');
      await descargarMapaOdontograma2DPdf(
        patientName || selectedPatient2D?.name,
        patientDob || normalizeDob2D(selectedPatient2D?.fecha_nacimiento) || undefined,
        patientDni || selectedPatient2D?.dni,
        clinicalNotes
      );
      return true;
    } catch {
      setCaptureError2D('No se pudo generar el PDF del odontograma 2D.');
      return false;
    } finally {
      setIsExportingPdf2D(false);
    }
  };

  const handleAssociate = async (patient: Patient) => {
    const baseNotes = comments.map(c => c.text).join(' | ');
    if (odontogramMode === '2d') {
      const pdfUrl = await uploadBrandedPdfToBackblaze(patient, capturedImage || undefined);
      try {
        await save2DJsonToPatient(patient.id, { pdfUrl });
        setSelectedPatientId2D(patient.id);
        setPatient2DStatus({
          text: '✓ Guardado',
          tone: 'success',
        });
      } catch {
        setPatient2DStatus({
          text: 'Error al guardar JSON',
          tone: 'error',
        });
      }
    }

    if (odontogramMode === '2d' && associateFormat2D === 'pdf') {
      await handleDownloadPdf2D(
        patient.name,
        normalizeDob2D(patient.fecha_nacimiento) || undefined,
        patient.dni
      );
      setShowPatientModal(false);
      return;
    }

    if (onAssociateCapture && capturedImage) {
      await onAssociateCapture(
        patient.id,
        capturedImage,
        odontogramMode === '2d'
          ? (baseNotes ? `[Odontograma 2D] ${baseNotes}` : 'Odontograma 2D')
          : baseNotes
      );
      setShowPatientModal(false);
    }
  };

  const registroClinicoCard = (
    <div className={`bg-white dark:bg-slate-900 rounded-[40px] p-6 lg:p-8 border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col ${odontogramMode === 'classic' ? 'min-h-[700px] max-h-[850px]' : ''}`}>
      <div className="flex items-center gap-4 mb-6">
        <div className="size-10 bg-amber-500/10 text-amber-500 rounded-xl flex items-center justify-center">
           <span className="material-symbols-outlined">edit_document</span>
        </div>
        <h3 className="text-xl font-black text-slate-900 dark:text-white uppercase tracking-tighter leading-none">Registro Clínico</h3>
      </div>
      
      <div className="relative mb-6 bg-slate-50 dark:bg-slate-800 rounded-[28px] p-2 shadow-inner focus-within:ring-4 ring-primary/10 transition-all border border-slate-100 dark:border-slate-700">
        <textarea 
          className={`w-full ${odontogramMode === '2d' ? 'h-24' : 'h-36'} bg-transparent border-none p-5 text-[15px] font-bold text-slate-700 dark:text-slate-300 focus:ring-0 resize-none placeholder:text-slate-400`} 
          placeholder="Escribir hallazgos detectados o diagnóstico de la sesión..." 
          value={newComment} 
          onChange={e=>setNewComment(e.target.value)} 
        />
        <div className="flex justify-end p-3 gap-3">
          <button 
            onClick={toggleVoiceRecording} 
            className={`size-12 rounded-2xl flex items-center justify-center shadow-lg transition-all ${isRecording ? 'bg-red-500 text-white animate-pulse' : 'bg-white dark:bg-slate-700 text-slate-400 hover:text-primary'}`} 
            title="Dictado por voz"
          >
            <span className="material-symbols-outlined text-2xl">mic</span>
          </button>
          <button 
            onClick={handleAddComment} 
            className="h-12 px-8 bg-primary text-white rounded-2xl font-black text-[11px] uppercase tracking-widest shadow-xl hover:bg-blue-700 active:scale-95 transition-all border-b-4 border-blue-800"
          >
            REGISTRAR NOTA
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto scrollbar-hide pr-2 max-h-[360px]">
        {comments.map(c => (
          <div key={c.id} className="p-5 bg-slate-50/50 dark:bg-slate-800/40 rounded-[28px] border border-white dark:border-slate-700 group hover:border-primary/30 transition-all shadow-sm">
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center gap-2">
                <div className="size-2 bg-primary rounded-full"></div>
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{c.timestamp}</span>
              </div>
              <button onClick={()=>setComments(prev=>prev.filter(x=>x.id!==c.id))} className="text-red-300 opacity-0 group-hover:opacity-100 hover:text-red-500 transition-all"><span className="material-symbols-outlined text-base">delete</span></button>
            </div>
            <p className="text-[15px] font-medium text-slate-800 dark:text-slate-300 italic leading-relaxed">"{c.text}"</p>
          </div>
        ))}
        {comments.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 opacity-20 grayscale text-center">
             <span className="material-symbols-outlined text-[52px]">list_alt</span>
             <p className="text-[11px] font-black uppercase tracking-widest mt-3">Sin observaciones registradas</p>
          </div>
        )}
      </div>
    </div>
  );

  const effectivePatient2DStatus = useMemo<MapaOdontograma2DStatusMessage | null>(() => {
    if (isQuickSaving2D || isLoadingPatient2D) return patient2DStatus;
    if (hasUnsavedChanges2D) {
      return { text: '● Cambios sin guardar', tone: 'warning' };
    }
    return patient2DStatus;
  }, [hasUnsavedChanges2D, isQuickSaving2D, isLoadingPatient2D, patient2DStatus]);

  return (
    <div
      ref={rootRef}
      className={`p-1.5 sm:p-2 w-full flex flex-col gap-2 animate-in fade-in duration-500 dark:bg-slate-950 transition-all ${
        odontogramMode === '2d'
          ? 'min-h-full min-[1121px]:h-full min-[1121px]:max-h-screen min-[1121px]:overflow-hidden pb-2'
          : 'min-h-full pb-6'
      }`}
    >
      <div className="flex flex-wrap justify-between items-center gap-2 px-1 shrink-0">
        <div className="flex items-center gap-2">
          {onExit && (
            <button
              type="button"
              onClick={handleExitRequest}
              className="h-9 px-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-extrabold text-[11px] uppercase tracking-wider flex items-center gap-1.5 hover:bg-rose-600 hover:text-white hover:border-rose-600 shadow-sm transition-all cursor-pointer shrink-0"
              title="Salir del odontograma y cerrar sesión actual"
            >
              <span className="material-symbols-outlined text-base">arrow_back</span>
              <span>Volver</span>
            </button>
          )}
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              className="h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 border border-amber-600 text-white font-extrabold text-[11px] uppercase tracking-wider flex items-center gap-1.5 shadow-sm shadow-amber-500/20 active:scale-95 transition-all cursor-pointer shrink-0"
              title="Minimizar odontograma para avanzar otros pacientes sin perder cambios"
            >
              <span className="material-symbols-outlined text-base">minimize</span>
              <span>Minimizar</span>
            </button>
          )}
          <div className="size-9 bg-primary/10 rounded-xl flex items-center justify-center text-primary shadow-inner">
            <span className="material-symbols-outlined text-xl">dentistry</span>
          </div>
          <div className="leading-none">
            <h2 className="text-base lg:text-xl font-black tracking-tighter text-slate-900 dark:text-white uppercase">ODONTOGRAMA DIGITAL</h2>
          </div>
        </div>
        
        <div className="flex flex-wrap items-center justify-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-xl border border-slate-300/80 dark:border-slate-700 shadow-inner">
            <button
              type="button"
              onClick={() => handleModeChangeRequest('2d')}
              className={`h-8 px-3 rounded-lg font-black text-[11px] uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                odontogramMode === '2d'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                  : 'text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-950/40'
              }`}
            >
              <span className="material-symbols-outlined text-sm">grid_view</span>
              Mapa 2D
            </button>
            <button
              type="button"
              onClick={() => handleModeChangeRequest('classic')}
              className={`h-8 px-3 rounded-lg font-black text-[11px] uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                odontogramMode === 'classic'
                  ? 'bg-violet-600 text-white shadow-md shadow-violet-600/25'
                  : 'text-violet-700 dark:text-violet-300 hover:bg-violet-100/80 dark:hover:bg-violet-950/40'
              }`}
            >
              <span className="material-symbols-outlined text-sm">apps</span>
              Clásico
            </button>
          </div>

          {odontogramMode === 'classic' && (
            <button
              type="button"
              onClick={handleCapture}
              className="h-9 px-4 bg-emerald-600 text-white rounded-xl font-black text-[11px] uppercase tracking-widest shadow-lg shadow-emerald-600/20 flex items-center gap-1.5 hover:bg-emerald-700 active:scale-95 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">photo_camera</span>
              <span>CAPTURAR MAPA</span>
            </button>
          )}
        </div>
      </div>

      {odontogramMode === '2d' && captureError2D && (
        <div role="alert" className="px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold shrink-0">
          {captureError2D}
        </div>
      )}

      {odontogramMode === '2d' ? (
        <div className="w-full min-[1121px]:flex-1 min-[1121px]:min-h-0 flex flex-col">
          <div className="w-full min-[1121px]:flex-1 min-[1121px]:min-h-0 flex flex-col bg-white rounded-[24px] p-1 border border-slate-200 shadow-2xl min-[1121px]:overflow-hidden">
            <MapaOdontograma2D
              darkMode={false}
              showCaptureButton={false}
              onRequestExport={handleCapture2D}
              onExitOdontogram={onExit ? handleExitRequest : undefined}
              patients={patients}
              selectedPatientId={selectedPatientId2D}
              onSelectPatient={handleSelectPatient2D}
              onQuickSavePatient={handleQuickSave2D}
              onDownloadPdf={handleQuickDownloadPdf2D}
              isQuickSaving={isQuickSaving2D}
              isDownloadingPdf={isExportingPdf2D}
              isLoadingPatient={isLoadingPatient2D}
              patientStatusMessage={effectivePatient2DStatus}
              savedPatientIds={saved2DPatientIds}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-8 items-start">
          <div className="col-span-12 lg:col-span-8 bg-slate-100/40 dark:bg-slate-900/50 rounded-[56px] p-8 border border-slate-200/60 dark:border-slate-800 flex flex-col items-center justify-center min-h-[700px] overflow-hidden shadow-inner">
            <div className="flex flex-wrap items-center justify-center gap-3 bg-white dark:bg-slate-800 p-4 rounded-[32px] border border-slate-200 dark:border-slate-700 shadow-2xl mb-12">
              {[
                { id: 'black', color: 'bg-black', label: 'AUSENTE' },
                { id: 'red', color: 'bg-[#991b1b]', label: 'CARIES' },
                { id: 'blue', color: 'bg-[#1e3a8a]', label: 'TRATAMIENTO' },
                { id: 'green', color: 'bg-[#14532d]', label: 'SELLANTE' }
              ].map(tool => (
                <button 
                  key={tool.id} 
                  onClick={() => setCurrentTool(tool.id as Tool)} 
                  className={`size-11 rounded-xl transition-all border-4 ${currentTool === tool.id ? 'border-primary scale-110 shadow-lg' : 'border-transparent opacity-60 hover:opacity-100'} ${tool.color}`} 
                  title={tool.label}
                />
              ))}
              <div className="w-px h-10 bg-slate-200 dark:bg-slate-700 mx-2"></div>
              <button onClick={() => setCurrentTool('circle-red')} className={`size-11 rounded-xl bg-white dark:bg-slate-700 border-2 flex items-center justify-center transition-all ${currentTool === 'circle-red' ? 'border-primary scale-110 shadow-lg' : 'opacity-60 hover:opacity-100'}`} title="Círculo Rojo"><div className="size-6 rounded-full border-2 border-[#991b1b]"></div></button>
              <button onClick={() => setCurrentTool('circle-blue')} className={`size-11 rounded-xl bg-white dark:bg-slate-700 border-2 flex items-center justify-center transition-all ${currentTool === 'circle-blue' ? 'border-primary scale-110 shadow-lg' : 'opacity-60 hover:opacity-100'}`} title="Círculo Azul"><div className="size-6 rounded-full border-2 border-[#1e3a8a]"></div></button>
              <button onClick={() => setCurrentTool('x-red')} className={`size-11 rounded-xl bg-white dark:bg-slate-700 border-2 flex items-center justify-center transition-all ${currentTool === 'x-red' ? 'border-primary scale-110 shadow-lg' : 'opacity-60 hover:opacity-100'}`} title="Aspa Roja"><span className="material-symbols-outlined text-red-700 text-2xl font-black leading-none">close</span></button>
              <button onClick={() => setCurrentTool('x-blue')} className={`size-11 rounded-xl bg-white dark:bg-slate-700 border-2 flex items-center justify-center transition-all ${currentTool === 'x-blue' ? 'border-primary scale-110 shadow-lg' : 'opacity-60 hover:opacity-100'}`} title="Marca X Azul"><span className="material-symbols-outlined text-blue-800 text-2xl font-black leading-none">close</span></button>
              <button onClick={() => setCurrentTool('white')} className={`size-11 rounded-xl bg-white dark:bg-slate-700 border-2 flex items-center justify-center transition-all ${currentTool === 'white' ? 'border-primary scale-110 shadow-lg' : 'opacity-60 hover:opacity-100'}`} title="Borrador"><span className="material-symbols-outlined text-rose-500 text-2xl font-black">ink_eraser</span></button>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-[64px] p-12 lg:p-20 w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-x-auto scrollbar-hide flex items-center justify-center">
              <div className="flex flex-col gap-12 items-center">
                {quadrants.map((fila, rowIndex) => (
                  <div key={rowIndex} className={`flex justify-center gap-3 ${rowIndex === 2 ? 'mt-12 border-t border-dashed border-slate-200 dark:border-slate-700 pt-12' : ''}`}>
                    {fila.map(num => {
                      const data = toothData[num] || { surfaces: {} };
                      return (
                        <div key={num} className="flex flex-col items-center gap-2.5 group relative">
                          <span className="text-[10px] font-black text-slate-400 dark:text-slate-600 leading-none group-hover:text-primary transition-colors tracking-tighter">{num}</span>
                          <div 
                            className="relative bg-white dark:bg-slate-800 border-[2px] border-slate-950 dark:border-slate-700 rounded shadow-sm cursor-crosshair group-hover:scale-[3.8] group-hover:z-[100] group-hover:shadow-2xl group-hover:rounded-md duration-300 transition-transform" 
                            style={{ width: toothBoxSize, height: toothBoxSize }}
                          >
                            <div onClick={() => handleAction(num, 'top')} className="absolute top-0 left-0 w-full h-[30%] hover:brightness-90 border-b border-white/20 dark:border-slate-900/20" style={{ clipPath: 'polygon(0 0, 100% 0, 75% 100%, 25% 100%)', backgroundColor: getColorHex(data.surfaces.top) }} />
                            <div onClick={() => handleAction(num, 'left')} className="absolute top-0 left-0 w-[30%] h-full hover:brightness-90 border-r border-white/20 dark:border-slate-900/20" style={{ clipPath: 'polygon(0 0, 100% 25%, 100% 75%, 0 100%)', backgroundColor: getColorHex(data.surfaces.left) }} />
                            <div onClick={() => handleAction(num, 'center')} className="absolute top-[30%] left-[30%] w-[40%] h-[40%] border-[1px] border-white/30 dark:border-slate-950/30 z-10 hover:brightness-90 shadow-inner" style={{ backgroundColor: getColorHex(data.surfaces.center) }} />
                            <div onClick={() => handleAction(num, 'right')} className="absolute top-0 right-0 w-[30%] h-full hover:brightness-90 border-l border-white/20 dark:border-slate-900/20" style={{ clipPath: 'polygon(0 25%, 100% 0, 100% 100%, 0 75%)', backgroundColor: getColorHex(data.surfaces.right) }} />
                            <div onClick={() => handleAction(num, 'bottom')} className="absolute bottom-0 left-0 w-full h-[30%] hover:brightness-90 border-t border-white/20 dark:border-slate-900/20" style={{ clipPath: 'polygon(25% 0, 75% 0, 100% 100%, 0 100%)', backgroundColor: getColorHex(data.surfaces.bottom) }} />
                            
                            {data.mark && (
                              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                 {data.mark === 'circle-red' && <div className="size-[85%] border-[1.5px] border-[#ef4444] rounded-full"></div>}
                                 {data.mark === 'circle-blue' && <div className="size-[85%] border-[1.5px] border-[#3b82f6] rounded-full"></div>}
                                 {data.mark === 'x-blue' && <span className="material-symbols-outlined text-[#3b82f6] text-[20px] font-black leading-none">close</span>}
                                 {data.mark === 'x-red' && <span className="material-symbols-outlined text-[#ef4444] text-[20px] font-black leading-none">close</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="col-span-12 lg:col-span-4 space-y-6">
            {registroClinicoCard}
          </div>
        </div>
      )}

      {showPatientModal && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 sm:p-6 bg-slate-950/90 backdrop-blur-md animate-in fade-in duration-300">
           <div className="bg-white dark:bg-slate-900 w-full max-w-5xl max-h-[92vh] rounded-[40px] shadow-[0_0_100px_rgba(0,0,0,0.5)] overflow-y-auto p-6 sm:p-8 flex flex-col items-center border-4 border-white/10">
              <div className="w-full flex flex-wrap justify-between items-center gap-4 mb-6">
                 <div className="flex items-center gap-4">
                    <div className="size-12 bg-emerald-500/10 text-emerald-500 rounded-2xl flex items-center justify-center shadow-inner">
                      <span className="material-symbols-outlined text-3xl">task_alt</span>
                    </div>
                    <div>
                       <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white uppercase tracking-tighter leading-none">
                         {odontogramMode === '2d' ? 'Descargar o Asociar Odontograma 2D' : 'Guardar en Ficha Clínica'}
                       </h3>
                       <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">
                         SELECCIONE EL FORMATO Y EL PACIENTE CORRESPONDIENTE
                       </p>
                    </div>
                 </div>
                 <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadPreview}
                      className="h-10 px-4 bg-primary/10 text-primary rounded-xl flex items-center gap-2 text-xs font-black uppercase tracking-wider hover:bg-primary hover:text-white transition-all shadow-sm"
                      title="Descargar Foto PNG"
                    >
                      <span className="material-symbols-outlined text-lg">image</span>
                      Foto PNG
                    </button>
                    {odontogramMode === '2d' && (
                      <>
                        <button
                          type="button"
                          disabled={isExportingPdf2D}
                          onClick={() => handleDownloadPdf2D()}
                          className="h-10 px-4 bg-rose-500/10 text-rose-600 rounded-xl flex items-center gap-2 text-xs font-black uppercase tracking-wider hover:bg-rose-600 hover:text-white disabled:opacity-50 transition-all shadow-sm"
                          title="Descargar Reporte PDF"
                        >
                          <span className="material-symbols-outlined text-lg">picture_as_pdf</span>
                          {isExportingPdf2D ? 'Generando PDF…' : 'PDF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => descargarEstadoJsonOdontograma2D(selectedPatient2D?.name)}
                          className="h-10 px-4 bg-amber-500/15 text-amber-700 rounded-xl flex items-center gap-2 text-xs font-black uppercase tracking-wider hover:bg-amber-600 hover:text-white transition-all shadow-sm"
                          title="Descargar archivo editable JSON para volver a cargarlo después"
                        >
                          <span className="material-symbols-outlined text-lg">data_object</span>
                          Editable .JSON
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowPatientModal(false)}
                      className="size-10 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded-xl flex items-center justify-center hover:bg-red-500 hover:text-white transition-all"
                      aria-label="Cerrar"
                    >
                      <span className="material-symbols-outlined text-xl">close</span>
                    </button>
                 </div>
              </div>

              <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
                 <div className="lg:col-span-7 flex flex-col gap-4">
                   <div className="bg-slate-50 dark:bg-slate-800 rounded-[28px] p-4 border-2 border-slate-200 dark:border-slate-700 shadow-inner flex items-center justify-center overflow-hidden h-[360px] sm:h-[420px]">
                      <img src={capturedImage!} className="max-w-full max-h-full object-contain rounded-2xl shadow-lg bg-white" alt="Preview Odontograma" />
                   </div>
                   {odontogramMode === '2d' && (
                     <div className="p-4 rounded-2xl bg-blue-50 dark:bg-slate-800/80 border border-blue-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
                       <p className="font-black text-blue-900 dark:text-blue-300 uppercase tracking-wide flex items-center gap-1.5">
                         <span className="material-symbols-outlined text-base">info</span>
                         Backblaze B2 y recarga editable
                       </p>
                       <p className="leading-relaxed">
                         <strong>Foto PNG</strong> se sube directo a la galería del paciente en Backblaze B2. El <strong>PDF</strong> es un documento visual para imprimir o archivar manualmente en Backblaze, pero <strong>no es editable</strong>.
                       </p>
                       <p className="leading-relaxed">
                         Para descargarlo desde Backblaze y <strong>volverlo a incluir editable</strong> en este Odontograma 2D, guarda el archivo <strong>Editable .JSON</strong> y ábrelo con el botón azul <strong>Cargar (.json)</strong>.
                       </p>
                     </div>
                   )}
                 </div>
                 <div className="lg:col-span-5 flex flex-col min-h-[420px] max-h-[540px]">
                    {odontogramMode === '2d' && (
                      <div className="mb-4 p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2.5">
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                          Al hacer clic en un paciente, asociar como:
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setAssociateFormat2D('photo')}
                            className={`h-10 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border-2 transition-all ${
                              associateFormat2D === 'photo'
                                ? 'bg-emerald-600 text-white border-emerald-700 shadow-md'
                                : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-600'
                            }`}
                          >
                            <span className="material-symbols-outlined text-base">photo_camera</span>
                            Foto (PNG)
                          </button>
                          <button
                            type="button"
                            onClick={() => setAssociateFormat2D('pdf')}
                            className={`h-10 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border-2 transition-all ${
                              associateFormat2D === 'pdf'
                                ? 'bg-rose-600 text-white border-rose-700 shadow-md'
                                : 'bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-200 border-slate-200 dark:border-slate-600'
                            }`}
                          >
                            <span className="material-symbols-outlined text-base">picture_as_pdf</span>
                            PDF Clínico
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="relative mb-3">
                      <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">search</span>
                      <input 
                        type="text" 
                        placeholder="Buscar paciente por nombre o ID..." 
                        className="w-full h-12 bg-slate-100 dark:bg-slate-800 border-none rounded-2xl pl-12 pr-4 text-sm font-bold focus:ring-4 ring-primary/20 transition-all shadow-inner dark:text-white" 
                        value={searchPatient} 
                        onChange={e=>setSearchPatient(e.target.value)} 
                      />
                    </div>
                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 scrollbar-hide">
                      {patients
                        .filter(p=>p.name.toLowerCase().includes(searchPatient.toLowerCase()) || p.id.includes(searchPatient))
                        .sort((a, b) => (a.id === selectedPatientId2D ? -1 : b.id === selectedPatientId2D ? 1 : 0))
                        .map(p => (
                        <button 
                          key={p.id} 
                          type="button"
                          onClick={() => handleAssociate(p)} 
                          className={`w-full flex items-center gap-3.5 p-3.5 rounded-2xl text-left transition-all group border-2 shadow-sm ${
                            p.id === selectedPatientId2D
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 hover:bg-emerald-100/70'
                              : 'bg-slate-50 dark:bg-slate-800/40 hover:bg-primary/10 border-transparent hover:border-primary/20'
                          }`}
                        >
                          <img src={p.photo} className="size-11 rounded-xl object-cover border-2 border-white dark:border-slate-700 shadow-sm group-hover:scale-105 transition-transform" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-black text-slate-900 dark:text-white leading-tight truncate group-hover:text-primary transition-colors">{p.name.toUpperCase()}</p>
                            <div className="flex items-center gap-2 mt-1">
                               <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest bg-white dark:bg-slate-700 px-2 py-0.5 rounded-full border border-slate-100 dark:border-slate-600">ID: {p.id.slice(0,8)}...</span>
                               {p.id === selectedPatientId2D && (
                                 <span className="text-[9px] font-black text-emerald-700 uppercase tracking-wider bg-emerald-100 px-2 py-0.5 rounded-full">Activo</span>
                               )}
                            </div>
                          </div>
                          <span className="material-symbols-outlined text-primary opacity-0 group-hover:opacity-100 scale-125 transition-all">check_circle</span>
                        </button>
                      ))}
                    </div>
                 </div>
              </div>
           </div>
        </div>
      )}
      {pendingAction && (
        <div
          className="fixed inset-0 z-[600] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-odontogram-title"
        >
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="size-11 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-2xl">warning</span>
              </div>
              <div>
                <h3
                  id="unsaved-odontogram-title"
                  className="text-lg font-black text-slate-900 dark:text-white tracking-tight"
                >
                  ¿Desea guardar los cambios?
                </h3>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Tienes marcas o diagnósticos sin guardar antes de{' '}
                  <span className="text-slate-800 dark:text-slate-200 font-bold">
                    {pendingAction.description}
                  </span>
                  . Si continúas sin guardar, se perderán los cambios actuales.
                </p>
              </div>
            </div>

            {!selectedPatientId2D && (
              <div className="space-y-1.5 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-2xl border border-slate-200 dark:border-slate-700">
                <label
                  htmlFor="unsaved-patient-fallback"
                  className="block text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300"
                >
                  Elegir paciente para guardar:
                </label>
                <select
                  id="unsaved-patient-fallback"
                  value={fallbackSavePatientId}
                  onChange={(e) => {
                    setFallbackSavePatientId(e.target.value);
                    setModalSaveError('');
                  }}
                  disabled={isSavingBeforeContinue}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-bold text-slate-900 dark:text-white"
                >
                  <option value="">-- Seleccionar paciente --</option>
                  {[...patients]
                    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {modalSaveError && (
              <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {modalSaveError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSavingBeforeContinue}
                onClick={() => {
                  setPendingAction(null);
                  setModalSaveError('');
                }}
                className="h-10 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs uppercase tracking-wider hover:bg-slate-200 disabled:opacity-50 transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingBeforeContinue}
                onClick={() => void handleConfirmDiscardAndContinue()}
                className="h-10 px-4 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 font-bold text-xs uppercase tracking-wider hover:bg-rose-100 disabled:opacity-50 transition-all"
              >
                No guardar
              </button>
              <button
                type="button"
                disabled={isSavingBeforeContinue}
                onClick={() => void handleConfirmSaveAndContinue()}
                className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider shadow-md disabled:opacity-50 transition-all"
              >
                {isSavingBeforeContinue ? 'Guardando…' : 'Guardar y continuar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OdontogramDigital;