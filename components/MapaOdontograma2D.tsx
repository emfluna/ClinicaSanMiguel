import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  CariesCard,
  CaseDiagnosesModal,
  DiagnosesCard,
  FillingsCard,
  OdontogramChartSurface,
  OdontogramProvider,
  OdontogramTopbar,
  OrthodonticsCard,
  PerioChart,
  RootPeriodontiumCard,
  ToothDetailsCard,
  ToothInfoSurface,
  acceptDualStateConfirm,
  cancelDualStateConfirm,
  clearSelection,
  closePerioOverlay,
  exportImage,
  formatToothLabel,
  getOdontogramSummary,
  getPlanChanges,
  getStatusChart,
  hasAnyPerioData,
  importStatus,
  onStateChange,
  openPerioOverlay,
  resetTooth,
  rewireControls,
  setPdfSettings,
  useOdontogramUi,
} from "react-advanced-odontogram";
import "react-advanced-odontogram/style.css";
import "./MapaOdontograma2D.css";

export type MapaOdontograma2DPatientOption = {
  id: string;
  name: string;
  photo?: string;
  dni?: string;
};

export type MapaOdontograma2DStatusMessage = {
  text: string;
  tone: "info" | "success" | "warning" | "error";
};

export type MapaOdontograma2DPatientMeta = {
  patientName?: string | null;
  patientDob?: string | null;
  examDate?: string | null;
  age?: number | null;
  diabetesStatus?: "unknown" | "none" | "present";
};

type MapaOdontograma2DProps = {
  darkMode?: boolean;
  showCaptureButton?: boolean;
  onRequestExport?: () => void;
  onExitOdontogram?: () => void;
  bottomCenterSlot?: ReactNode;
  patients?: MapaOdontograma2DPatientOption[];
  selectedPatientId?: string;
  onSelectPatient?: (patientId: string) => void;
  onQuickSavePatient?: () => void;
  onDownloadPdf?: () => void;
  isQuickSaving?: boolean;
  isDownloadingPdf?: boolean;
  isLoadingPatient?: boolean;
  patientStatusMessage?: MapaOdontograma2DStatusMessage | null;
  savedPatientIds?: Set<string>;
};

const EMPTY_ODONTOGRAM_STATUS = {
  version: "2.22",
  globals: {
    wisdomVisible: true,
    showBase: true,
    occlusalVisible: true,
    showHealthyPulp: true,
    edentulous: false,
  },
  teeth: {},
};

export function cargarEstadoJsonOdontograma2D(
  payload?: unknown,
  patientMeta?: MapaOdontograma2DPatientMeta
) {
  clearSelection();
  const basePayload: Record<string, any> =
    payload && typeof payload === "object"
      ? (payload as Record<string, any>)
      : EMPTY_ODONTOGRAM_STATUS;
  const existingCase =
    basePayload.case && typeof basePayload.case === "object"
      ? (basePayload.case as Record<string, any>)
      : {};

  const mergedCase: Record<string, any> = patientMeta
    ? {
        ...existingCase,
        patientName:
          patientMeta.patientName ?? existingCase.patientName ?? null,
        patientDob: patientMeta.patientDob ?? existingCase.patientDob ?? null,
        examDate: existingCase.examDate ?? patientMeta.examDate ?? null,
        age: patientMeta.age ?? existingCase.age ?? null,
        ...(patientMeta.diabetesStatus
          ? {
              diabetesStatus:
                existingCase.diabetesStatus &&
                existingCase.diabetesStatus !== "unknown"
                  ? existingCase.diabetesStatus
                  : patientMeta.diabetesStatus,
            }
          : {}),
      }
    : existingCase;

  importStatus({
    ...basePayload,
    ...(Object.keys(mergedCase).length > 0 ? { case: mergedCase } : {}),
  });

  setPdfSettings({
    defaultName: (patientMeta?.patientName || "").trim(),
    defaultDob: (patientMeta?.patientDob || "").trim(),
    showAge: true,
    includeOdontogramText: true,
    includeOdontogramTable: true,
  });

  if (typeof window !== "undefined") {
    window.requestAnimationFrame(() => {
      const root = document.querySelector(".mapa-odontograma-2d-light");
      if (!root || root.querySelector(".tooth-tile.active")) return;
      const tile =
        root.querySelector('.tooth-tile[data-tooth="11"]') ||
        root.querySelector(".tooth-tile");
      if (tile instanceof HTMLElement) {
        tile.click();
      }
    });
  }
}

export function obtenerEstadoJsonOdontograma2D() {
  return getStatusChart();
}

export function obtenerSnapshotOdontograma2D(): string {
  try {
    return JSON.stringify(getStatusChart());
  } catch {
    return "";
  }
}

export function suscribirCambiosOdontograma2D(cb: () => void): () => void {
  return onStateChange(cb);
}

const SVG_NS = "http://www.w3.org/2000/svg";

