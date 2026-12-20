import { jsPDF } from 'jspdf';
import {
  AttendanceSession,
  AttendanceStatus,
  AttendanceSummary,
  formatShortDateId,
} from '../types/academic';

export interface RecapActivityExportItem {
  id: string;
  title: string;
  typeLabel: string;
  dateLabel: string;
  score: number | null;
}

export interface RecapAssessmentGroupExport {
  id: string;
  title: string;
  gradedCount: number;
  totalCount: number;
  items: RecapActivityExportItem[];
}

export interface CombinedRecapExportPayload {
  studentName: string;
  studentNis: string;
  className: string;
  majorName: string;
  subjectName: string;
  teacherName: string;
  periodLabel: string;
  totalMeetings: number;
  totalAssessments: number;
  gradedAssessments: number;
  attendance: AttendanceSummary;
  sessions: AttendanceSession[];
  studentId: string;
  groups: RecapAssessmentGroupExport[];
}

const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  H: 'Hadir',
  S: 'Sakit',
  I: 'Izin',
  A: 'Alpa',
  B: 'Bolos',
};

function sanitizeFilePart(raw: string): string {
  return (
    (raw || 'rekap')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'rekap'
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

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Rekap Gabungan Kehadiran & Penilaian', marginX, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 118, 110);
  doc.text('SIAKAD Presisi', pageWidth - marginX, y - 0.5, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const subParts = [
    payload.subjectName,
    payload.periodLabel,
    payload.teacherName ? `Guru: ${payload.teacherName}` : '',
  ].filter(Boolean);
  const headerMetaLines = doc.splitTextToSize(subParts.join('  •  '), contentWidth - 36);
  doc.text(headerMetaLines, marginX, y);

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(`Dicetak ${formatPrintedDateId()}`, pageWidth - marginX, y, { align: 'right' });
  y += Math.max(4.5, headerMetaLines.length * 4) + 2;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 5.5;

  // Identitas Siswa + Ringkasan Aktivitas Box
  const leftColWidth = contentWidth * 0.52 - 22;
  const rightColWidth = contentWidth * 0.48 - 20;
  const nameLines = doc.splitTextToSize(payload.studentName || '-', leftColWidth);
  const classLines = doc.splitTextToSize(payload.className || '-', rightColWidth);
  const nisLines = doc.splitTextToSize(payload.studentNis || '-', leftColWidth);
  const majorLines = doc.splitTextToSize(payload.majorName || '-', rightColWidth);

  const row1Height = Math.max(nameLines.length, classLines.length) * 4.3 + 2;
  const row2Height = Math.max(nisLines.length, majorLines.length) * 4.3 + 2;
  const identityBoxHeight = 8 + row1Height + row2Height + 13;

  ensureSpace(identityBoxHeight + 4);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentWidth, identityBoxHeight, 2.5, 2.5, 'FD');

  const boxStartY = y;
  y += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Identitas Siswa', marginX + 4, y);
  y += 5;

  const col2X = marginX + contentWidth * 0.52;
  doc.setFontSize(8.8);

  // Row 1: Nama & Kelas
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Nama Siswa', marginX + 4, y);
  doc.text('Kelas', col2X, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(nameLines, marginX + 25, y);
  doc.text(classLines, col2X + 18, y);
  y += row1Height;

  // Row 2: NIS & Jurusan
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('NIS', marginX + 4, y);
  doc.text('Jurusan', col2X, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(nisLines, marginX + 25, y);
  doc.text(majorLines, col2X + 18, y);

  // Activity Summary Strip inside card bottom
  const stripY = boxStartY + identityBoxHeight - 10.5;
  doc.setDrawColor(226, 232, 240);
  doc.line(marginX, stripY, pageWidth - marginX, stripY);

  const thirdWidth = contentWidth / 3;
  const summaryCols = [
    { label: 'Pertemuan', value: `${payload.totalMeetings} sesi` },
    {
      label: 'Penilaian',
      value: `${payload.totalAssessments} (${payload.gradedAssessments} terisi)`,
    },
    { label: 'Mata Pelajaran', value: '1 mapel aktif' },
  ];

  summaryCols.forEach((col, i) => {
    const cx = marginX + i * thirdWidth + 4;
    if (i > 0) {
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX + i * thirdWidth, stripY + 1.5, marginX + i * thirdWidth, boxStartY + identityBoxHeight - 1.5);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(col.label, cx, stripY + 4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(col.value, cx, stripY + 8.2);
  });

  y = boxStartY + identityBoxHeight + 7;

  // ==================== RINGKASAN KEHADIRAN ====================
  ensureSpace(38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Ringkasan Kehadiran', marginX, y);

  const attScore = payload.attendance.score;
  const attPctText =
    attScore !== null
      ? `${attScore.toFixed(1)}%  •  ${payload.attendance.label}`
      : 'Belum Ada Data';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 118, 110);
  doc.text(attPctText, pageWidth - marginX, y, { align: 'right' });
  y += 3.5;

  // Progress Bar
  const barPct = attScore !== null ? Math.min(100, Math.max(0, attScore)) : 0;
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(marginX, y, contentWidth, 2.4, 1.2, 1.2, 'F');
  if (barPct > 0) {
    if (barPct >= 80) doc.setFillColor(15, 118, 110);
    else if (barPct >= 60) doc.setFillColor(217, 119, 6);
    else doc.setFillColor(225, 29, 72);
    doc.roundedRect(marginX, y, Math.max(2.4, (contentWidth * barPct) / 100), 2.4, 1.2, 1.2, 'F');
  }
  y += 5.5;

  // 4 Stat Cards
  const statGap = 3;
  const statBoxWidth = (contentWidth - statGap * 3) / 4;
  const totalSess = payload.sessions.length;
  const statItems: Array<{
    label: string;
    value: number;
    rgb: [number, number, number];
    bg: [number, number, number];
    border: [number, number, number];
    sub: string;
  }> = [
    {
      label: 'Hadir',
      value: payload.attendance.hadir,
      rgb: [4, 120, 87],
      bg: [236, 253, 245],
      border: [167, 243, 208],
      sub: totalSess > 0 ? `${Math.round((payload.attendance.hadir / totalSess) * 100)}% pertemuan` : '0 pertemuan',
    },
    {
      label: 'Sakit',
      value: payload.attendance.sakit,
      rgb: [3, 105, 161],
      bg: [240, 249, 255],
      border: [186, 230, 253],
      sub: totalSess > 0 ? `${Math.round((payload.attendance.sakit / totalSess) * 100)}% pertemuan` : '0 pertemuan',
    },
    {
      label: 'Izin',
      value: payload.attendance.izin,
      rgb: [180, 83, 9],
      bg: [255, 251, 235],
      border: [253, 230, 138],
      sub: totalSess > 0 ? `${Math.round((payload.attendance.izin / totalSess) * 100)}% pertemuan` : '0 pertemuan',
    },
    {
      label: 'Alpa',
      value: payload.attendance.alpa,
      rgb: [190, 18, 60],
      bg: [255, 241, 242],
      border: [254, 205, 211],
      sub:
        payload.attendance.bolos > 0
          ? `+${payload.attendance.bolos} bolos`
          : totalSess > 0
            ? `${Math.round((payload.attendance.alpa / totalSess) * 100)}% pertemuan`
            : '0 pertemuan',
    },
  ];

  statItems.forEach((item, index) => {
    const bx = marginX + index * (statBoxWidth + statGap);
    doc.setFillColor(item.bg[0], item.bg[1], item.bg[2]);
    doc.setDrawColor(item.border[0], item.border[1], item.border[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, y, statBoxWidth, 19, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(item.label, bx + 3.5, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(item.rgb[0], item.rgb[1], item.rgb[2]);
    doc.text(String(item.value), bx + 3.5, y + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(item.sub, bx + 3.5, y + 16.5);
  });

  y += 23;
  if (payload.attendance.bolos > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(190, 18, 60);
    doc.text(
      `Catatan tambahan: ${payload.attendance.bolos} pertemuan tercatat Bolos.`,
      marginX,
      y,
    );
    y += 4.5;
  }

  // ==================== RIWAYAT KEHADIRAN ====================
  y += 2;
  ensureSpace(22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Riwayat Kehadiran`, marginX, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`${payload.sessions.length} pertemuan tercatat`, pageWidth - marginX, y, {
    align: 'right',
  });
  y += 4.5;

  const colMeetingW = 30;
  const colDateW = 40;
  const colStatusW = 24;
  const colTopicW = contentWidth - colMeetingW - colDateW - colStatusW;

  const drawAttendanceHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentWidth, 7, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text('Pertemuan', marginX + 2.5, y + 4.7);
    doc.text('Hari & Tanggal', marginX + colMeetingW + 2, y + 4.7);
    doc.text('Topik / Materi', marginX + colMeetingW + colDateW + 2, y + 4.7);
    doc.text('Status', pageWidth - marginX - 2.5, y + 4.7, { align: 'right' });
    y += 7;
  };

  if (payload.sessions.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(148, 163, 184);
    doc.text('Belum ada sesi absensi yang tercatat.', marginX, y + 3);
    y += 8;
  } else {
    drawAttendanceHeader();

    payload.sessions.forEach((session, idx) => {
      const status = session.records?.[payload.studentId];
      const statusText = status ? ATTENDANCE_STATUS_LABEL[status] : 'Belum Diisi';
      const meetingLabel = `Pertemuan ke-${session.meetingNumber}`;
      const dateStr = `${session.dayName ? `${session.dayName}, ` : ''}${formatShortDateId(session.date)}`;
      const topicText = session.topic?.trim() || 'Pertemuan pembelajaran';
      const topicLines = doc.splitTextToSize(topicText, colTopicW - 4);
      const rowHeight = Math.max(6.8, topicLines.length * 3.9 + 3);

      if (ensureSpace(rowHeight + 2)) {
        drawAttendanceHeader();
      }

      if (idx % 2 === 1) {
        doc.setFillColor(250, 251, 253);
        doc.rect(marginX, y, contentWidth, rowHeight, 'F');
      }

      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + rowHeight, pageWidth - marginX, y + rowHeight);

      const textY = y + 4.4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      doc.text(meetingLabel, marginX + 2.5, textY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.1);
      doc.setTextColor(71, 85, 105);
      doc.text(dateStr, marginX + colMeetingW + 2, textY);

      doc.setTextColor(30, 41, 59);
      doc.text(topicLines, marginX + colMeetingW + colDateW + 2, textY);

      doc.setFont('helvetica', status ? 'bold' : 'italic');
      doc.setFontSize(8.2);
      if (status === 'H') doc.setTextColor(4, 120, 87);
      else if (status === 'S') doc.setTextColor(3, 105, 161);
      else if (status === 'I') doc.setTextColor(180, 83, 9);
      else if (status === 'A' || status === 'B') doc.setTextColor(190, 18, 60);
      else doc.setTextColor(148, 163, 184);
      doc.text(statusText, pageWidth - marginX - 2.5, textY, { align: 'right' });

      y += rowHeight;
    });
  }

  // ==================== HASIL PENILAIAN ====================
  y += 7;
  ensureSpace(22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Hasil Penilaian — ${payload.subjectName}`, marginX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${payload.gradedAssessments}/${payload.totalAssessments} penilaian terisi`,
    pageWidth - marginX,
    y,
    { align: 'right' },
  );
  y += 5;

  if (payload.groups.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(148, 163, 184);
    doc.text('Belum ada bab atau aktivitas penilaian yang tercatat.', marginX, y + 2);
    y += 7;
  } else {
    for (const group of payload.groups) {
      ensureSpace(15);
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.roundedRect(marginX, y, contentWidth, 7.2, 1.2, 1.2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(30, 41, 59);
      const groupTitleLines = doc.splitTextToSize(group.title, contentWidth - 32);
      doc.text(groupTitleLines[0] || group.title, marginX + 3, y + 4.9);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${group.gradedCount}/${group.totalCount} dinilai`,
        pageWidth - marginX - 3,
        y + 4.9,
        { align: 'right' },
      );
      y += 8.2;

      if (group.items.length === 0) {
        ensureSpace(7);
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.2);
        doc.setTextColor(148, 163, 184);
        doc.text('Belum ada aktivitas penilaian pada bagian ini.', marginX + 3, y + 3);
        y += 7;
        continue;
      }

      for (const item of group.items) {
        const titleLines = doc.splitTextToSize(item.title, contentWidth - 38);
        const rowHeight = Math.max(9.5, titleLines.length * 4 + 5.2);
        ensureSpace(rowHeight + 1.5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(15, 23, 42);
        doc.text(titleLines, marginX + 3, y + 3.8);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(100, 116, 139);
        const metaLine = [item.typeLabel, item.dateLabel].filter(Boolean).join('  •  ');
        doc.text(metaLine, marginX + 3, y + 3.8 + titleLines.length * 4);

        if (item.score !== null) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10.5);
          doc.setTextColor(15, 23, 42);
          doc.text(String(item.score), pageWidth - marginX - 3, y + 5, { align: 'right' });
        } else {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8);
          doc.setTextColor(148, 163, 184);
          doc.text('Belum dinilai', pageWidth - marginX - 3, y + 5, { align: 'right' });
        }

        y += rowHeight;
        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.25);
        doc.line(marginX, y, pageWidth - marginX, y);
        y += 1.2;
      }

      y += 2.5;
    }
  }

  // Page Footers on all pages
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
      `SIAKAD Presisi  •  Rekap Gabungan  •  ${payload.studentName}`,
      marginX,
      pageHeight - 8.2,
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 8.2, {
      align: 'right',
    });
  }

  const fileName = `Rekap_Gabungan_${sanitizeFilePart(payload.studentName)}_${sanitizeFilePart(payload.subjectName)}.pdf`;
  doc.save(fileName);
}

