import { jsPDF } from 'jspdf';
import { AttendanceSummary } from '../types/academic';
import {
  ATTENDANCE_STATUS_VISUALS,
  AssessmentDisciplineSummary,
  ChapterEvaluationPoint,
  ChapterEvaluationStats,
  StudentEvaluationConclusion,
  formatScoreNumber,
} from './evaluationAnalytics';

export type EvaluationChartMode = 'bar' | 'line';

export interface CombinedRecapExportPayload {
  studentId: string;
  studentName: string;
  studentNis: string;
  className: string;
  majorName: string;
  subjectName: string;
  teacherName: string;
  academicYear: string;
  semester: string;
  periodLabel: string;
  kkm: number;
  chartMode: EvaluationChartMode;
  attendance: AttendanceSummary;
  assessmentDiscipline: AssessmentDisciplineSummary;
  chapterPoints: ChapterEvaluationPoint[];
  chapterStats: ChapterEvaluationStats;
  conclusion: StudentEvaluationConclusion;
}

function sanitizeFilePart(raw: string): string {
  return (
    (raw || 'evaluasi')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'evaluasi'
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrintedDateId(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 15;
  const g = parseInt(clean.slice(2, 4), 16) || 23;
  const b = parseInt(clean.slice(4, 6), 16) || 42;
  return [r, g, b];
}

export function exportCombinedRecapPdf(payload: CombinedRecapExportPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 15;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 18;
  let y = 14;

  const ensureSpace = (neededMm: number): boolean => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 16;
      return true;
    }
    return false;
  };

  // Top Accent Rule
  doc.setFillColor(15, 118, 110);
  doc.rect(marginX, y, contentWidth, 1.4, 'F');
  y += 6.5;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Evaluasi Belajar', marginX, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 118, 110);
  doc.text('SIAKAD Presisi', pageWidth - marginX, y - 0.5, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(71, 85, 105);
  const subParts = [
    payload.subjectName,
    payload.className,
    payload.periodLabel || [payload.academicYear, payload.semester ? `Semester ${payload.semester}` : ''].filter(Boolean).join(' · '),
  ].filter(Boolean);
  doc.text(subParts.join('  •  '), marginX, y);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Dicetak ${formatPrintedDateId()}`, pageWidth - marginX, y, { align: 'right' });
  y += 6.5;

  // 1. Identitas Siswa & Informasi Akademik
  const identityBoxHeight = payload.teacherName ? 27 : 22;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentWidth, identityBoxHeight, 2.5, 2.5, 'FD');

  const col1X = marginX + 4;
  const col2X = marginX + contentWidth * 0.52;
  let iy = y + 5.8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(payload.studentName, col1X, iy);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(71, 85, 105);
  doc.text(`Mata Pelajaran: ${payload.subjectName}`, col2X, iy);

  iy += 5.4;
  doc.text(`NIS: ${payload.studentNis || '-'}   •   Kelas: ${payload.className}${payload.majorName && payload.majorName !== '-' ? ` (${payload.majorName})` : ''}`, col1X, iy);
  doc.text(
    `Tahun Ajaran: ${payload.academicYear || '-'}   •   Semester: ${payload.semester || '-'}`,
    col2X,
    iy,
  );

  if (payload.teacherName) {
    iy += 5.2;
    doc.text(`Guru Pengampu: ${payload.teacherName}`, col1X, iy);
    doc.text(`KKM Evaluasi: ${payload.kkm}`, col2X, iy);
  } else {
    iy += 5.2;
    doc.text(`KKM Evaluasi: ${payload.kkm}`, col2X, iy);
  }

  y += identityBoxHeight + 7;

  // 2. Ringkasan Kehadiran (5 Status terpisah sesuai warna Daftar Hadir)
  ensureSpace(34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Ringkasan Kehadiran', marginX, y);

  const attScore = payload.attendance.score;
  const attSummaryRight =
    attScore !== null
      ? `${attScore.toFixed(1)}% (${payload.attendance.label})  •  ${payload.attendance.totalMeetings} Pertemuan`
      : `${payload.attendance.totalMeetings} Pertemuan Tercatat`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 118, 110);
  doc.text(attSummaryRight, pageWidth - marginX, y, { align: 'right' });
  y += 3.5;

  // Progress bar
  const barPct = attScore !== null ? Math.min(100, Math.max(0, attScore)) : 0;
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(marginX, y, contentWidth, 2.2, 1.1, 1.1, 'F');
  if (barPct > 0) {
    if (barPct >= 80) doc.setFillColor(15, 118, 110);
    else if (barPct >= 60) doc.setFillColor(217, 119, 6);
    else doc.setFillColor(225, 29, 72);
    doc.roundedRect(marginX, y, (contentWidth * barPct) / 100, 2.2, 1.1, 1.1, 'F');
  }
  y += 5;

  // 5 Attendance Cards (Hadir, Sakit, Izin, Alpa, Bolos)
  const cardGap = 2.6;
  const cardW = (contentWidth - cardGap * 4) / 5;
  const cardH = 15.5;

  ATTENDANCE_STATUS_VISUALS.forEach((st, idx) => {
    const cx = marginX + idx * (cardW + cardGap);
    const [bgR, bgG, bgB] = hexToRgb(st.hexLightBg);
    const [bdR, bdG, bdB] = hexToRgb(st.hexBorder);
    const [txR, txG, txB] = hexToRgb(st.hexText);
    const countVal = payload.attendance[st.countKey];

    doc.setFillColor(bgR, bgG, bgB);
    doc.setDrawColor(bdR, bdG, bdB);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(txR, txG, txB);
    doc.text(`${st.label} (${st.code})`, cx + 3, y + 5.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(15, 23, 42);
    doc.text(String(countVal), cx + 3, y + 12.2);
  });

  y += cardH + 7;

  // 2B. Kedisiplinan Mengikuti Asesmen (Sinkron Daftar Hadir & Rate per Jenis Aktivitas)
  const disc = payload.assessmentDiscipline;
  ensureSpace(34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Kedisiplinan Mengikuti Asesmen', marginX, y);

  const discRight =
    disc.participationRate !== null
      ? `${disc.participationRate.toFixed(1)}% (${disc.disciplineLabel})  •  ${disc.completedAssessments}/${disc.totalAssessments} Asesmen`
      : 'Belum ada asesmen tercatat';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(15, 118, 110);
  doc.text(discRight, pageWidth - marginX, y, { align: 'right' });
  y += 4;

  const discCols = 3;
  const discGap = 2.6;
  const discBoxW = (contentWidth - discGap * (discCols - 1)) / discCols;
  const discBoxH = 14;
  const discSummaryBoxes = [
    {
      label: 'Asesmen Diikuti',
      value: `${disc.completedAssessments} / ${disc.totalAssessments}`,
      sub: disc.missingAssessments > 0 ? `${disc.missingAssessments} belum diikuti` : 'Lengkap',
      tone: 'neutral' as const,
    },
    {
      label: 'Hadir Tidak Ikut Asesmen',
      value: `${disc.presentWithoutAssessmentCount} kali`,
      sub:
        disc.syncedAssessmentCount > 0
          ? `Sinkron ${disc.syncedAssessmentCount} tanggal hadir`
          : 'Belum ada tanggal sinkron',
      tone: disc.presentWithoutAssessmentCount > 0 ? ('alert' as const) : ('good' as const),
    },
    {
      label: 'Kepatuhan Saat Hadir',
      value: disc.presentComplianceRate !== null ? `${disc.presentComplianceRate.toFixed(1)}%` : '-',
      sub:
        disc.syncedAssessmentCount > 0
          ? `${disc.presentFollowedCount}/${disc.syncedAssessmentCount} asesmen diikuti`
          : 'Menunggu sinkron tanggal',
      tone: 'neutral' as const,
    },
  ];

  discSummaryBoxes.forEach((box, idx) => {
    const bx = marginX + idx * (discBoxW + discGap);
    if (box.tone === 'alert') {
      doc.setFillColor(255, 241, 242);
      doc.setDrawColor(254, 205, 211);
    } else if (box.tone === 'good') {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(167, 243, 208);
    } else {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
    }
    doc.setLineWidth(0.25);
    doc.roundedRect(bx, y, discBoxW, discBoxH, 1.8, 1.8, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(box.label, bx + 2.6, y + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    if (box.tone === 'alert') doc.setTextColor(190, 18, 60);
    else if (box.tone === 'good') doc.setTextColor(6, 95, 70);
    else doc.setTextColor(15, 23, 42);
    doc.text(box.value, bx + 2.6, y + 9.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(box.sub, bx + 2.6, y + 12.6);
  });
  y += discBoxH + 3.5;

  if (disc.presentWithoutAssessmentItems.length > 0) {
    const missedText =
      'Hadir tetapi tidak mengikuti asesmen (tanggal sama): ' +
      disc.presentWithoutAssessmentItems
        .slice(0, 6)
        .map((m) => `${m.dateFormatted} — ${m.title} (${m.activityTypeLabel})`)
        .join('; ') +
      (disc.presentWithoutAssessmentItems.length > 6
        ? ` (+${disc.presentWithoutAssessmentItems.length - 6} lainnya)`
        : '');
    const missedLines = doc.splitTextToSize(missedText, contentWidth - 6);
    const missedBoxH = Math.max(8, missedLines.length * 3.6 + 3.6);
    ensureSpace(missedBoxH + 2);
    doc.setFillColor(255, 241, 242);
    doc.setDrawColor(254, 205, 211);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, y, contentWidth, missedBoxH, 1.6, 1.6, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(159, 18, 57);
    doc.text(missedLines, marginX + 3, y + 4.3);
    y += missedBoxH + 3;
  }

  if (disc.activityTypeRates.length > 0) {
    const typeCols = Math.min(3, disc.activityTypeRates.length);
    const typeGap = 2.6;
    const typeW = (contentWidth - typeGap * (typeCols - 1)) / typeCols;
    const typeH = 12;
    for (let i = 0; i < disc.activityTypeRates.length; i += typeCols) {
      ensureSpace(typeH + 2.5);
      const rowSlice = disc.activityTypeRates.slice(i, i + typeCols);
      rowSlice.forEach((tr, cIdx) => {
        const tx = marginX + cIdx * (typeW + typeGap);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.22);
        doc.roundedRect(tx, y, typeW, typeH, 1.6, 1.6, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.3);
        doc.setTextColor(30, 41, 59);
        const trimmedType = tr.label.length > 20 ? `${tr.label.slice(0, 19)}…` : tr.label;
        doc.text(trimmedType, tx + 2.5, y + 4.4);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(tr.completionRate >= 80 ? 15 : tr.completionRate >= 60 ? 180 : 190, tr.completionRate >= 80 ? 118 : tr.completionRate >= 60 ? 83 : 18, tr.completionRate >= 80 ? 110 : tr.completionRate >= 60 ? 9 : 60);
        doc.text(`${tr.completionRate.toFixed(0)}%`, tx + typeW - 2.5, y + 4.4, { align: 'right' });

        // mini progress bar
        const barInnerW = typeW - 5;
        doc.setFillColor(226, 232, 240);
        doc.roundedRect(tx + 2.5, y + 6, barInnerW, 1.6, 0.8, 0.8, 'F');
        if (tr.completionRate > 0) {
          doc.setFillColor(tr.completionRate >= 80 ? 15 : tr.completionRate >= 60 ? 217 : 225, tr.completionRate >= 80 ? 118 : tr.completionRate >= 60 ? 119 : 29, tr.completionRate >= 80 ? 110 : tr.completionRate >= 60 ? 6 : 72);
          doc.roundedRect(tx + 2.5, y + 6, (barInnerW * Math.min(100, tr.completionRate)) / 100, 1.6, 0.8, 0.8, 'F');
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        const avgLabel = tr.averageScore !== null ? `Rata ${formatScoreNumber(tr.averageScore)}` : 'Belum dinilai';
        doc.text(`${tr.completedCount}/${tr.totalCount} selesai  •  ${avgLabel}`, tx + 2.5, y + 10.6);
      });
      y += typeH + 2.5;
    }
  }
  y += 4;

  // 3. Evaluasi Perkembangan Nilai per Bab
  ensureSpace(45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Evaluasi Perkembangan Nilai per Bab', marginX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Statistik evaluasi pembelajaran (bukan nilai akhir rapor)',
    pageWidth - marginX,
    y,
    { align: 'right' },
  );
  y += 4.5;

  // Descriptive stats strip
  const { chapterStats } = payload;
  const statItems = [
    {
      label: 'Rata-rata Bab Dinilai',
      value: chapterStats.averageScore !== null ? formatScoreNumber(chapterStats.averageScore) : 'Belum dinilai',
    },
    {
      label: 'Tertinggi',
      value: chapterStats.highest
        ? `${formatScoreNumber(chapterStats.highest.score)} (${chapterStats.highest.shortLabel})`
        : '-',
    },
    {
      label: 'Terendah',
      value: chapterStats.lowest
        ? `${formatScoreNumber(chapterStats.lowest.score)} (${chapterStats.lowest.shortLabel})`
        : '-',
    },
    {
      label: 'Bab Dinilai',
      value: `${chapterStats.gradedCount} / ${chapterStats.totalChapters}`,
    },
    {
      label: 'Belum Dinilai',
      value: `${chapterStats.ungradedCount} bab`,
    },
  ];

  const statW = (contentWidth - cardGap * 4) / 5;
  const statH = 13.5;
  statItems.forEach((item, idx) => {
    const sx = marginX + idx * (statW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(sx, y, statW, statH, 1.8, 1.8, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, sx + 2.5, y + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(item.value, sx + 2.5, y + 10.6);
  });

  y += statH + 5;

  // Chapter Visual Chart (matches currently selected chartMode: 'bar' or 'line')
  if (payload.chapterPoints.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada bab yang tercatat pada mata pelajaran ini.', marginX, y + 3);
    y += 9;
  } else {
    const chartBoxH = 60;
    ensureSpace(chartBoxH + 5);

    const chartBoxX = marginX;
    const chartBoxY = y;
    const chartBoxW = contentWidth;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(chartBoxX, chartBoxY, chartBoxW, chartBoxH, 2.2, 2.2, 'FD');

    // Chart header & compact legend
    const modeLabel = payload.chartMode === 'line' ? 'Grafik Garis' : 'Grafik Batang';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(51, 65, 85);
    doc.text(`Visualisasi Perkembangan Nilai (${modeLabel})`, chartBoxX + 4, chartBoxY + 5.2);

    const legendItems: { label: string; color: [number, number, number] }[] = [
      { label: 'Tertinggi', color: [5, 150, 105] },
      { label: `>= ${payload.kkm}`, color: [15, 118, 110] },
      { label: `< ${payload.kkm}`, color: [225, 29, 72] },
    ];
    let lx = chartBoxX + chartBoxW - 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    for (let i = legendItems.length - 1; i >= 0; i -= 1) {
      const item = legendItems[i];
      const textW = doc.getTextWidth(item.label);
      lx -= textW;
      doc.setTextColor(100, 116, 139);
      doc.text(item.label, lx, chartBoxY + 5.1);
      lx -= 3.2;
      doc.setFillColor(item.color[0], item.color[1], item.color[2]);
      doc.roundedRect(lx, chartBoxY + 3.2, 2.2, 2.2, 0.5, 0.5, 'F');
      lx -= 3.5;
    }

    const sidePadMm = 12;
    const plotLeft = chartBoxX + sidePadMm;
    const plotRight = chartBoxX + chartBoxW - sidePadMm;
    const plotTop = chartBoxY + 12.5;
    const plotBottom = chartBoxY + chartBoxH - 10.5;
    const plotW = Math.max(40, plotRight - plotLeft);
    const plotH = Math.max(20, plotBottom - plotTop);

    const yForScore = (val: number) =>
      plotBottom - (Math.min(100, Math.max(0, val)) / 100) * plotH;

    // Gridlines & Y-axis ticks
    const gridTicks = [0, 25, 50, 75, 100];
    gridTicks.forEach((tick) => {
      const ty = yForScore(tick);
      doc.setDrawColor(tick === 0 ? 203 : 226, tick === 0 ? 213 : 232, tick === 0 ? 225 : 240);
      doc.setLineWidth(tick === 0 ? 0.25 : 0.2);
      doc.line(plotLeft, ty, plotRight, ty);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(148, 163, 184);
      doc.text(String(tick), plotLeft - 2.2, ty + 1, { align: 'right' });
    });

    // Dashed KKM Reference Line (Stacked compact label in equal right gutter)
    if (payload.kkm > 0 && payload.kkm <= 100) {
      const kkmY = yForScore(payload.kkm);
      doc.setDrawColor(217, 119, 6);
      doc.setLineWidth(0.35);
      doc.setLineDashPattern([1.6, 1.4], 0);
      doc.line(plotLeft, kkmY, plotRight, kkmY);
      doc.setLineDashPattern([], 0);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.6);
      doc.setTextColor(180, 83, 9);
      doc.text('KKM', plotRight + 2.2, kkmY - 0.5);
      doc.setFontSize(6.5);
      doc.text(String(payload.kkm), plotRight + 2.2, kkmY + 2.2);
    }

    const count = payload.chapterPoints.length;
    const slotW = plotW / Math.max(1, count);
    const xCenter = (idx: number) =>
      count === 1 ? plotLeft + plotW / 2 : plotLeft + slotW * idx + slotW / 2;

    const compactAxisLabel = (shortLabel: string) => {
      if (slotW >= 14) return shortLabel;
      if (slotW >= 9.5) return shortLabel.replace(/^Bab\s*/i, 'B');
      return shortLabel.replace(/^Bab\s*/i, '');
    };

    if (payload.chartMode === 'bar') {
      const barW = Math.min(13, Math.max(3.6, slotW * 0.5));
      payload.chapterPoints.forEach((pt, idx) => {
        const cx = xCenter(idx);
        const axisLabel = compactAxisLabel(pt.shortLabel);

        if (pt.score === null) {
          const ph = 5.5;
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.25);
          doc.setLineDashPattern([1, 1], 0);
          doc.rect(cx - barW / 2, plotBottom - ph, barW, ph, 'FD');
          doc.setLineDashPattern([], 0);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6);
          doc.setTextColor(148, 163, 184);
          doc.text(slotW >= 12 ? 'Belum' : '-', cx, plotBottom - ph - 1.5, { align: 'center' });
        } else {
          const topY = yForScore(pt.score);
          const barH = Math.max(1.4, plotBottom - topY);
          const cornerR = Math.min(1.2, barW / 2, barH / 2);
          if (pt.belowKkm) doc.setFillColor(225, 29, 72);
          else if (pt.isHighest) doc.setFillColor(5, 150, 105);
          else doc.setFillColor(15, 118, 110);
          // Rounded top, flat bottom flush on baseline
          doc.roundedRect(cx - barW / 2, topY, barW, barH, cornerR, cornerR, 'F');
          if (cornerR > 0) {
            doc.rect(cx - barW / 2, plotBottom - cornerR, barW, cornerR, 'F');
          }

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(slotW < 10 ? 6.1 : 6.9);
          if (pt.belowKkm) doc.setTextColor(190, 18, 60);
          else if (pt.isHighest) doc.setTextColor(4, 120, 87);
          else doc.setTextColor(15, 23, 42);
          doc.text(formatScoreNumber(pt.score), cx, Math.max(chartBoxY + 9.8, topY - 1.5), {
            align: 'center',
          });
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(slotW < 10 ? 6.1 : 6.8);
        doc.setTextColor(71, 85, 105);
        doc.text(axisLabel, cx, plotBottom + 4.4, { align: 'center' });
      });
    } else {
      // Line Mode
      const gradedCoords = payload.chapterPoints
        .map((pt, idx) =>
          pt.score !== null ? { pt, x: xCenter(idx), y: yForScore(pt.score) } : null,
        )
        .filter((item): item is { pt: ChapterEvaluationPoint; x: number; y: number } => item !== null);

      if (gradedCoords.length >= 2) {
        doc.setDrawColor(15, 118, 110);
        doc.setLineWidth(0.7);
        for (let i = 0; i < gradedCoords.length - 1; i += 1) {
          doc.line(
            gradedCoords[i].x,
            gradedCoords[i].y,
            gradedCoords[i + 1].x,
            gradedCoords[i + 1].y,
          );
        }
      }

      const ptRadius = slotW < 10 ? 1.1 : 1.45;
      payload.chapterPoints.forEach((pt, idx) => {
        const cx = xCenter(idx);
        const axisLabel = compactAxisLabel(pt.shortLabel);

        if (pt.score === null) {
          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(148, 163, 184);
          doc.setLineWidth(0.35);
          doc.circle(cx, plotBottom - 2.6, ptRadius, 'FD');

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6);
          doc.setTextColor(148, 163, 184);
          doc.text(slotW >= 12 ? 'Belum' : '-', cx, plotBottom - 5.4, { align: 'center' });
        } else {
          const cy = yForScore(pt.score);
          if (pt.belowKkm) doc.setFillColor(225, 29, 72);
          else if (pt.isHighest) doc.setFillColor(5, 150, 105);
          else doc.setFillColor(15, 118, 110);
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(0.5);
          doc.circle(cx, cy, ptRadius, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(slotW < 10 ? 6.1 : 6.9);
          if (pt.belowKkm) doc.setTextColor(190, 18, 60);
          else if (pt.isHighest) doc.setTextColor(4, 120, 87);
          else doc.setTextColor(15, 23, 42);
          doc.text(formatScoreNumber(pt.score), cx, Math.max(chartBoxY + 9.8, cy - 2.4), {
            align: 'center',
          });
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(slotW < 10 ? 6.1 : 6.8);
        doc.setTextColor(71, 85, 105);
        doc.text(axisLabel, cx, plotBottom + 4.4, { align: 'center' });
      });
    }

    y += chartBoxH + 4.5;

    // Compact Per-Chapter Reference Rows
    const labelColW = 66;
    const scoreColW = 24;
    const barColW = contentWidth - labelColW - scoreColW - 6;

    for (const pt of payload.chapterPoints) {
      const tpDescLines =
        pt.objectives.length > 0
          ? doc.splitTextToSize(pt.chapterTpDescription, contentWidth - 2)
          : [];
      const rowH = 8.2 + (tpDescLines.length > 0 ? tpDescLines.length * 3.5 + 1.4 : 0);
      ensureSpace(rowH + 1.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.3);
      doc.setTextColor(15, 23, 42);
      const trimmedTitle =
        pt.fullLabel.length > 36 ? `${pt.fullLabel.slice(0, 35)}…` : pt.fullLabel;
      doc.text(trimmedTitle, marginX, y + 4.5);

      const barX = marginX + labelColW + 2;
      const barY = y + 2.2;
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(barX, barY, barColW, 3.6, 1.2, 1.2, 'F');

      if (pt.score !== null) {
        const w = (barColW * Math.min(100, Math.max(0, pt.score))) / 100;
        if (pt.belowKkm) doc.setFillColor(225, 29, 72);
        else if (pt.isHighest) doc.setFillColor(5, 150, 105);
        else doc.setFillColor(15, 118, 110);
        doc.roundedRect(barX, barY, Math.max(1.5, w), 3.6, 1.2, 1.2, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.6);
        doc.setTextColor(pt.belowKkm ? 190 : 15, pt.belowKkm ? 18 : 23, pt.belowKkm ? 60 : 42);
        doc.text(formatScoreNumber(pt.score), pageWidth - marginX, y + 4.8, { align: 'right' });
      } else {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text('Belum dinilai', pageWidth - marginX, y + 4.8, { align: 'right' });
      }

      if (tpDescLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(71, 85, 105);
        doc.text(tpDescLines, marginX + 1, y + 8.6);
      }

      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + rowH - 0.6, pageWidth - marginX, y + rowH - 0.6);
      y += rowH;
    }
    y += 4;
  }

  // 4. Kesimpulan Evaluasi Perkembangan Belajar
  ensureSpace(44);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Kesimpulan Evaluasi Perkembangan Belajar', marginX, y);
  y += 5;

  const drawNarrativeSection = (title: string, headline: string, summary: string, bullets: string[]) => {
    const summaryLines = doc.splitTextToSize(summary, contentWidth - 8);
    const bulletLinesAll = bullets.map((b) => doc.splitTextToSize(`• ${b}`, contentWidth - 10));
    const totalBulletHeight = bulletLinesAll.reduce((acc, lines) => acc + lines.length * 4 + 1, 0);
    const boxH = 12 + summaryLines.length * 4.1 + totalBulletHeight + 3;

    ensureSpace(boxH + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, y, contentWidth, boxH, 2.2, 2.2, 'FD');

    let ny = y + 5.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 118, 110);
    doc.text(title, marginX + 4, ny);

    ny += 4.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    doc.text(headline, marginX + 4, ny);

    ny += 4.6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    doc.setTextColor(51, 65, 85);
    doc.text(summaryLines, marginX + 4, ny);
    ny += summaryLines.length * 4.1 + 1.5;

    for (const lines of bulletLinesAll) {
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(lines, marginX + 5.5, ny);
      ny += lines.length * 4 + 1;
    }

    y += boxH + 3.5;
  };

  drawNarrativeSection(
    'A. Aspek Kehadiran',
    payload.conclusion.attendanceHeadline,
    payload.conclusion.attendanceSummary,
    payload.conclusion.attendanceDetailPoints,
  );

  drawNarrativeSection(
    'B. Aspek Perkembangan Hasil Belajar',
    payload.conclusion.learningHeadline,
    payload.conclusion.learningSummary,
    payload.conclusion.learningDetailPoints,
  );

  // C. Deskripsi Capaian TP (Tujuan Pembelajaran) & Keterkaitan Bab (Lingkup Materi)
  drawNarrativeSection(
    'C. Deskripsi Capaian TP & Keterkaitan Bab (Lingkup Materi)',
    payload.conclusion.tpNarrativeHeadline,
    payload.conclusion.tpNarrativeSummary,
    payload.conclusion.tpDetailPoints,
  );

  // Kesimpulan Terpadu
  const overallLines = doc.splitTextToSize(payload.conclusion.overallSummary, contentWidth - 8);
  const overallH = 12 + overallLines.length * 4.3 + 2;
  ensureSpace(overallH + 4);
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(153, 246, 228);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentWidth, overallH, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(15, 118, 110);
  doc.text(`Kesimpulan Terpadu — ${payload.conclusion.overallHeadline}`, marginX + 4, y + 5.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(15, 23, 42);
  doc.text(overallLines, marginX + 4, y + 10.6);

  // Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 12.5, pageWidth - marginX, pageHeight - 12.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `SIAKAD Presisi  •  Evaluasi Belajar  •  ${payload.studentName}`,
      marginX,
      pageHeight - 8.2,
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 8.2, {
      align: 'right',
    });
  }

  const fileName = `Evaluasi_Belajar_${sanitizeFilePart(payload.studentName)}_${sanitizeFilePart(payload.subjectName)}.pdf`;
  doc.save(fileName);
}

export function buildCombinedRecapPrintBodyHtml(payload: CombinedRecapExportPayload): string {
  const attScore = payload.attendance.score;
  const attPctText =
    attScore !== null
      ? `${attScore.toFixed(1)}% · ${payload.attendance.label}`
      : 'Belum Ada Data';
  const barPct = attScore !== null ? Math.min(100, Math.max(0, attScore)) : 0;
  const barColor = barPct >= 80 ? '#0f766e' : barPct >= 60 ? '#d97706' : '#e11d48';

  const attCardsHtml = ATTENDANCE_STATUS_VISUALS.map((st) => {
    const val = payload.attendance[st.countKey];
    return `
      <div class="ev-att-card" style="background:${st.hexLightBg};border-color:${st.hexBorder};">
        <div class="ev-att-label" style="color:${st.hexText};">${escapeHtml(st.label)} (${st.code})</div>
        <div class="ev-att-num">${val}</div>
      </div>
    `;
  }).join('');

  const { chapterStats } = payload;
  const statsHtml = `
    <div class="ev-stats-grid">
      <div class="ev-stat-box">
        <div class="ev-stat-label">Rata-rata Bab Dinilai</div>
        <div class="ev-stat-val">${chapterStats.averageScore !== null ? escapeHtml(formatScoreNumber(chapterStats.averageScore)) : 'Belum dinilai'}</div>
      </div>
      <div class="ev-stat-box">
        <div class="ev-stat-label">Nilai Tertinggi</div>
        <div class="ev-stat-val">${chapterStats.highest ? `${escapeHtml(formatScoreNumber(chapterStats.highest.score))} <span class="ev-sub">(${escapeHtml(chapterStats.highest.shortLabel)})</span>` : '-'}</div>
      </div>
      <div class="ev-stat-box">
        <div class="ev-stat-label">Nilai Terendah</div>
        <div class="ev-stat-val">${chapterStats.lowest ? `${escapeHtml(formatScoreNumber(chapterStats.lowest.score))} <span class="ev-sub">(${escapeHtml(chapterStats.lowest.shortLabel)})</span>` : '-'}</div>
      </div>
      <div class="ev-stat-box">
        <div class="ev-stat-label">Bab Sudah Dinilai</div>
        <div class="ev-stat-val">${chapterStats.gradedCount} / ${chapterStats.totalChapters}</div>
      </div>
      <div class="ev-stat-box">
        <div class="ev-stat-label">Bab Belum Dinilai</div>
        <div class="ev-stat-val">${chapterStats.ungradedCount} bab</div>
      </div>
    </div>
  `;

  const buildTopRoundedSvgBarPath = (
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ): string => {
    const r = Math.max(0, Math.min(radius, width / 2, height));
    const bottom = y + height;
    const right = x + width;
    return `M ${x} ${bottom} L ${x} ${y + r} Q ${x} ${y} ${x + r} ${y} L ${right - r} ${y} Q ${right} ${y} ${right} ${y + r} L ${right} ${bottom} Z`;
  };

  const buildPrintChartSvgHtml = (): string => {
    const pts = payload.chapterPoints;
    if (pts.length === 0) return '';
    const svgW = 680;
    const svgH = 224;
    const sidePad = 42;
    const padL = sidePad;
    const padR = sidePad;
    const padT = 24;
    const padB = 40;
    const plotR = svgW - padR;
    const plotW = plotR - padL;
    const plotH = svgH - padT - padB;
    const count = pts.length;
    const slotW = plotW / Math.max(1, count);

    const yFor = (val: number) =>
      padT + plotH - (Math.min(100, Math.max(0, val)) / 100) * plotH;
    const xFor = (idx: number) =>
      count === 1 ? padL + plotW / 2 : padL + slotW * idx + slotW / 2;

    const axisLabelFor = (shortLabel: string) => {
      if (slotW >= 46) return shortLabel;
      if (slotW >= 28) return shortLabel.replace(/^Bab\s*/i, 'B');
      return shortLabel.replace(/^Bab\s*/i, '');
    };

    const gridSvg = [0, 25, 50, 75, 100]
      .map((tick) => {
        const ty = yFor(tick);
        return `<line x1="${padL}" x2="${plotR}" y1="${ty}" y2="${ty}" stroke="${tick === 0 ? '#cbd5e1' : '#e2e8f0'}" stroke-width="1" />
                <text x="${padL - 7}" y="${ty + 3.5}" text-anchor="end" fill="#94a3b8" font-size="10" font-family="JetBrains Mono, monospace">${tick}</text>`;
      })
      .join('');

    const kkmSvg =
      payload.kkm > 0 && payload.kkm <= 100
        ? `<line x1="${padL}" x2="${plotR}" y1="${yFor(payload.kkm)}" y2="${yFor(payload.kkm)}" stroke="#d97706" stroke-width="1.25" stroke-dasharray="4 4" />
           <text x="${plotR + 7}" y="${yFor(payload.kkm) - 1.5}" text-anchor="start" fill="#b45309" font-size="8.5" font-weight="600" font-family="JetBrains Mono, monospace">KKM</text>
           <text x="${plotR + 7}" y="${yFor(payload.kkm) + 8.5}" text-anchor="start" fill="#b45309" font-size="10" font-weight="700" font-family="JetBrains Mono, monospace">${payload.kkm}</text>`
        : '';

    let seriesSvg = '';
    if (payload.chartMode === 'bar') {
      const barW = Math.min(42, Math.max(12, slotW * 0.5));
      const barR = barW < 14 ? 3 : 5.5;
      seriesSvg = pts
        .map((pt, idx) => {
          const cx = xFor(idx);
          const xLbl = escapeHtml(axisLabelFor(pt.shortLabel));
          if (pt.score === null) {
            const ph = 22;
            const py = padT + plotH - ph;
            return `<path d="${buildTopRoundedSvgBarPath(cx - barW / 2, py, barW, ph, barR)}" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="3 3" />
                    <text x="${cx}" y="${py - 5}" text-anchor="middle" fill="#94a3b8" font-size="9">${slotW >= 36 ? 'Belum' : '—'}</text>
                    <text x="${cx}" y="${padT + plotH + 16}" text-anchor="middle" fill="#64748b" font-size="10.5" font-weight="600">${xLbl}</text>`;
          }
          const topY = yFor(pt.score);
          const barH = Math.max(4, padT + plotH - topY);
          const fill = pt.belowKkm ? '#e11d48' : pt.isHighest ? '#059669' : '#0f766e';
          const scoreColor = pt.belowKkm ? '#be123c' : pt.isHighest ? '#047857' : '#0f172a';
          const subTag =
            slotW >= 46
              ? pt.isHighest
                ? `<text x="${cx}" y="${padT + plotH + 29}" text-anchor="middle" fill="#047857" font-size="8.5" font-weight="600">Tertinggi</text>`
                : pt.isLowest
                  ? `<text x="${cx}" y="${padT + plotH + 29}" text-anchor="middle" fill="#b45309" font-size="8.5" font-weight="600">Terendah</text>`
                  : ''
              : '';
          return `<path d="${buildTopRoundedSvgBarPath(cx - barW / 2, topY, barW, barH, barR)}" fill="${fill}" />
                  <text x="${cx}" y="${Math.max(13, topY - 6)}" text-anchor="middle" fill="${scoreColor}" font-size="10.5" font-weight="700" font-family="JetBrains Mono, monospace">${escapeHtml(formatScoreNumber(pt.score))}</text>
                  <text x="${cx}" y="${padT + plotH + 16}" text-anchor="middle" fill="#334155" font-size="10.5" font-weight="600">${xLbl}</text>
                  ${subTag}`;
        })
        .join('');
    } else {
      const graded = pts
        .map((pt, idx) => (pt.score !== null ? { pt, x: xFor(idx), y: yFor(pt.score) } : null))
        .filter((c): c is { pt: ChapterEvaluationPoint; x: number; y: number } => c !== null);

      const linePath =
        graded.length >= 2
          ? graded.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ')
          : '';
      const areaPath =
        graded.length >= 2
          ? `${linePath} L ${graded[graded.length - 1].x} ${padT + plotH} L ${graded[0].x} ${padT + plotH} Z`
          : '';

      const pathSvg = `${areaPath ? `<path d="${areaPath}" fill="url(#ev-print-area-grad)" />` : ''}${
        linePath
          ? `<path d="${linePath}" fill="none" stroke="#0f766e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />`
          : ''
      }`;

      const nodesSvg = pts
        .map((pt, idx) => {
          const cx = xFor(idx);
          const xLbl = escapeHtml(axisLabelFor(pt.shortLabel));
          if (pt.score === null) {
            return `<circle cx="${cx}" cy="${padT + plotH - 11}" r="4.2" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="2 2" />
                    <text x="${cx}" y="${padT + plotH - 20}" text-anchor="middle" fill="#94a3b8" font-size="9">${slotW >= 36 ? 'Belum' : '—'}</text>
                    <text x="${cx}" y="${padT + plotH + 16}" text-anchor="middle" fill="#64748b" font-size="10.5" font-weight="600">${xLbl}</text>`;
          }
          const cy = yFor(pt.score);
          const fill = pt.belowKkm ? '#e11d48' : pt.isHighest ? '#059669' : '#0f766e';
          const scoreColor = pt.belowKkm ? '#be123c' : pt.isHighest ? '#047857' : '#0f172a';
          const subTag =
            slotW >= 46
              ? pt.isHighest
                ? `<text x="${cx}" y="${padT + plotH + 29}" text-anchor="middle" fill="#047857" font-size="8.5" font-weight="600">Tertinggi</text>`
                : pt.isLowest
                  ? `<text x="${cx}" y="${padT + plotH + 29}" text-anchor="middle" fill="#b45309" font-size="8.5" font-weight="600">Terendah</text>`
                  : ''
              : '';
          return `<circle cx="${cx}" cy="${cy}" r="4.8" fill="${fill}" stroke="#ffffff" stroke-width="2" />
                  <text x="${cx}" y="${Math.max(13, cy - 9)}" text-anchor="middle" fill="${scoreColor}" font-size="10.5" font-weight="700" font-family="JetBrains Mono, monospace">${escapeHtml(formatScoreNumber(pt.score))}</text>
                  <text x="${cx}" y="${padT + plotH + 16}" text-anchor="middle" fill="#334155" font-size="10.5" font-weight="600">${xLbl}</text>
                  ${subTag}`;
        })
        .join('');

      seriesSvg = `${pathSvg}${nodesSvg}`;
    }

    const modeTitle = payload.chartMode === 'line' ? 'Grafik Garis' : 'Grafik Batang';
    return `
      <div class="ev-chart-box">
        <div class="ev-chart-head">
          <span class="ev-chart-title">Visualisasi Perkembangan Nilai (${modeTitle})</span>
          <div class="ev-chart-legend">
            <span><i style="background:#059669;"></i>Tertinggi</span>
            <span><i style="background:#0f766e;"></i>Tuntas (&ge; ${payload.kkm})</span>
            <span><i style="background:#e11d48;"></i>&lt; ${payload.kkm}</span>
          </div>
        </div>
        <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" style="display:block;height:auto;" role="img" aria-label="Grafik perkembangan nilai per bab">
          <defs>
            <linearGradient id="ev-print-area-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0f766e" stop-opacity="0.2" />
              <stop offset="100%" stop-color="#0f766e" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          ${gridSvg}
          ${kkmSvg}
          ${seriesSvg}
        </svg>
      </div>
    `;
  };

  const chartSvgHtml = buildPrintChartSvgHtml();

  const chapterRowsHtml =
    payload.chapterPoints.length === 0
      ? '<p class="ev-muted">Belum ada bab yang tercatat pada mata pelajaran ini.</p>'
      : payload.chapterPoints
          .map((pt) => {
            const pct = pt.score !== null ? Math.min(100, Math.max(0, pt.score)) : 0;
            const fillColor = pt.belowKkm ? '#e11d48' : pt.isHighest ? '#059669' : '#0f766e';
            const tpSubHtml =
              pt.objectives.length > 0
                ? `<div class="ev-ch-tp-desc">${escapeHtml(pt.chapterTpDescription)}</div>`
                : '';
            return `
              <div class="ev-ch-item">
                <div class="ev-ch-row">
                  <div class="ev-ch-name">${escapeHtml(pt.fullLabel)}</div>
                  <div class="ev-ch-bar-track">
                    ${pt.score !== null ? `<div class="ev-ch-bar-fill" style="width:${pct}%;background:${fillColor};"></div>` : ''}
                  </div>
                  <div class="ev-ch-score ${pt.score === null ? 'empty' : pt.belowKkm ? 'low' : ''}">
                    ${escapeHtml(formatScoreNumber(pt.score))}
                  </div>
                </div>
                ${tpSubHtml}
              </div>
            `;
          })
          .join('');

  const renderBullets = (items: string[]) =>
    items.length === 0
      ? ''
      : `<ul class="ev-bullets">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;

  return `
    <div class="ev-sheet">
      <div class="ev-top-accent"></div>
      <div class="ev-header">
        <div>
          <h1 class="ev-title">Evaluasi Belajar</h1>
          <div class="ev-subtitle">
            ${escapeHtml(
              [
                payload.subjectName,
                payload.className,
                payload.periodLabel || [payload.academicYear, payload.semester ? `Semester ${payload.semester}` : ''].filter(Boolean).join(' · '),
              ]
                .filter(Boolean)
                .join(' · '),
            )}
          </div>
        </div>
        <div class="ev-brand">
          <div class="ev-brand-name">SIAKAD Presisi</div>
          <div class="ev-printed">Dicetak ${escapeHtml(formatPrintedDateId())}</div>
        </div>
      </div>

      <div class="ev-id-card">
        <div>
          <div class="ev-student-name">${escapeHtml(payload.studentName)}</div>
          <div class="ev-meta">
            NIS ${escapeHtml(payload.studentNis || '-')} · Kelas ${escapeHtml(payload.className)}${
              payload.majorName && payload.majorName !== '-' ? ` · ${escapeHtml(payload.majorName)}` : ''
            }
          </div>
        </div>
        <div class="ev-id-right">
          <div>Mapel: <strong>${escapeHtml(payload.subjectName)}</strong></div>
          ${payload.teacherName ? `<div>Guru Pengampu: <strong>${escapeHtml(payload.teacherName)}</strong></div>` : ''}
          <div>${escapeHtml([payload.academicYear ? `TA ${payload.academicYear}` : '', payload.semester ? `Semester ${payload.semester}` : ''].filter(Boolean).join(' · '))}</div>
        </div>
      </div>

      <section class="ev-section">
        <div class="ev-sec-head">
          <h2>1. Ringkasan Kehadiran</h2>
          <div class="ev-mono ev-teal">${escapeHtml(attPctText)} · ${payload.attendance.totalMeetings} Pertemuan</div>
        </div>
        <div class="ev-progress-track">
          <div class="ev-progress-fill" style="width:${barPct}%;background:${barColor};"></div>
        </div>
        <div class="ev-att-grid">${attCardsHtml}</div>
      </section>

      <section class="ev-section">
        <div class="ev-sec-head">
          <h2>2. Kedisiplinan Mengikuti Asesmen</h2>
          <div class="ev-mono ev-teal">${
            payload.assessmentDiscipline.participationRate !== null
              ? `${payload.assessmentDiscipline.participationRate.toFixed(1)}% · ${escapeHtml(payload.assessmentDiscipline.disciplineLabel)} · ${payload.assessmentDiscipline.completedAssessments}/${payload.assessmentDiscipline.totalAssessments} Asesmen`
              : 'Belum Ada Data'
          }</div>
        </div>
        <div class="ev-disc-summary-grid">
          <div class="ev-stat-box">
            <div class="ev-stat-label">Asesmen Diikuti</div>
            <div class="ev-stat-val">${payload.assessmentDiscipline.completedAssessments} / ${payload.assessmentDiscipline.totalAssessments}</div>
            <div class="ev-muted-sm">${payload.assessmentDiscipline.missingAssessments > 0 ? `${payload.assessmentDiscipline.missingAssessments} belum diikuti` : 'Seluruh asesmen diikuti'}</div>
          </div>
          <div class="ev-stat-box ${payload.assessmentDiscipline.presentWithoutAssessmentCount > 0 ? 'ev-disc-alert' : 'ev-disc-good'}">
            <div class="ev-stat-label">Hadir Tidak Ikut Asesmen</div>
            <div class="ev-stat-val">${payload.assessmentDiscipline.presentWithoutAssessmentCount} kali</div>
            <div class="ev-muted-sm">${payload.assessmentDiscipline.syncedAssessmentCount > 0 ? `Sinkron ${payload.assessmentDiscipline.syncedAssessmentCount} tanggal hadir` : 'Belum ada tanggal sinkron'}</div>
          </div>
          <div class="ev-stat-box">
            <div class="ev-stat-label">Kepatuhan Saat Hadir</div>
            <div class="ev-stat-val">${payload.assessmentDiscipline.presentComplianceRate !== null ? `${payload.assessmentDiscipline.presentComplianceRate.toFixed(1)}%` : '-'}</div>
            <div class="ev-muted-sm">${payload.assessmentDiscipline.syncedAssessmentCount > 0 ? `${payload.assessmentDiscipline.presentFollowedCount}/${payload.assessmentDiscipline.syncedAssessmentCount} asesmen pada tanggal hadir` : 'Menunggu data sinkron'}</div>
          </div>
        </div>
        ${
          payload.assessmentDiscipline.presentWithoutAssessmentItems.length > 0
            ? `<div class="ev-disc-missed-box">
                 <strong>Hadir pada tanggal yang sama tetapi tidak mengikuti asesmen:</strong>
                 ${payload.assessmentDiscipline.presentWithoutAssessmentItems
                   .slice(0, 8)
                   .map(
                     (item) =>
                       `${escapeHtml(item.dateFormatted)} — ${escapeHtml(item.title)} (${escapeHtml(item.activityTypeLabel)})`,
                   )
                   .join('; ')}
               </div>`
            : ''
        }
        ${
          payload.assessmentDiscipline.activityTypeRates.length > 0
            ? `<div class="ev-disc-types-grid">
                 ${payload.assessmentDiscipline.activityTypeRates
                   .map(
                     (tr) => `
                       <div class="ev-disc-type-card">
                         <div class="ev-disc-type-head">
                           <span>${escapeHtml(tr.label)}</span>
                           <span class="ev-mono">${tr.completionRate.toFixed(0)}%</span>
                         </div>
                         <div class="ev-ch-bar-track" style="margin:4px 0;">
                           <div class="ev-ch-bar-fill" style="width:${Math.min(100, tr.completionRate)}%;background:${tr.completionRate >= 80 ? '#0f766e' : tr.completionRate >= 60 ? '#d97706' : '#e11d48'};"></div>
                         </div>
                         <div class="ev-muted-sm">${tr.completedCount}/${tr.totalCount} selesai · Rata ${tr.averageScore !== null ? escapeHtml(formatScoreNumber(tr.averageScore)) : '-'}</div>
                       </div>
                     `,
                   )
                   .join('')}
               </div>`
            : ''
        }
      </section>

      <section class="ev-section">
        <div class="ev-sec-head">
          <h2>3. Evaluasi Perkembangan Nilai per Bab</h2>
          <div class="ev-muted-sm">Statistik evaluasi pembelajaran · KKM ${payload.kkm} (bukan nilai akhir rapor)</div>
        </div>
        ${statsHtml}
        ${chartSvgHtml}
        <div class="ev-ch-list">${chapterRowsHtml}</div>
      </section>

      <section class="ev-section">
        <div class="ev-sec-head">
          <h2>4. Kesimpulan Evaluasi Perkembangan Belajar</h2>
        </div>
        <div class="ev-concl-grid">
          <div class="ev-concl-box">
            <div class="ev-concl-kicker">A. Aspek Kehadiran</div>
            <div class="ev-concl-head">${escapeHtml(payload.conclusion.attendanceHeadline)}</div>
            <p class="ev-concl-text">${escapeHtml(payload.conclusion.attendanceSummary)}</p>
            ${renderBullets(payload.conclusion.attendanceDetailPoints)}
          </div>
          <div class="ev-concl-box">
            <div class="ev-concl-kicker">B. Aspek Perkembangan Hasil Belajar</div>
            <div class="ev-concl-head">${escapeHtml(payload.conclusion.learningHeadline)}</div>
            <p class="ev-concl-text">${escapeHtml(payload.conclusion.learningSummary)}</p>
            ${renderBullets(payload.conclusion.learningDetailPoints)}
          </div>
        </div>
        <div class="ev-concl-box ev-tp-box">
          <div class="ev-concl-kicker">C. Deskripsi Capaian TP (Tujuan Pembelajaran) &amp; Keterkaitan Bab (Lingkup Materi)</div>
          <div class="ev-concl-head">${escapeHtml(payload.conclusion.tpNarrativeHeadline)}</div>
          <p class="ev-concl-text">${escapeHtml(payload.conclusion.tpNarrativeSummary)}</p>
          ${renderBullets(payload.conclusion.tpDetailPoints)}
        </div>
        <div class="ev-overall-box">
          <div class="ev-concl-kicker">Kesimpulan Terpadu — ${escapeHtml(payload.conclusion.overallHeadline)}</div>
          <p class="ev-concl-text">${escapeHtml(payload.conclusion.overallSummary)}</p>
        </div>
      </section>
    </div>
  `;
}

const PRINT_STYLE_ID = 'siakad-evaluation-print-styles';
const PRINT_ROOT_ID = 'siakad-evaluation-print-root';

function ensurePrintStylesInjected(): void {
  if (document.getElementById(PRINT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = PRINT_STYLE_ID;
  style.textContent = `
    #${PRINT_ROOT_ID} { display: none; }
    @media print {
      @page { size: A4 portrait; margin: 12mm 14mm; }
      body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
      #${PRINT_ROOT_ID} {
        display: block !important;
        background: #ffffff !important;
        color: #0f172a !important;
        font-family: 'DM Sans', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      #${PRINT_ROOT_ID} .ev-top-accent { height: 4px; background: #0f766e; border-radius: 99px; margin-bottom: 14px; }
      #${PRINT_ROOT_ID} .ev-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; }
      #${PRINT_ROOT_ID} .ev-title { font-size: 18px; font-weight: 800; margin: 0; color: #0f172a; }
      #${PRINT_ROOT_ID} .ev-subtitle { font-size: 11px; color: #475569; margin-top: 3px; }
      #${PRINT_ROOT_ID} .ev-brand { text-align: right; }
      #${PRINT_ROOT_ID} .ev-brand-name { font-size: 11px; font-weight: 700; color: #0f766e; }
      #${PRINT_ROOT_ID} .ev-printed { font-size: 10px; color: #64748b; margin-top: 2px; }
      #${PRINT_ROOT_ID} .ev-id-card { display: flex; justify-content: space-between; align-items: center; gap: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 11px 14px; margin-bottom: 16px; }
      #${PRINT_ROOT_ID} .ev-student-name { font-size: 14px; font-weight: 700; color: #0f172a; }
      #${PRINT_ROOT_ID} .ev-meta { font-size: 11px; color: #475569; margin-top: 2px; }
      #${PRINT_ROOT_ID} .ev-id-right { font-size: 10.5px; color: #475569; text-align: right; line-height: 1.5; }
      #${PRINT_ROOT_ID} .ev-section { margin-bottom: 16px; break-inside: avoid; }
      #${PRINT_ROOT_ID} .ev-sec-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 8px; }
      #${PRINT_ROOT_ID} .ev-sec-head h2 { font-size: 12.5px; font-weight: 700; margin: 0; color: #0f172a; }
      #${PRINT_ROOT_ID} .ev-mono { font-family: 'JetBrains Mono', monospace; font-size: 10.5px; font-weight: 700; }
      #${PRINT_ROOT_ID} .ev-teal { color: #0f766e; }
      #${PRINT_ROOT_ID} .ev-muted, #${PRINT_ROOT_ID} .ev-muted-sm { font-size: 10px; color: #64748b; }
      #${PRINT_ROOT_ID} .ev-progress-track { height: 6px; background: #e2e8f0; border-radius: 99px; overflow: hidden; margin-bottom: 10px; }
      #${PRINT_ROOT_ID} .ev-progress-fill { height: 100%; border-radius: 99px; }
      #${PRINT_ROOT_ID} .ev-att-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
      #${PRINT_ROOT_ID} .ev-att-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
      #${PRINT_ROOT_ID} .ev-att-label { font-size: 10px; font-weight: 700; }
      #${PRINT_ROOT_ID} .ev-att-num { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
      #${PRINT_ROOT_ID} .ev-stats-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 10px; }
      #${PRINT_ROOT_ID} .ev-stat-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 9px; }
      #${PRINT_ROOT_ID} .ev-stat-label { font-size: 9.5px; color: #64748b; }
      #${PRINT_ROOT_ID} .ev-stat-val { font-size: 11.5px; font-weight: 700; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
      #${PRINT_ROOT_ID} .ev-sub { font-weight: 500; color: #64748b; font-size: 9.5px; }
      #${PRINT_ROOT_ID} .ev-chart-box { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px 6px; margin-bottom: 10px; break-inside: avoid; }
      #${PRINT_ROOT_ID} .ev-chart-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
      #${PRINT_ROOT_ID} .ev-chart-title { font-size: 10px; font-weight: 700; color: #334155; }
      #${PRINT_ROOT_ID} .ev-chart-legend { display: flex; align-items: center; gap: 10px; font-size: 9px; color: #64748b; }
      #${PRINT_ROOT_ID} .ev-chart-legend span { display: inline-flex; align-items: center; gap: 4px; }
      #${PRINT_ROOT_ID} .ev-chart-legend i { display: inline-block; width: 7px; height: 7px; border-radius: 2px; }
      #${PRINT_ROOT_ID} .ev-ch-list { border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
      #${PRINT_ROOT_ID} .ev-ch-item { padding: 7px 10px; border-bottom: 1px solid #f1f5f9; }
      #${PRINT_ROOT_ID} .ev-ch-item:last-child { border-bottom: none; }
      #${PRINT_ROOT_ID} .ev-ch-row { display: grid; grid-template-columns: 180px 1fr 78px; align-items: center; gap: 10px; }
      #${PRINT_ROOT_ID} .ev-ch-tp-desc { font-size: 9.2px; color: #475569; line-height: 1.4; margin-top: 3px; }
      #${PRINT_ROOT_ID} .ev-ch-name { font-size: 10.5px; font-weight: 600; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${PRINT_ROOT_ID} .ev-ch-bar-track { height: 7px; background: #f1f5f9; border-radius: 99px; overflow: hidden; }
      #${PRINT_ROOT_ID} .ev-ch-bar-fill { height: 100%; border-radius: 99px; }
      #${PRINT_ROOT_ID} .ev-ch-score { font-size: 11px; font-weight: 700; text-align: right; color: #0f172a; font-variant-numeric: tabular-nums; }
      #${PRINT_ROOT_ID} .ev-ch-score.low { color: #be123c; }
      #${PRINT_ROOT_ID} .ev-ch-score.empty { font-weight: 500; font-style: italic; color: #94a3b8; font-size: 10px; }
      #${PRINT_ROOT_ID} .ev-concl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
      #${PRINT_ROOT_ID} .ev-concl-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; }
      #${PRINT_ROOT_ID} .ev-tp-box { margin-bottom: 10px; }
      #${PRINT_ROOT_ID} .ev-overall-box { background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 10px 12px; }
      #${PRINT_ROOT_ID} .ev-concl-kicker { font-size: 10px; font-weight: 700; color: #0f766e; margin-bottom: 3px; }
      #${PRINT_ROOT_ID} .ev-concl-head { font-size: 11.5px; font-weight: 700; color: #0f172a; margin-bottom: 4px; }
      #${PRINT_ROOT_ID} .ev-concl-text { font-size: 10.5px; color: #334155; line-height: 1.5; margin: 0; }
      #${PRINT_ROOT_ID} .ev-bullets { margin: 6px 0 0 14px; padding: 0; font-size: 10px; color: #475569; line-height: 1.45; }
      #${PRINT_ROOT_ID} .ev-bullets li { margin-bottom: 3px; }
      #${PRINT_ROOT_ID} .ev-disc-summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; }
      #${PRINT_ROOT_ID} .ev-disc-alert { background: #fff1f2 !important; border-color: #fecdd3 !important; }
      #${PRINT_ROOT_ID} .ev-disc-alert .ev-stat-val { color: #be123c !important; }
      #${PRINT_ROOT_ID} .ev-disc-good { background: #ecfdf5 !important; border-color: #a7f3d0 !important; }
      #${PRINT_ROOT_ID} .ev-disc-good .ev-stat-val { color: #065f46 !important; }
      #${PRINT_ROOT_ID} .ev-disc-missed-box { background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 7px 10px; font-size: 9.5px; color: #9f1239; line-height: 1.45; margin-bottom: 8px; }
      #${PRINT_ROOT_ID} .ev-disc-types-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      #${PRINT_ROOT_ID} .ev-disc-type-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 9px; }
      #${PRINT_ROOT_ID} .ev-disc-type-head { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; font-size: 10px; font-weight: 700; color: #0f172a; }
    }
  `;
  document.head.appendChild(style);
}

const UNSAFE_PRINT_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'style',
  'base',
  'form',
  'input',
  'textarea',
  'button',
  'select',
]);

function sanitizePrintNodeTree(node: Node): void {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (UNSAFE_PRINT_TAGS.has(tag)) {
        el.remove();
        continue;
      }
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (
          name.startsWith('on') ||
          name === 'srcdoc' ||
          ((name === 'href' || name === 'src' || name === 'xlink:href') &&
            (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:')))
        ) {
          el.removeAttribute(attr.name);
        }
      }
      sanitizePrintNodeTree(el);
    }
  }
}