function pruneHiddenSvgNodes(orig: Element, clone: Element) {
  const origChildren = Array.from(orig.children);
  const cloneChildren = Array.from(clone.children);
  for (let i = 0; i < origChildren.length; i++) {
    const o = origChildren[i];
    const c = cloneChildren[i];
    if (!c) continue;
    const style = window.getComputedStyle(o);
    const isZeroOpacity = style.opacity !== "" && Number(style.opacity) === 0;
    if (style.display === "none" || style.visibility === "hidden" || isZeroOpacity) {
      c.remove();
    } else {
      pruneHiddenSvgNodes(o, c);
    }
  }
}

function prefixSvgIds(svgEl: SVGElement, prefix: string) {
  const rewriteUrl = (val: string) =>
    val.replace(/url\(#([^)]+)\)/g, (_m, id) => `url(#${prefix}${id})`);
  const attrs = ["fill", "stroke", "clip-path", "mask", "filter"];

  svgEl.querySelectorAll("[id]").forEach((el) => {
    const id = el.getAttribute("id");
    if (id) el.setAttribute("id", prefix + id);
  });

  const all = [svgEl, ...Array.from(svgEl.querySelectorAll("*"))];
  for (const el of all) {
    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val && val.includes("url(#")) {
        el.setAttribute(attr, rewriteUrl(val));
      }
    }
    const inlineStyle = el.getAttribute("style");
    if (inlineStyle && inlineStyle.includes("url(#")) {
      el.setAttribute("style", rewriteUrl(inlineStyle));
    }
    const href =
      el.getAttribute("href") ??
      el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (href && href.startsWith("#")) {
      el.setAttribute("href", `#${prefix}${href.slice(1)}`);
      el.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
    }
  }
}

function resolveCssVarsInXml(xml: string, rootEl: Element): string {
  const computed = window.getComputedStyle(rootEl);
  return xml.replace(
    /var\(--([a-zA-Z0-9-]+)(?:,\s*([^)]+))?\)/g,
    (_m, varName, fallback) => {
      const val = computed.getPropertyValue(`--${varName}`).trim();
      if (val && val !== "initial" && val !== "inherit") return val;
      return (fallback || "#ffffff").trim();
    }
  );
}

/**
 * Captura el mapa 2D actual (#toothGrid) como imagen PNG (DataURL) de alta resolución
 * con fondo blanco para previsualización o guardado en la ficha del paciente / Backblaze B2.
 */