export function buildCombinedRecapPrintBodyHtml(payload: CombinedRecapExportPayload): string {
  const attScore = payload.attendance.score;
  const attPctText =
    attScore !== null
      ? `${attScore.toFixed(1)}% · ${payload.attendance.label}`
      : 'Belum Ada Data';
  const barPct = attScore !== null ? Math.min(100, Math.max(0, attScore)) : 0;
  const barColor =
    barPct >= 80 ? '#0f766e' : barPct >= 60 ? '#d97706' : '#e11d48';

  const groupsHtml =
    payload.groups.length === 0
      ? '<p class="rcp-muted">Belum ada aktivitas penilaian yang tercatat.</p>'
      : payload.groups
          .map((group) => {
            const rowsHtml =
              group.items.length === 0
                ? '<div class="rcp-empty-row">Belum ada aktivitas penilaian pada bagian ini.</div>'
                : group.items
                    .map(
                      (item) => `
                <div class="rcp-activity-row">
                  <div>
                    <div class="rcp-activity-title">${escapeHtml(item.title)}</div>
                    <div class="rcp-activity-meta">${escapeHtml([item.typeLabel, item.dateLabel].filter(Boolean).join(' · '))}</div>
                  </div>
                  <div class="rcp-activity-score ${item.score === null ? 'empty' : ''}">
                    ${item.score !== null ? escapeHtml(String(item.score)) : 'Belum dinilai'}
                  </div>
                </div>
              `,
                    )
                    .join('');

            return `
              <div class="rcp-group-block">
                <div class="rcp-group-header">
                  <span>${escapeHtml(group.title)}</span>
                  <span class="rcp-mono rcp-muted">${group.gradedCount}/${group.totalCount} dinilai</span>
                </div>
                ${rowsHtml}
              </div>
            `;
          })
          .join('');

  const sessionsHtml =
    payload.sessions.length === 0
      ? '<p class="rcp-muted">Belum ada riwayat pertemuan.</p>'
      : `
        <table class="rcp-table">
          <thead>
            <tr>
              <th style="width:118px">Pertemuan</th>
              <th style="width:155px">Hari &amp; Tanggal</th>
              <th>Topik / Materi</th>
              <th style="width:96px;text-align:right">Status</th>
            </tr>
          </thead>
          <tbody>
            ${payload.sessions
              .map((session) => {
                const status = session.records?.[payload.studentId];
                const statusText = status ? ATTENDANCE_STATUS_LABEL[status] : 'Belum Diisi';
                const statusClass =
                  status === 'H'
                    ? 'st-h'
                    : status === 'S'
                      ? 'st-s'
                      : status === 'I'
                        ? 'st-i'
                        : status === 'A' || status === 'B'
                          ? 'st-a'
                          : 'rcp-muted';
                const dateStr = `${session.dayName ? `${session.dayName}, ` : ''}${formatShortDateId(session.date)}`;
                return `
                  <tr>
                    <td class="rcp-mono" style="font-weight:600">Pertemuan ke-${session.meetingNumber}</td>
                    <td>${escapeHtml(dateStr)}</td>
                    <td>${escapeHtml(session.topic?.trim() || 'Pertemuan pembelajaran')}</td>
                    <td style="text-align:right" class="rcp-status ${statusClass}">${escapeHtml(statusText)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      `;

  return `
    <div class="rcp-sheet">
      <div class="rcp-accent"></div>
      <div class="rcp-header">
        <div>
          <h1 class="rcp-title">Rekap Gabungan Kehadiran &amp; Penilaian</h1>
          <div class="rcp-subtitle">
            ${escapeHtml([payload.subjectName, payload.periodLabel, payload.teacherName ? `Guru: ${payload.teacherName}` : ''].filter(Boolean).join(' · '))}
          </div>
        </div>
        <div class="rcp-brand-right">
          <div class="rcp-brand-name">SIAKAD Presisi</div>
          <div class="rcp-print-date">Dicetak ${escapeHtml(formatPrintedDateId())}</div>
        </div>
      </div>

      <div class="rcp-card">
        <div class="rcp-identity-grid">
          <div><span class="rcp-kv-label">Nama Siswa</span><div class="rcp-kv-value">${escapeHtml(payload.studentName || '-')}</div></div>
          <div><span class="rcp-kv-label">Kelas</span><div class="rcp-kv-value">${escapeHtml(payload.className || '-')}</div></div>
          <div><span class="rcp-kv-label">NIS</span><div class="rcp-kv-value rcp-mono">${escapeHtml(payload.studentNis || '-')}</div></div>
          <div><span class="rcp-kv-label">Jurusan</span><div class="rcp-kv-value">${escapeHtml(payload.majorName || '-')}</div></div>
        </div>
        <div class="rcp-summary-strip">
          <div><span class="rcp-kv-label">Jumlah Pertemuan</span><div class="rcp-kv-value rcp-mono">${payload.totalMeetings} sesi</div></div>
          <div><span class="rcp-kv-label">Jumlah Penilaian</span><div class="rcp-kv-value rcp-mono">${payload.totalAssessments} (${payload.gradedAssessments} terisi)</div></div>
          <div><span class="rcp-kv-label">Mata Pelajaran</span><div class="rcp-kv-value">${escapeHtml(payload.subjectName)}</div></div>
        </div>
      </div>

      <div class="rcp-card">
        <div class="rcp-section-head">
          <h2 class="rcp-section-title">Ringkasan Kehadiran</h2>
          <span class="rcp-mono" style="font-weight:700;color:#0f766e">${escapeHtml(attPctText)}</span>
        </div>
        <div class="rcp-bar-track"><div class="rcp-bar-fill" style="width:${barPct}%;background:${barColor}"></div></div>
        <div class="rcp-att-grid">
          <div class="rcp-att-box"><div class="rcp-kv-label">Hadir</div><div class="rcp-att-num st-h">${payload.attendance.hadir}</div></div>
          <div class="rcp-att-box"><div class="rcp-kv-label">Sakit</div><div class="rcp-att-num st-s">${payload.attendance.sakit}</div></div>
          <div class="rcp-att-box"><div class="rcp-kv-label">Izin</div><div class="rcp-att-num st-i">${payload.attendance.izin}</div></div>
          <div class="rcp-att-box"><div class="rcp-kv-label">Alpa</div><div class="rcp-att-num st-a">${payload.attendance.alpa}</div></div>
        </div>
        ${payload.attendance.bolos > 0 ? `<div style="color:#be123c;font-size:11px;margin-bottom:8px">Catatan tambahan: ${payload.attendance.bolos} pertemuan tercatat Bolos.</div>` : ''}
        ${sessionsHtml}
      </div>

      <div class="rcp-card">
        <div class="rcp-section-head">
          <h2 class="rcp-section-title">Hasil Penilaian · ${escapeHtml(payload.subjectName)}</h2>
          <span class="rcp-mono rcp-muted">${payload.gradedAssessments}/${payload.totalAssessments} terisi</span>
        </div>
        ${groupsHtml}
      </div>
    </div>
  `;
}

const PRINT_SCOPED_CSS = `
  #siakad-recap-print-root { display: none; }
  @media print {
    @page { size: A4 portrait; margin: 12mm; }
    body > *:not(#siakad-recap-print-root) { display: none !important; }
    #siakad-recap-print-root {
      display: block !important;
      background: #ffffff !important;
      color: #0f172a !important;
      font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
      font-size: 12px;
      line-height: 1.5;
    }
    #siakad-recap-print-root * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #siakad-recap-print-root .rcp-accent { height: 4px; background: #0f766e; border-radius: 2px; margin-bottom: 14px; }
    #siakad-recap-print-root .rcp-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 1px solid #cbd5e1; padding-bottom: 10px; margin-bottom: 14px; }
    #siakad-recap-print-root .rcp-title { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; font-size: 17px; font-weight: 700; margin: 0 0 3px 0; color: #0f172a; }
    #siakad-recap-print-root .rcp-subtitle { color: #475569; font-size: 11px; }
    #siakad-recap-print-root .rcp-brand-right { text-align: right; flex-shrink: 0; }
    #siakad-recap-print-root .rcp-brand-name { font-weight: 700; font-size: 11px; color: #0f766e; }
    #siakad-recap-print-root .rcp-print-date { font-size: 10px; color: #64748b; }
    #siakad-recap-print-root .rcp-card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; }
    #siakad-recap-print-root .rcp-identity-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 24px; }
    #siakad-recap-print-root .rcp-kv-label { color: #64748b; font-size: 10.5px; }
    #siakad-recap-print-root .rcp-kv-value { font-weight: 600; color: #0f172a; font-size: 12px; }
    #siakad-recap-print-root .rcp-summary-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; border-top: 1px solid #e2e8f0; margin-top: 10px; padding-top: 8px; }
    #siakad-recap-print-root .rcp-section-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; }
    #siakad-recap-print-root .rcp-section-title { font-family: 'Plus Jakarta Sans', system-ui, sans-serif; font-size: 13px; font-weight: 700; margin: 0; color: #0f172a; }
    #siakad-recap-print-root .rcp-bar-track { height: 7px; border-radius: 999px; background: #e2e8f0; overflow: hidden; margin-bottom: 10px; }
    #siakad-recap-print-root .rcp-bar-fill { height: 100%; border-radius: 999px; }
    #siakad-recap-print-root .rcp-att-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
    #siakad-recap-print-root .rcp-att-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    #siakad-recap-print-root .rcp-att-num { font-family: ui-monospace, monospace; font-size: 17px; font-weight: 700; margin-top: 2px; }
    #siakad-recap-print-root .st-h { color: #047857; }
    #siakad-recap-print-root .st-s { color: #0369a1; }
    #siakad-recap-print-root .st-i { color: #b45309; }
    #siakad-recap-print-root .st-a { color: #be123c; }
    #siakad-recap-print-root .rcp-mono { font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    #siakad-recap-print-root .rcp-muted { color: #64748b; }
    #siakad-recap-print-root .rcp-group-block { border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin-bottom: 8px; page-break-inside: avoid; }
    #siakad-recap-print-root .rcp-group-header { background: #f1f5f9; padding: 6px 10px; font-weight: 700; display: flex; justify-content: space-between; font-size: 11px; }
    #siakad-recap-print-root .rcp-activity-row { display: flex; justify-content: space-between; align-items: center; gap: 14px; padding: 7px 10px; border-top: 1px solid #f1f5f9; }
    #siakad-recap-print-root .rcp-activity-title { font-weight: 600; color: #0f172a; font-size: 11.5px; }
    #siakad-recap-print-root .rcp-activity-meta { color: #64748b; font-size: 10px; }
    #siakad-recap-print-root .rcp-activity-score { font-family: ui-monospace, monospace; font-weight: 700; font-size: 12.5px; white-space: nowrap; }
    #siakad-recap-print-root .rcp-activity-score.empty { font-family: inherit; font-weight: 400; font-style: italic; font-size: 10.5px; color: #94a3b8; }
    #siakad-recap-print-root .rcp-empty-row { padding: 7px 10px; color: #94a3b8; font-style: italic; font-size: 11px; }
    #siakad-recap-print-root .rcp-table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    #siakad-recap-print-root .rcp-table th, #siakad-recap-print-root .rcp-table td { padding: 5px 7px; border-bottom: 1px solid #e2e8f0; text-align: left; font-size: 10.5px; }
    #siakad-recap-print-root .rcp-table th { background: #f8fafc; color: #475569; font-weight: 600; }
    #siakad-recap-print-root .rcp-status { font-weight: 700; }
  }
`;

export function triggerDirectBrowserPrint(payload: CombinedRecapExportPayload): {
  triggered: boolean;
} {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { triggered: false };
  }

  const prevRoot = document.getElementById('siakad-recap-print-root');
  if (prevRoot) prevRoot.remove();
  const prevStyle = document.getElementById('siakad-recap-print-style');
  if (prevStyle) prevStyle.remove();

  const styleEl = document.createElement('style');
  styleEl.id = 'siakad-recap-print-style';
  styleEl.textContent = PRINT_SCOPED_CSS;

  const rootEl = document.createElement('div');
  rootEl.id = 'siakad-recap-print-root';
  rootEl.innerHTML = buildCombinedRecapPrintBodyHtml(payload);

  document.head.appendChild(styleEl);
  document.body.appendChild(rootEl);

  let beforePrintFired = false;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('beforeprint', handleBeforePrint);
    window.removeEventListener('afterprint', handleAfterPrint);
    rootEl.remove();
    styleEl.remove();
  };

  const handleBeforePrint = () => {
    beforePrintFired = true;
  };

  const handleAfterPrint = () => {
    cleanup();
  };

  window.addEventListener('beforeprint', handleBeforePrint);
  window.addEventListener('afterprint', handleAfterPrint);

  const startedAt = performance.now();
  try {
    window.print();
  } catch {
    cleanup();
    return { triggered: false };
  }
  const elapsedMs = performance.now() - startedAt;

  // Fallback cleanup if browser never fires afterprint (e.g. sandboxed iframe)
  window.setTimeout(cleanup, 1500);

  // If browser print dialog was blocked by sandboxed iframe, print() returns immediately
  // without firing beforeprint and with negligible elapsed time.
  const triggered = beforePrintFired || elapsedMs >= 120;
  return { triggered };
}