function mountSanitizedPrintHtml(container: HTMLElement, rawHtml: string): void {
  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(rawHtml, 'text/html');
  sanitizePrintNodeTree(parsedDoc.body);
  const importedNodes = Array.from(parsedDoc.body.childNodes).map((n) =>
    document.importNode(n, true),
  );
  container.replaceChildren(...importedNodes);
}

export function triggerDirectBrowserPrint(payload: CombinedRecapExportPayload): {
  triggered: boolean;
} {
  try {
    ensurePrintStylesInjected();
    let rootEl = document.getElementById(PRINT_ROOT_ID);
    if (!rootEl) {
      rootEl = document.createElement('div');
      rootEl.id = PRINT_ROOT_ID;
      document.body.appendChild(rootEl);
    }
    mountSanitizedPrintHtml(rootEl, buildCombinedRecapPrintBodyHtml(payload));

    let afterPrintFired = false;
    const cleanup = () => {
      afterPrintFired = true;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    const startTs = Date.now();
    window.print();
    const elapsedMs = Date.now() - startTs;

    // Detect sandboxed iframe / WebView where window.print() is silently ignored
    const likelyBlocked = window.self !== window.top && elapsedMs < 35 && !afterPrintFired;
    if (likelyBlocked) {
      window.removeEventListener('afterprint', cleanup);
      return { triggered: false };
    }
    return { triggered: true };
  } catch {
    return { triggered: false };
  }
}