export async function captureMapaOdontograma2DDataUrl(): Promise<string> {
  const grid = document.querySelector(".mapa-odontograma-2d-light #toothGrid");
  if (!grid) {
    throw new Error("No se encontró la grilla del odontograma 2D.");
  }

  const gridRect = grid.getBoundingClientRect();
  const width = Math.max(1, Math.round(gridRect.width));
  const height = Math.max(1, Math.round(gridRect.height));

  const composite = document.createElementNS(SVG_NS, "svg");
  composite.setAttribute("xmlns", SVG_NS);
  composite.setAttribute("width", String(width));
  composite.setAttribute("height", String(height));
  composite.setAttribute("viewBox", `0 0 ${width} ${height}`);

  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("x", "0");
  bg.setAttribute("y", "0");
  bg.setAttribute("width", String(width));
  bg.setAttribute("height", String(height));
  bg.setAttribute("fill", "#ffffff");
  composite.appendChild(bg);

  let toothIdx = 0;
  grid.querySelectorAll(".tooth-svg > svg").forEach((svgNode) => {
    const rect = svgNode.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const cloned = svgNode.cloneNode(true) as SVGElement;
    pruneHiddenSvgNodes(svgNode, cloned);
    prefixSvgIds(cloned, `t${toothIdx++}-`);

    const nested = document.createElementNS(SVG_NS, "svg");
    nested.setAttribute("x", String(rect.left - gridRect.left));
    nested.setAttribute("y", String(rect.top - gridRect.top));
    nested.setAttribute("width", String(rect.width));
    nested.setAttribute("height", String(rect.height));
    const viewBox = svgNode.getAttribute("viewBox");
    if (viewBox) nested.setAttribute("viewBox", viewBox);
    nested.setAttribute("preserveAspectRatio", "xMidYMid meet");
    while (cloned.firstChild) {
      nested.appendChild(cloned.firstChild);
    }
    composite.appendChild(nested);
  });

  const bridgeOverlay = grid.querySelector("svg.bridge-overlay");
  if (bridgeOverlay) {
    const clonedBridge = bridgeOverlay.cloneNode(true) as SVGElement;
    clonedBridge.setAttribute("x", "0");
    clonedBridge.setAttribute("y", "0");
    clonedBridge.setAttribute("width", String(width));
    clonedBridge.setAttribute("height", String(height));
    composite.appendChild(clonedBridge);
  }

  grid.querySelectorAll(".tooth-label-cell").forEach((cell) => {
    const label = (cell.textContent || "").trim();
    if (!label) return;
    const rect = cell.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const style = window.getComputedStyle(cell);
    const textEl = document.createElementNS(SVG_NS, "text");
    textEl.setAttribute("x", String(rect.left - gridRect.left + rect.width / 2));
    textEl.setAttribute("y", String(rect.top - gridRect.top + rect.height / 2));
    textEl.setAttribute("text-anchor", "middle");
    textEl.setAttribute("dominant-baseline", "central");
    textEl.setAttribute("font-family", style.fontFamily || "Inter, sans-serif");
    textEl.setAttribute("font-size", style.fontSize || "13px");
    textEl.setAttribute("font-weight", style.fontWeight || "700");
    textEl.setAttribute("fill", style.color || "#1e2a3a");
    textEl.textContent = label;
    composite.appendChild(textEl);
  });

  const rootEl = grid.closest(".odontogram-root") ?? grid;
  const rawXml = new XMLSerializer().serializeToString(composite);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${resolveCssVarsInXml(rawXml, rootEl)}`;
  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("No se pudo rasterizar el mapa 2D."));
    img.src = svgUrl;
  });

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D no disponible.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

export async function descargarMapaOdontograma2D() {
  await exportImage("png");
}

function sanitizePdfText(text: string): string {
  return (text || "")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/[–—]/g, "-")
    .replace(/•/g, "*")
    .replace(/✓/g, "[OK]")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, " ")
    .replace(/\s+\n/g, "\n");
}

function buildClinicLogoDataUrl(): string {
  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const r = 34;
  ctx.fillStyle = "#1a5eb0";
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(size - r, 0);
  ctx.quadraticCurveTo(size, 0, size, r);
  ctx.lineTo(size, size - r);
  ctx.quadraticCurveTo(size, size, size - r, size);
  ctx.lineTo(r, size);
  ctx.quadraticCurveTo(0, size, 0, size - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();

  // Subtle turquoise bottom bar accent matching Sidebar branding
  ctx.fillStyle = "#4fd1c5";
  ctx.fillRect(24, size - 22, size - 48, 7);

  // Clean stylized tooth emblem in white
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(96, 44);
  ctx.bezierCurveTo(116, 30, 146, 36, 148, 66);
  ctx.bezierCurveTo(150, 92, 134, 114, 128, 140);
  ctx.bezierCurveTo(124, 156, 112, 156, 107, 138);
  ctx.bezierCurveTo(103, 122, 99, 116, 96, 116);
  ctx.bezierCurveTo(93, 116, 89, 122, 85, 138);
  ctx.bezierCurveTo(80, 156, 68, 156, 64, 140);
  ctx.bezierCurveTo(58, 114, 42, 92, 44, 66);
  ctx.bezierCurveTo(46, 36, 76, 30, 96, 44);
  ctx.closePath();
  ctx.fill();

  // Golden crown glint matching clinic palette
  ctx.fillStyle = "#f9b115";
  ctx.beginPath();
  ctx.arc(138, 44, 9, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL("image/png");
}

function formatDateEs(iso?: string | null): string {
  if (!iso) return "No especificado";
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function computeAgeFromDob(dob?: string | null): number | null {
  if (!dob) return null;
  const match = dob.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const by = Number(match[1]);
  const bm = Number(match[2]);
  const bd = Number(match[3]);
  const now = new Date();
  let age = now.getFullYear() - by;
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

export type BrandedPdfOptions = {
  patientName?: string;
  patientDob?: string;
  patientDni?: string;
  clinicalNotes?: string;
  chartPngDataUrl?: string;
  download?: boolean;
};

export async function generarPdfClinicoOdontograma2D(
  opts: BrandedPdfOptions = {}
): Promise<{ pdfDataUrl: string; fileName: string }> {
  const {
    patientName,
    patientDob,
    patientDni,
    clinicalNotes,
    chartPngDataUrl,
    download = true,
  } = opts;

  setPdfSettings({
    defaultName: (patientName || "").trim(),
    defaultDob: (patientDob || "").trim(),
    showAge: true,
    includeOdontogramText: true,
    includeOdontogramTable: true,
  });

  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 12;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 16) {
      doc.addPage();
      y = 14;
    }
  };

  // 1. Top Clinic Brand Header
  doc.setFillColor(26, 94, 176); // #1a5eb0
  doc.rect(0, 0, pageW, 3.5, "F");

  const logoDataUrl = buildClinicLogoDataUrl();
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", margin, y, 15, 15);
  }

  const textStartX = logoDataUrl ? margin + 18.5 : margin;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(26, 94, 176);
  doc.text("CLINICA DENTAL SAN MIGUEL", textStartX, y + 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(217, 119, 6); // #d97706
  doc.text("ODONTOLOGIA INTEGRAL", textStartX, y + 10.8);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text("Historia Clinica Odontologica Digital", textStartX, y + 14.8);

  const now = new Date();
  const dateStr = now.toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const timeStr = now.toLocaleTimeString("es-PE", {
    hour: "2-digit",
    minute: "2-digit",
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("REPORTE CLINICO", pageW - margin, y + 5.5, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(37, 99, 235);
  doc.text("ODONTOGRAMA 2D", pageW - margin, y + 10, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(sanitizePdfText(`Emitido: ${dateStr} ${timeStr}`), pageW - margin, y + 14.5, {
    align: "right",
  });

  y += 18;
  doc.setDrawColor(79, 209, 197); // #4fd1c5
  doc.setLineWidth(0.7);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  // 2. Patient Data Box
  const age = computeAgeFromDob(patientDob);
  const dobText = patientDob
    ? `${formatDateEs(patientDob)}${age !== null ? ` (${age} anos)` : ""}`
    : "No especificado";

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, y, contentW, 20, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text("PACIENTE:", margin + 4, y + 6);
  doc.text("DNI / DOC:", margin + contentW * 0.56, y + 6);
  doc.text("NACIMIENTO / EDAD:", margin + 4, y + 14);
  doc.text("FECHA EXAMEN:", margin + contentW * 0.56, y + 14);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(
    sanitizePdfText((patientName || "No especificado").trim()).slice(0, 40),
    margin + 24,
    y + 6
  );
  doc.setFont("helvetica", "normal");
  doc.text(
    sanitizePdfText((patientDni || "No registrado").trim()).slice(0, 24),
    margin + contentW * 0.56 + 22,
    y + 6
  );
  doc.text(sanitizePdfText(dobText), margin + 37, y + 14);
  doc.text(sanitizePdfText(dateStr), margin + contentW * 0.56 + 29, y + 14);

  y += 25;

  // 3. Chart Image Section
  const drawSectionBar = (title: string) => {
    ensureSpace(12);
    doc.setFillColor(26, 94, 176);
    doc.roundedRect(margin, y, contentW, 6.8, 1.2, 1.2, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(sanitizePdfText(title), margin + 3, y + 4.7);
    y += 9.5;
  };

  drawSectionBar("MAPA ODONTOLOGICO 2D");

  const pngUrl = chartPngDataUrl || (await captureMapaOdontograma2DDataUrl());
  const imgDims = await new Promise<{ w: number; h: number }>((resolve) => {
    const im = new Image();
    im.onload = () => resolve({ w: im.naturalWidth || 1200, h: im.naturalHeight || 520 });
    im.onerror = () => resolve({ w: 1200, h: 520 });
    im.src = pngUrl;
  });
  const maxChartH = 82;
  const chartRatio = imgDims.h / Math.max(1, imgDims.w);
  let drawW = contentW;
  let drawH = drawW * chartRatio;
  if (drawH > maxChartH) {
    drawH = maxChartH;
    drawW = drawH / Math.max(0.01, chartRatio);
  }
  const chartX = margin + (contentW - drawW) / 2;
  ensureSpace(drawH + 5);
  doc.addImage(pngUrl, "PNG", chartX, y, drawW, drawH);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(chartX, y, drawW, drawH, "S");
  y += drawH + 5;

  // 4. Findings, Summary & Diagnoses
  const summary = getOdontogramSummary();
  const planChanges = getPlanChanges();

  const writeWrappedLines = (
    text: string,
    x: number,
    maxW: number,
    fontSize = 8.5,
    fontStyle: "normal" | "bold" | "italic" = "normal",
    color: [number, number, number] = [30, 41, 59]
  ) => {
    doc.setFont("helvetica", fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(sanitizePdfText(text), maxW) as string[];
    const lineH = fontSize * 0.46;
    for (const line of lines) {
      ensureSpace(lineH + 1);
      doc.text(line, x, y + lineH * 0.72);
      y += lineH;
    }
  };

  if (summary.overview) {
    writeWrappedLines(summary.overview, margin, contentW, 8.5, "italic", [71, 85, 105]);
    y += 2.5;
  }

  drawSectionBar("HALLAZGOS, DIAGNOSTICOS Y TRATAMIENTOS");

  const rows: Array<{ label: string; value: string }> = [];
  if (summary.permanentList) {
    rows.push({ label: "Denticion presente", value: summary.permanentList });
  }
  if (summary.missingList) {
    rows.push({ label: "Piezas ausentes", value: summary.missingList });
  }
  if (summary.implants) {
    rows.push({ label: summary.implants.heading, value: summary.implants.text });
  }
  for (const sec of summary.sections) {
    if (sec.items.length > 0) {
      rows.push({ label: sec.heading, value: sec.items.join(" | ") });
    }
  }
  if (summary.periodontalHasFindings || hasAnyPerioData()) {
    rows.push({
      label: summary.periodontalTitle || "Periodoncia",
      value: summary.periodontalText || "Hallazgos periodontales registrados",
    });
  }
  if (planChanges.length > 0) {
    rows.push({
      label: "Plan propuesto",
      value: planChanges
        .map((c) => `${formatToothLabel(c.toothNo)}: ${c.from} -> ${c.to}`)
        .join(" | "),
    });
  }
  if (summary.individualNotes?.items?.length) {
    rows.push({
      label: summary.individualNotes.heading || "Notas por pieza",
      value: summary.individualNotes.items.join(" | "),
    });
  }
  if (clinicalNotes && clinicalNotes.trim()) {
    rows.push({
      label: "Registro Clinico",
      value: clinicalNotes.trim(),
    });
  }

  if (rows.length === 0) {
    writeWrappedLines(
      "Sin hallazgos patologicos o restauraciones registradas en esta evaluacion.",
      margin,
      contentW,
      9,
      "italic",
      [100, 116, 139]
    );
    y += 3;
  } else {
    const labelW = 44;
    const valW = contentW - labelW;
    const pad = 2;
    const fontSize = 8.5;
    const lineH = fontSize * 0.48;

    rows.forEach((row, idx) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(fontSize);
      const labelLines = doc.splitTextToSize(
        sanitizePdfText(row.label),
        labelW - pad * 2
      ) as string[];
      doc.setFont("helvetica", "normal");
      const valLines = doc.splitTextToSize(
        sanitizePdfText(row.value),
        valW - pad * 2
      ) as string[];
      const rowH = Math.max(labelLines.length, valLines.length, 1) * lineH + pad * 2;
      ensureSpace(rowH + 1);

      doc.setFillColor(239, 246, 255);
      doc.rect(margin, y, labelW, rowH, "F");
      doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
      doc.rect(margin + labelW, y, valW, rowH, "F");
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);
      doc.rect(margin, y, contentW, rowH, "S");
      doc.line(margin + labelW, y, margin + labelW, y + rowH);

      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      labelLines.forEach((ln, i) => {
        doc.text(ln, margin + pad, y + pad + lineH * (i + 0.72));
      });

      doc.setFont("helvetica", "normal");
      doc.setTextColor(51, 65, 85);
      valLines.forEach((ln, i) => {
        doc.text(ln, margin + labelW + pad, y + pad + lineH * (i + 0.72));
      });

      y += rowH;
    });
    y += 5;
  }

  // 5. Clinic Footer & Signature Line
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(margin, pageH - 13, pageW - margin, pageH - 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "Clinica Dental San Miguel - Odontologia Integral | Reporte clinico generado digitalmente",
      margin,
      pageH - 8.5
    );
    doc.text(`Pagina ${p} de ${totalPages}`, pageW - margin, pageH - 8.5, {
      align: "right",
    });
  }

  const safePatient = (patientName || "Paciente")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const stamp = now.toISOString().slice(0, 10);
  const fileName = `Odontograma2D_${safePatient || "Paciente"}_${stamp}.pdf`;

  if (download) {
    doc.save(fileName);
  }

  const rawDataUri = doc.output("datauristring");
  const base64Part = rawDataUri.includes(",") ? rawDataUri.split(",")[1] : rawDataUri;
  const pdfDataUrl = `data:application/pdf;base64,${base64Part}`;

  return { pdfDataUrl, fileName };
}

export async function descargarMapaOdontograma2DPdf(
  patientName?: string,
  patientDob?: string,
  patientDni?: string,
  clinicalNotes?: string
) {
  return generarPdfClinicoOdontograma2D({
    patientName,
    patientDob,
    patientDni,
    clinicalNotes,
    download: true,
  });
}

export function descargarEstadoJsonOdontograma2D(patientName?: string) {
  const payload = getStatusChart();
  const safeName = (patientName || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const filename = safeName
    ? `odontograma-${safeName}-${stamp}.json`
    : `odontograma-estado-${stamp}.json`;

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const LIGHT_THEME_CONFIG = {
  colors: {
    background: "#f3f6fb",
    panel: "#ffffff",
    card: "#ffffff",
    text: "#1e2a3a",
    muted: "#5b6b7d",
    line: "#d7e0ec",
    accent: "#3b7bff",
    accent2: "#12b981",
  },
};

/** Distribución 3 columnas: Controles clínicos (Izquierda) · Odontograma 2D Central · Diagnósticos y Estados (Derecha) */
function MapaOdontograma2DLayout({
  bottomCenterSlot,
}: {
  bottomCenterSlot?: ReactNode;
}) {
  const {
    t,
    viewMode,
    activeView,
    setActiveView,
    isPerioView,
    perioChartAvailable,
    perioOpen,
    confirmOpen,
    caseDxOpen,
    setCaseDxOpen,
    showOrthoCard,
  } = useOdontogramUi();

  useEffect(() => {
    rewireControls();
    const timer = setTimeout(() => {
      const toothTile = document.querySelector('.tooth-tile[data-tooth="11"]') || document.querySelector('.tooth-tile');
      if (toothTile && !document.querySelector('.tooth-tile.active')) {
        (toothTile as HTMLElement).click();
      }
      document.querySelectorAll('aside.panel input, aside.panel select, aside.panel button').forEach(el => {
        (el as HTMLInputElement).removeAttribute('disabled');
      });
    }, 150);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <OdontogramTopbar />
      <main className="layout">
        {/* Columna Izquierda: Caries, Obturaciones y restauración, Detalles del diente */}
        <aside className="panel panel-left" aria-label="Controles clínicos principales">
          <div className="panel-body">
            {/* 1. Caries (Rojo) */}
            <section id="cariesSection" className="card">
              <div className="card-title card-title-row">
                <span>{t("caries.title")}</span>
                <button
                  type="button"
                  id="btnToggleCariesCard"
                  className="icon-btn"
                  title={t("actions.collapse", { label: t("caries.title") })}
                  aria-label={t("actions.collapse", { label: t("caries.title") })}
                >
                  <span className="toggle-icon" aria-hidden="true">−</span>
                </button>
              </div>
              <CariesCard />
            </section>

            {/* 2. Obturaciones y restauración (Índigo) */}
            <section id="fillingSection" className="card">
              <div className="card-title card-title-row">
                <span>{t("filling.title")}</span>
                <button
                  type="button"
                  id="btnToggleFillingCard"
                  className="icon-btn"
                  title={t("actions.collapse", { label: t("filling.title") })}
                  aria-label={t("actions.collapse", { label: t("filling.title") })}
                >
                  <span className="toggle-icon" aria-hidden="true">−</span>
                </button>
              </div>
              <FillingsCard />
            </section>

            {/* 3. Detalles del diente (Azul) */}
            <section className="card">
              <div className="card-title card-title-row">
                <span>{t("tooth.title")}</span>
                <button
                  type="button"
                  id="btnResetTooth"
                  className="btn btn-ghost btn-sm"
                  title={t("tooth.resetTitle")}
                  aria-label={t("tooth.resetTitle")}
                  onClick={() => resetTooth()}
                >
                  {t("tooth.reset")}
                </button>
              </div>
              <ToothDetailsCard />
            </section>
          </div>
        </aside>

        {/* Columna Central: Espacio visual exclusivo y prominente para el Odontograma 2D */}
        <div className="chart-column">
          {perioChartAvailable && (
            <div className="perio-launch-bar">
              {viewMode === "toggle" ? (
                <div id="appViewToggle" className="chart-mode-toggle" role="tablist">
                  <button
                    id="appViewOdontogram"
                    type="button"
                    className={"chart-mode-btn" + (activeView === "odontogram" ? " is-active" : "")}
                    role="tab"
                    aria-selected={activeView === "odontogram"}
                    onClick={() => setActiveView("odontogram")}
                  >
                    {t("view.odontogram")}
                  </button>
                  <button
                    id="appViewDentalChart"
                    type="button"
                    className={"chart-mode-btn" + (activeView === "dentalChart" ? " is-active" : "")}
                    role="tab"
                    aria-selected={activeView === "dentalChart"}
                    onClick={() => setActiveView("dentalChart")}
                  >
                    {t("view.dentalChart")}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  id="openPerioOverlayBtn"
                  className="btn btn-ghost"
                  onClick={() => openPerioOverlay()}
                  title={t("perio.open")}
                  aria-label={t("perio.open")}
                >
                  {t("perio.open")}
                </button>
              )}
              <button
                type="button"
                id="openCaseDiagnosesBtn"
                className="btn btn-ghost"
                onClick={() => setCaseDxOpen(true)}
                title={t("case.diagnoses.section")}
                aria-label={t("case.diagnoses.section")}
              >
                {t("case.diagnoses.button")}
              </button>
            </div>
          )}

          {!isPerioView && (
            <>
              <OdontogramChartSurface />
              <ToothInfoSurface />
              {bottomCenterSlot}
            </>
          )}

          {isPerioView && (
            <div className="dental-chart-column" dir="ltr">
              <PerioChart inline={true} />
            </div>
          )}
        </div>

        {/* Columna Derecha: Raíz y periodonto, Diagnósticos, Ortodoncia */}
        <aside className="panel panel-right" aria-label="Controles diagnósticos y periodontales">
          <div className="panel-body">
            {/* 1. Raíz y periodonto (Púrpura) */}
            <section id="rootPeriodontiumSection" className="card">
              <div className="card-title card-title-row">
                <span>{t("card.rootPeriodontium")}</span>
                <button
                  type="button"
                  id="btnToggleRootPeriodontiumCard"
                  className="icon-btn"
                  title={t("actions.collapse", { label: t("card.rootPeriodontium") })}
                  aria-label={t("actions.collapse", { label: t("card.rootPeriodontium") })}
                >
                  <span className="toggle-icon" aria-hidden="true">−</span>
                </button>
              </div>
              <RootPeriodontiumCard />
            </section>

            {/* 3. Diagnósticos (Verde) */}
            <section id="diagnosesSection" className="card">
              <div className="card-title card-title-row">
                <span>{t("card.diagnoses")}</span>
                <button
                  type="button"
                  id="btnToggleDiagnosesCard"
                  className="icon-btn"
                  title={t("actions.collapse", { label: t("card.diagnoses") })}
                  aria-label={t("actions.collapse", { label: t("card.diagnoses") })}
                >
                  <span className="toggle-icon" aria-hidden="true">−</span>
                </button>
              </div>
              <DiagnosesCard />
            </section>

            {/* 4. Ortodoncia (Teal) */}
            <div className={showOrthoCard ? "" : "hidden"}>
              <OrthodonticsCard />
            </div>
          </div>
        </aside>
      </main>

      {viewMode === "popup" && <PerioChart open={perioOpen} onClose={closePerioOverlay} />}

      {confirmOpen && (
        <div
          className="odon-confirm-backdrop"
          onMouseDown={(r) => {
            if (r.target === r.currentTarget) cancelDualStateConfirm();
          }}
        >
          <div
            id="dualStateConfirm"
            className="odon-confirm-modal"
            role="dialog"
            aria-modal="true"
          >
            <p className="odon-confirm-message">{t("dualState.confirmPlannedStatusEdit")}</p>
            <div className="odon-confirm-actions">
              <button
                type="button"
                className="odon-confirm-btn odon-confirm-cancel"
                onClick={cancelDualStateConfirm}
              >
                {t("dualState.cancel")}
              </button>
              <button
                type="button"
                className="odon-confirm-btn odon-confirm-accept"
                onClick={acceptDualStateConfirm}
              >
                {t("dualState.accept")}
              </button>
            </div>
          </div>
        </div>
      )}

      <CaseDiagnosesModal
        open={caseDxOpen}
        t={t}
        onClose={() => setCaseDxOpen(false)}
      />
    </>
  );
}

/** Vista del odontograma 2D en pantalla completa con controles repartidos a la izquierda y derecha. */
export default function MapaOdontograma2D({
  darkMode = false,
  showCaptureButton = true,
  onRequestExport,
  onExitOdontogram,
  bottomCenterSlot,
  patients = [],
  selectedPatientId = "",
  onSelectPatient,
  onQuickSavePatient,
  onDownloadPdf,
  isQuickSaving = false,
  isDownloadingPdf = false,
  isLoadingPatient = false,
  patientStatusMessage = null,
  savedPatientIds,
}: MapaOdontograma2DProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const onRequestExportRef = useRef(onRequestExport);
  onRequestExportRef.current = onRequestExport;

  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [patientQuery, setPatientQuery] = useState("");
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const sortedPatients = useMemo(
    () =>
      [...patients].sort((a, b) => {
        const aSaved = savedPatientIds?.has(a.id) ? 1 : 0;
        const bSaved = savedPatientIds?.has(b.id) ? 1 : 0;
        if (aSaved !== bSaved) return bSaved - aSaved;
        return a.name.localeCompare(b.name, "es", { sensitivity: "base" });
      }),
    [patients, savedPatientIds]
  );

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId),
    [patients, selectedPatientId]
  );

  const filteredPatients = useMemo(() => {
    const q = patientQuery.trim().toLowerCase();
    if (!q) return sortedPatients;
    return sortedPatients.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.dni && p.dni.toLowerCase().includes(q)) ||
        p.id.toLowerCase().includes(q)
    );
  }, [sortedPatients, patientQuery]);

  useEffect(() => {
    if (!pickerOpen) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 20);
    const handleOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [pickerOpen]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleCaptureClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const exportBtn = target?.closest("#btnExportMenu");
      if (exportBtn && onRequestExportRef.current) {
        event.preventDefault();
        event.stopPropagation();
        onRequestExportRef.current();
      }
    };

    el.addEventListener("click", handleCaptureClick, true);
    return () => {
      el.removeEventListener("click", handleCaptureClick, true);
    };
  }, []);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    let slotEl: HTMLDivElement | null = null;

    const ensureSlot = () => {
      const topbar = root.querySelector("header.topbar");
      if (!topbar) return;
      const existing = topbar.querySelector(
        ":scope > .odon-patient-bar-slot"
      ) as HTMLDivElement | null;
      if (existing) {
        slotEl = existing;
        setPortalTarget((prev) => (prev === existing ? prev : existing));
        return;
      }
      const created = document.createElement("div");
      created.className = "odon-patient-bar-slot";
      topbar.appendChild(created);
      slotEl = created;
      setPortalTarget(created);
    };

    ensureSlot();
    const observer = new MutationObserver(() => {
      ensureSlot();
    });
    observer.observe(root, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (slotEl && slotEl.parentElement) {
        slotEl.parentElement.removeChild(slotEl);
      }
      setPortalTarget(null);
    };
  }, []);

  async function capture() {
    if (onRequestExport) {
      onRequestExport();
      return;
    }
    setCapturing(true);
    setError("");
    try {
      await descargarMapaOdontograma2D();
    } catch {
      setError(
        "No se pudo descargar el mapa. Espera a que se muestre el odontograma y vuelve a intentar."
      );
    } finally {
      setCapturing(false);
    }
  }

  const statusToneClass =
    patientStatusMessage?.tone === "success"
      ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
      : patientStatusMessage?.tone === "warning"
      ? "bg-amber-50 text-amber-800 border border-amber-300"
      : patientStatusMessage?.tone === "error"
      ? "bg-rose-50 text-rose-700 border border-rose-200"
      : "bg-blue-50 text-blue-700 border border-blue-200";

  return (
    <section
      ref={containerRef}
      aria-label="Mapa odontológico 2D"
      className="mapa-odontograma-2d-light w-full min-[1121px]:flex-1 min-[1121px]:min-h-0 flex flex-col bg-white text-slate-900 rounded-3xl border border-slate-200 shadow-sm min-[1121px]:overflow-hidden"
      style={{ minWidth: 0 }}
    >
      {showCaptureButton && (
        <div className="p-3 border-b border-slate-200 flex justify-end bg-white rounded-t-3xl shrink-0">
          <button
            type="button"
            disabled={capturing}
            onClick={capture}
            className="h-10 px-5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer transition-all"
          >
            {capturing ? "Preparando PNG…" : "Capturar mapa"}
          </button>
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="px-4 py-2 text-xs font-bold text-rose-600 bg-rose-50 border-b border-rose-200 shrink-0"
        >
          {error}
        </p>
      )}
      <div className="w-full min-[1121px]:flex-1 min-[1121px]:min-h-0 flex flex-col bg-white rounded-3xl min-[1121px]:overflow-hidden">
        <OdontogramProvider
          language="es"
          numberingSystem="FDI"
          darkMode={darkMode}
          themeConfig={darkMode ? undefined : LIGHT_THEME_CONFIG}
        >
          <MapaOdontograma2DLayout bottomCenterSlot={bottomCenterSlot} />
        </OdontogramProvider>
      </div>
      {portalTarget &&
        (onSelectPatient || onExitOdontogram) &&
        createPortal(
          <>
            {onExitOdontogram && (
              <button
                type="button"
                className="odon-exit-btn"
                onClick={onExitOdontogram}
                title="Volver a la vista principal de la clínica"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Volver</span>
              </button>
            )}

            {onSelectPatient && (
              <div ref={pickerRef} className="odon-patient-picker">
                <button
                  type="button"
                  className={`odon-patient-picker-trigger ${pickerOpen ? "is-open" : ""} ${
                    selectedPatient ? "has-patient" : ""
                  }`}
                  disabled={isLoadingPatient || isQuickSaving}
                  onClick={() => setPickerOpen((prev) => !prev)}
                  aria-expanded={pickerOpen}
                  aria-label="Elegir paciente para trabajar"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {selectedPatient?.photo ? (
                      <img
                        src={selectedPatient.photo}
                        alt=""
                        className="size-6 rounded-full object-cover border border-blue-200 shrink-0"
                      />
                    ) : (
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="text-blue-600 shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    )}
                    <span className="truncate">
                      {selectedPatient
                        ? selectedPatient.name
                        : `Buscar y elegir paciente (${patients.length})…`}
                    </span>
                  </div>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`text-slate-500 shrink-0 transition-transform ${
                      pickerOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {pickerOpen && (
                  <div className="odon-patient-dropdown" role="listbox">
                    <div className="odon-patient-search-box">
                      <div className="relative flex items-center">
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="absolute left-2.5 text-slate-400 pointer-events-none"
                          aria-hidden="true"
                        >
                          <circle cx="11" cy="11" r="8" />
                          <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                        <input
                          ref={searchInputRef}
                          type="text"
                          className="odon-patient-search-input"
                          placeholder="Escribir nombre o DNI del paciente…"
                          value={patientQuery}
                          onChange={(e) => setPatientQuery(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="odon-patient-list">
                      {selectedPatientId && (
                        <button
                          type="button"
                          className="odon-patient-option text-xs font-bold text-slate-500 border-b border-slate-100"
                          onClick={() => {
                            setPickerOpen(false);
                            setPatientQuery("");
                            onSelectPatient("");
                          }}
                        >
                          <span>↺ Limpiar odontograma (ficha en blanco)</span>
                        </button>
                      )}
                      {filteredPatients.map((p) => {
                        const hasSaved = savedPatientIds?.has(p.id);
                        const isSel = p.id === selectedPatientId;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={`odon-patient-option ${isSel ? "is-selected" : ""}`}
                            onClick={() => {
                              setPickerOpen(false);
                              setPatientQuery("");
                              onSelectPatient(p.id);
                            }}
                          >
                            {p.photo ? (
                              <img
                                src={p.photo}
                                alt=""
                                className="size-8 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <span className="size-8 rounded-lg bg-slate-100 text-slate-600 font-bold text-xs flex items-center justify-center shrink-0">
                                {p.name.slice(0, 2).toUpperCase()}
                              </span>
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px] font-bold text-slate-900 truncate">
                                {p.name}
                              </div>
                              {p.dni && (
                                <div className="text-[10px] font-semibold text-slate-500">
                                  DNI: {p.dni}
                                </div>
                              )}
                            </div>
                            {hasSaved && (
                              <span className="shrink-0 text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700">
                                ✓ Guardado
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {filteredPatients.length === 0 && (
                        <div className="py-5 text-center text-xs font-semibold text-slate-400">
                          No se encontraron pacientes con "{patientQuery}".
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {onQuickSavePatient && (
              <button
                type="button"
                className="odon-quick-save-btn"
                onClick={onQuickSavePatient}
                disabled={isQuickSaving || isLoadingPatient}
                title="Guarda el JSON editable, la foto PNG y el PDF con logo en la carpeta del paciente en Backblaze B2"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                <span>
                  {isQuickSaving ? "Guardando…" : "Guardar"}
                </span>
              </button>
            )}

            {onDownloadPdf && (
              <button
                type="button"
                className="odon-pdf-btn"
                onClick={onDownloadPdf}
                disabled={isDownloadingPdf || isLoadingPatient}
                title="Descargar reporte clínico completo en PDF con datos del paciente, mapa, hallazgos y diagnósticos"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <path d="M12 18v-6" />
                  <path d="m9 15 3 3 3-3" />
                </svg>
                <span>
                  {isDownloadingPdf ? "Generando PDF…" : "Descarga PDF"}
                </span>
              </button>
            )}

            {patientStatusMessage && (
              <span className={`odon-patient-status ${statusToneClass}`}>
                {patientStatusMessage.text}
              </span>
            )}
          </>,
          portalTarget
        )}
    </section>
  );
}
