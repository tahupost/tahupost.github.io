import { jsPDF } from 'jspdf';
import { AttendanceSummary } from '../types/academic';
import {
  ATTENDANCE_STATUS_VISUALS,
  ChapterEvaluationPoint,
  ChapterEvaluationStats,
  StudentEvaluationConclusion,
  formatScoreNumber,
} from './evaluationAnalytics';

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
  attendance: AttendanceSummary;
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

  y += cardH + 8;

  // 3. Evaluasi Perkembangan Nilai per Bab
  ensureSpace(45);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Evaluasi Perkembangan Nilai per Bab', marginX, y);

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

  // Chapter bar rows
  if (payload.chapterPoints.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada bab yang tercatat pada mata pelajaran ini.', marginX, y + 3);
    y += 9;
  } else {
    const labelColW = 66;
    const scoreColW = 24;
    const barColW = contentWidth - labelColW - scoreColW - 6;

    for (const pt of payload.chapterPoints) {
      ensureSpace(9.5);
      const rowH = 8.2;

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
  doc.text('3. Kesimpulan Evaluasi Perkembangan Belajar', marginX, y);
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

  const chapterRowsHtml =
    payload.chapterPoints.length === 0
      ? '<p class="ev-muted">Belum ada bab yang tercatat pada mata pelajaran ini.</p>'
      : payload.chapterPoints
          .map((pt) => {
            const pct = pt.score !== null ? Math.min(100, Math.max(0, pt.score)) : 0;
            const fillColor = pt.belowKkm ? '#e11d48' : pt.isHighest ? '#059669' : '#0f766e';
            return `
              <div class="ev-ch-row">
                <div class="ev-ch-name">${escapeHtml(pt.fullLabel)}</div>
                <div class="ev-ch-bar-track">
                  ${pt.score !== null ? `<div class="ev-ch-bar-fill" style="width:${pct}%;background:${fillColor};"></div>` : ''}
                </div>
                <div class="ev-ch-score ${pt.score === null ? 'empty' : pt.belowKkm ? 'low' : ''}">
                  ${escapeHtml(formatScoreNumber(pt.score))}
                </div>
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
          <h2>2. Evaluasi Perkembangan Nilai per Bab</h2>
          <div class="ev-muted-sm">Statistik evaluasi pembelajaran · KKM ${payload.kkm} (bukan nilai akhir rapor)</div>
        </div>
        ${statsHtml}
        <div class="ev-ch-list">${chapterRowsHtml}</div>
      </section>

      <section class="ev-section">
        <div class="ev-sec-head">
          <h2>3. Kesimpulan Evaluasi Perkembangan Belajar</h2>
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
      #${PRINT_ROOT_ID} .ev-ch-list { border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
      #${PRINT_ROOT_ID} .ev-ch-row { display: grid; grid-template-columns: 180px 1fr 78px; align-items: center; gap: 10px; padding: 7px 10px; border-bottom: 1px solid #f1f5f9; }
      #${PRINT_ROOT_ID} .ev-ch-row:last-child { border-bottom: none; }
      #${PRINT_ROOT_ID} .ev-ch-name { font-size: 10.5px; font-weight: 600; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #${PRINT_ROOT_ID} .ev-ch-bar-track { height: 7px; background: #f1f5f9; border-radius: 99px; overflow: hidden; }
      #${PRINT_ROOT_ID} .ev-ch-bar-fill { height: 100%; border-radius: 99px; }
      #${PRINT_ROOT_ID} .ev-ch-score { font-size: 11px; font-weight: 700; text-align: right; color: #0f172a; font-variant-numeric: tabular-nums; }
      #${PRINT_ROOT_ID} .ev-ch-score.low { color: #be123c; }
      #${PRINT_ROOT_ID} .ev-ch-score.empty { font-weight: 500; font-style: italic; color: #94a3b8; font-size: 10px; }
      #${PRINT_ROOT_ID} .ev-concl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
      #${PRINT_ROOT_ID} .ev-concl-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; }
      #${PRINT_ROOT_ID} .ev-overall-box { background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 10px 12px; }
      #${PRINT_ROOT_ID} .ev-concl-kicker { font-size: 10px; font-weight: 700; color: #0f766e; margin-bottom: 3px; }
      #${PRINT_ROOT_ID} .ev-concl-head { font-size: 11.5px; font-weight: 700; color: #0f172a; margin-bottom: 4px; }
      #${PRINT_ROOT_ID} .ev-concl-text { font-size: 10.5px; color: #334155; line-height: 1.5; margin: 0; }
      #${PRINT_ROOT_ID} .ev-bullets { margin: 6px 0 0 14px; padding: 0; font-size: 10px; color: #475569; line-height: 1.45; }
      #${PRINT_ROOT_ID} .ev-bullets li { margin-bottom: 3px; }
    }
  `;
  document.head.appendChild(style);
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
    rootEl.innerHTML = buildCombinedRecapPrintBodyHtml(payload);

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
