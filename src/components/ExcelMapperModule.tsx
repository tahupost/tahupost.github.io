import React, { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  BookmarkCheck,
  Check,
  Download,
  FileSpreadsheet,
  Grid,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  deleteExcelPreset,
  listExcelPresets,
  saveExcelPreset,
} from '../services/academicService';
import {
  AttendanceSession,
  Chapter,
  CombinedWeights,
  ExcelColumnMapping,
  ExcelMappingPreset,
  LearningActivity,
  SchoolClass,
  Student,
  Subject,
  computeAttendanceSummary,
  computeAverage,
  createClientId,
  getCompletionStatus,
  getTodayIsoDate,
} from '../types/academic';

interface Props {
  schoolClass: SchoolClass;
  subject: Subject;
  students: Student[];
  chapters: Chapter[];
  activities: LearningActivity[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
}

interface DetectedCell {
  address: string;
  colLetter: string;
  rowNumber: number;
  displayValue: string;
}

interface DataOption {
  key: string;
  label: string;
  group: string;
  isMetadata?: boolean;
}

function colNumberToLetter(colNum: number): string {
  let num = colNum;
  let letter = '';
  while (num > 0) {
    const mod = (num - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    num = Math.floor((num - mod) / 26);
  }
  return letter || 'A';
}

function formatExcelCellValue(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result);
    }
    if ('formula' in val && val.formula) {
      return `=${val.formula}`;
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return '';
}

export const ExcelMapperModule: React.FC<Props> = ({
  schoolClass,
  subject,
  students,
  chapters,
  activities,
  grades,
  sessions,
  weights,
}) => {
  const [fileName, setFileName] = useState<string>('');
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [gridRows, setGridRows] = useState<DetectedCell[][]>([]);
  const [maxCols, setMaxCols] = useState<number>(12);
  const [selectedCell, setSelectedCell] = useState<DetectedCell | null>(null);

  const [mode, setMode] = useState<'table' | 'single_cells'>('table');
  const [startRow, setStartRow] = useState<number>(2);
  const [matchByColumn, setMatchByColumn] = useState<string>('');
  const [mappings, setMappings] = useState<ExcelColumnMapping[]>([]);

  const [presets, setPresets] = useState<ExcelMappingPreset[]>([]);
  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Quick builder inputs
  const [newDataKey, setNewDataKey] = useState<string>('finalScore');
  const [newExcelCol, setNewExcelCol] = useState<string>('D');
  const [newTargetCell, setNewTargetCell] = useState<string>('D2');
  const [newStudentId, setNewStudentId] = useState<string>('');

  const kkm = subject.kkm || 75;

  useEffect(() => {
    if (students.length > 0 && !newStudentId) {
      setNewStudentId(students[0].id);
    }
  }, [students, newStudentId]);

  useEffect(() => {
    const load = async () => {
      const list = await listExcelPresets(schoolClass.id, subject.id);
      setPresets(list);
    };
    void load();
  }, [schoolClass.id, subject.id]);

  // Available data fields
  const dataOptions = useMemo<DataOption[]>(() => {
    const opts: DataOption[] = [
      { key: 'meta:className', label: 'Nama Kelas', group: 'Info Kelas', isMetadata: true },
      { key: 'meta:subjectName', label: 'Nama Mata Pelajaran', group: 'Info Kelas', isMetadata: true },
      { key: 'meta:teacherName', label: 'Nama Guru Pengampu', group: 'Info Kelas', isMetadata: true },
      { key: 'meta:todayDate', label: 'Tanggal Hari Ini', group: 'Info Kelas', isMetadata: true },

      { key: 'student:nis', label: 'NIS Siswa', group: 'Identitas Siswa' },
      { key: 'student:name', label: 'Nama Lengkap Siswa', group: 'Identitas Siswa' },

      { key: 'att:hadir', label: 'Jumlah Hadir (H)', group: 'Kehadiran' },
      { key: 'att:izin', label: 'Jumlah Izin (I)', group: 'Kehadiran' },
      { key: 'att:sakit', label: 'Jumlah Sakit (S)', group: 'Kehadiran' },
      { key: 'att:alpa', label: 'Jumlah Alpa (A)', group: 'Kehadiran' },
      { key: 'att:bolos', label: 'Jumlah Bolos (B)', group: 'Kehadiran' },
      { key: 'att:total', label: 'Total Pertemuan', group: 'Kehadiran' },
      { key: 'att:score', label: 'Skor Kehadiran (%)', group: 'Kehadiran' },
      { key: 'att:label', label: 'Predikat Kehadiran', group: 'Kehadiran' },
    ];

    chapters.forEach((ch, idx) => {
      opts.push({
        key: `chAvg:${ch.id}`,
        label: `Rata-rata BAB ${idx + 1} (${ch.title})`,
        group: 'Nilai Per BAB',
      });
      opts.push({
        key: `chStatus:${ch.id}`,
        label: `Ketuntasan BAB ${idx + 1}`,
        group: 'Nilai Per BAB',
      });
    });

    activities.forEach((act) => {
      opts.push({
        key: `act:${act.id}`,
        label: `Nilai: ${act.title} (${act.activityType})`,
        group: 'Aktivitas & Ujian Spesifik',
      });
    });

    opts.push(
      { key: 'dailyAvg', label: 'Rata-rata Nilai Harian', group: 'Rekap Nilai' },
      { key: 'midAvg', label: 'Nilai Mid Semester (UTS)', group: 'Rekap Nilai' },
      { key: 'semAvg', label: 'Nilai Semester (UAS)', group: 'Rekap Nilai' },
      { key: 'finalScore', label: 'Nilai Akhir Gabungan', group: 'Rekap Nilai' },
      { key: 'completionStatus', label: 'Status Ketuntasan Akhir', group: 'Rekap Nilai' },
    );

    return opts;
  }, [chapters, activities]);

  // Compute values per student
  const studentComputedMap = useMemo(() => {
    const dailyActs = activities.filter((a) => a.category === 'chapter_activity');
    const midActs = activities.filter((a) => a.category === 'mid_semester');
    const semActs = activities.filter((a) => a.category === 'semester');

    const map: Record<string, Record<string, string | number>> = {};

    students.forEach((stu) => {
      const att = computeAttendanceSummary(stu.id, sessions);
      const stuScores = grades[stu.id] || {};
      const record: Record<string, string | number> = {
        'student:nis': stu.nis || '',
        'student:name': stu.name,
        'att:hadir': att.hadir,
        'att:izin': att.izin,
        'att:sakit': att.sakit,
        'att:alpa': att.alpa,
        'att:bolos': att.bolos,
        'att:total': att.totalMeetings,
        'att:score': att.score ?? '',
        'att:label': att.label,
      };

      chapters.forEach((ch) => {
        const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
        const avg = computeAverage(chActs.map((a) => stuScores[a.id]));
        record[`chAvg:${ch.id}`] = avg ?? '';
        record[`chStatus:${ch.id}`] = getCompletionStatus(avg, kkm);
      });

      activities.forEach((act) => {
        const val = stuScores[act.id];
        record[`act:${act.id}`] = val !== null && val !== undefined ? val : '';
      });

      const dailyAvg = computeAverage(dailyActs.map((a) => stuScores[a.id]));
      const midAvg = computeAverage(midActs.map((a) => stuScores[a.id]));
      const semAvg = computeAverage(semActs.map((a) => stuScores[a.id]));

      let weightedSum = 0;
      let activeWeight = 0;
      if (att.score !== null && weights.attendance > 0) {
        weightedSum += att.score * weights.attendance;
        activeWeight += weights.attendance;
      }
      if (dailyAvg !== null && weights.daily > 0) {
        weightedSum += dailyAvg * weights.daily;
        activeWeight += weights.daily;
      }
      if (midAvg !== null && weights.midSemester > 0) {
        weightedSum += midAvg * weights.midSemester;
        activeWeight += weights.midSemester;
      }
      if (semAvg !== null && weights.semester > 0) {
        weightedSum += semAvg * weights.semester;
        activeWeight += weights.semester;
      }

      const finalScore =
        activeWeight > 0 ? Math.round((weightedSum / activeWeight) * 10) / 10 : null;

      record.dailyAvg = dailyAvg ?? '';
      record.midAvg = midAvg ?? '';
      record.semAvg = semAvg ?? '';
      record.finalScore = finalScore ?? '';
      record.completionStatus = getCompletionStatus(finalScore, kkm);

      map[stu.id] = record;
    });

    return map;
  }, [students, sessions, grades, chapters, activities, weights, kkm]);

  const getMetadataValue = (key: string): string => {
    if (key === 'meta:className') return schoolClass.name;
    if (key === 'meta:subjectName') return subject.name;
    if (key === 'meta:teacherName') return subject.teacherName || '-';
    if (key === 'meta:todayDate') return getTodayIsoDate();
    return '';
  };

  // Parse a sheet into visual grid
  const inspectSheet = async (buffer: ArrayBuffer, targetSheetName: string) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet(targetSheetName);
    if (!ws) return;

    const detectedRowCount = Math.min(Math.max(ws.rowCount || 25, 25), 80);
    const detectedColCount = Math.min(Math.max(ws.columnCount || 12, 10), 28);
    setMaxCols(detectedColCount);

    const rows: DetectedCell[][] = [];
    for (let r = 1; r <= detectedRowCount; r++) {
      const rowCells: DetectedCell[] = [];
      const rowObj = ws.getRow(r);
      for (let c = 1; c <= detectedColCount; c++) {
        const colLetter = colNumberToLetter(c);
        const cell = rowObj.getCell(c);
        rowCells.push({
          address: `${colLetter}${r}`,
          colLetter,
          rowNumber: r,
          displayValue: formatExcelCellValue(cell.value),
        });
      }
      rows.push(rowCells);
    }
    setGridRows(rows);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMessage(null);
    const buffer = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const names = wb.worksheets.map((w) => w.name);

    setFileName(file.name);
    setRawBuffer(buffer);
    setSheetNames(names);

    const initialSheet = names[0] || '';
    setSelectedSheet(initialSheet);
    setSelectedCell(null);
    if (initialSheet) {
      await inspectSheet(buffer, initialSheet);
    }
  };

  const handleSheetChange = async (name: string) => {
    setSelectedSheet(name);
    setSelectedCell(null);
    if (rawBuffer && name) {
      await inspectSheet(rawBuffer, name);
    }
  };

  // Compute preview cell values map
  const previewInjections = useMemo(() => {
    const injections: Record<string, string | number> = {};
    if (gridRows.length === 0) return injections;

    if (mode === 'table') {
      const matchColClean = matchByColumn.trim().toUpperCase();
      // Build row index lookup by matching student name in matchByColumn
      const rowByNameLower: Record<string, number> = {};
      if (matchColClean) {
        gridRows.forEach((row) => {
          const matchedCell = row.find((c) => c.colLetter === matchColClean);
          if (matchedCell && matchedCell.displayValue.trim()) {
            rowByNameLower[matchedCell.displayValue.trim().toLowerCase()] =
              matchedCell.rowNumber;
          }
        });
      }

      students.forEach((stu, idx) => {
        let targetRowNum = startRow + idx;
        if (matchColClean) {
          const foundRow = rowByNameLower[stu.name.trim().toLowerCase()];
          if (!foundRow) return; // skip if matching column specified and student not found
          targetRowNum = foundRow;
        }

        mappings.forEach((m) => {
          const colClean = m.excelColumn.trim().toUpperCase();
          if (!/^[A-Z]{1,3}$/.test(colClean)) return;
          const addr = `${colClean}${targetRowNum}`;
          if (m.dataKey.startsWith('meta:')) {
            injections[addr] = getMetadataValue(m.dataKey);
          } else {
            const val = studentComputedMap[stu.id]?.[m.dataKey];
            if (val !== undefined && val !== '') {
              injections[addr] = val;
            }
          }
        });
      });
    } else {
      // single_cells mode
      mappings.forEach((m) => {
        const addr = m.targetCell.trim().toUpperCase();
        if (!/^[A-Z]{1,3}\d+$/.test(addr)) return;
        if (m.dataKey.startsWith('meta:')) {
          injections[addr] = getMetadataValue(m.dataKey);
        } else if (m.studentId) {
          const val = studentComputedMap[m.studentId]?.[m.dataKey];
          if (val !== undefined && val !== '') {
            injections[addr] = val;
          }
        }
      });
    }

    return injections;
  }, [gridRows, mode, startRow, matchByColumn, mappings, students, studentComputedMap]);

  const handleAddMapping = () => {
    const opt = dataOptions.find((o) => o.key === newDataKey);
    if (!opt) return;

    if (mode === 'table') {
      const colClean = newExcelCol.trim().toUpperCase();
      if (!/^[A-Z]{1,3}$/.test(colClean)) return;
      setMappings((prev) => [
        ...prev,
        {
          id: createClientId('map'),
          dataKey: opt.key,
          label: opt.label,
          excelColumn: colClean,
          targetCell: '',
        },
      ]);
    } else {
      const cellClean = newTargetCell.trim().toUpperCase();
      if (!/^[A-Z]{1,3}\d+$/.test(cellClean)) return;
      const stuName = students.find((s) => s.id === newStudentId)?.name || '';
      setMappings((prev) => [
        ...prev,
        {
          id: createClientId('map'),
          dataKey: opt.key,
          label: opt.isMetadata ? opt.label : `${stuName} · ${opt.label}`,
          excelColumn: '',
          targetCell: cellClean,
          studentId: opt.isMetadata ? undefined : newStudentId,
        },
      ]);
    }
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim() || !selectedSheet) return;
    setSavingPreset(true);
    try {
      await saveExcelPreset(schoolClass.id, subject.id, {
        name: presetName,
        sheetName: selectedSheet,
        mode,
        startRow,
        matchByColumn,
        mappings,
      });
      setPresetName('');
      const updated = await listExcelPresets(schoolClass.id, subject.id);
      setPresets(updated);
      setStatusMessage('Preset pemetaan sel tersimpan ke cloud.');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleApplyPreset = async (preset: ExcelMappingPreset) => {
    setMode(preset.mode);
    setStartRow(preset.startRow);
    setMatchByColumn(preset.matchByColumn || '');
    setMappings(preset.mappings || []);
    if (sheetNames.includes(preset.sheetName) && rawBuffer) {
      setSelectedSheet(preset.sheetName);
      await inspectSheet(rawBuffer, preset.sheetName);
    }
    setStatusMessage(`Preset "${preset.name}" diterapkan.`);
  };

  const handleDeletePreset = async (id: string) => {
    await deleteExcelPreset(schoolClass.id, subject.id, id);
    const updated = await listExcelPresets(schoolClass.id, subject.id);
    setPresets(updated);
  };

  const handleExportFilledExcel = async () => {
    if (!rawBuffer || !selectedSheet) return;
    setExporting(true);
    setStatusMessage(null);
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(rawBuffer);
      const ws = wb.getWorksheet(selectedSheet);
      if (!ws) throw new Error('Sheet tidak ditemukan di file Excel.');

      Object.entries(previewInjections).forEach(([address, val]) => {
        const cell = ws.getCell(address);
        cell.value = val;
      });

      const outBuffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([outBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const baseName = fileName.replace(/\.xlsx$/i, '') || 'rekap_nilai';
      a.download = `${baseName}_terisi.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMessage(
        `Berhasil mengisi ${Object.keys(previewInjections).length} sel pada sheet "${selectedSheet}" dan mengunduh file.`,
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Input Nilai ke File Excel Existing (.xlsx)
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Unggah template Excel Anda yang sudah ada. Sistem mendeteksi sheet dan sel secara langsung agar Anda dapat menentukan sel target tanpa merusak format asli.
          </p>
        </div>
      </div>

      {/* Step 1: Upload Existing Excel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 flex items-center justify-center text-teal-700 dark:text-teal-400 shrink-0">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {fileName ? fileName : 'Belum ada file Excel diunggah'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {sheetNames.length > 0
                ? `${sheetNames.length} Sheet terdeteksi: ${sheetNames.join(', ')}`
                : 'Pilih file .xlsx milik sekolah/madrasah Anda (format & rumus asli tetap terjaga).'}
            </p>
          </div>
        </div>

        <label className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0 whitespace-nowrap">
          <Upload className="w-4 h-4" />
          {fileName ? 'Ganti File Excel (.xlsx)' : 'Unggah File Excel (.xlsx)'}
          <input
            type="file"
            accept=".xlsx"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {statusMessage}
        </div>
      )}

      {rawBuffer && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Mapping Controls */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold font-display">Pengaturan Target Sheet & Mode</h3>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Pilih Sheet Terdeteksi
                </label>
                <select
                  value={selectedSheet}
                  onChange={(e) => void handleSheetChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-medium"
                >
                  {sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mode Switch */}
              <div>
                <label className="block text-xs font-semibold mb-1.5">Mode Penentuan Sel</label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMode('table')}
                    className={`min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      mode === 'table'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Per Kolom (Tabel Siswa)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('single_cells')}
                    className={`min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      mode === 'single_cells'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Sel Tunggal Spesifik
                  </button>
                </div>
              </div>

              {mode === 'table' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Baris Mulai Siswa
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={startRow}
                      onChange={(e) => setStartRow(Math.max(1, Number(e.target.value)))}
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Kolom Cocokkan Nama
                    </label>
                    <input
                      type="text"
                      maxLength={3}
                      value={matchByColumn}
                      onChange={(e) => setMatchByColumn(e.target.value.toUpperCase())}
                      placeholder="Opsional (mis. B)"
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                  </div>
                </div>
              )}

              {/* Add Mapping Rule */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Tambah Pemetaan Data → Excel
                </p>

                {mode === 'single_cells' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Siswa (untuk nilai siswa)
                    </label>
                    <select
                      value={newStudentId}
                      onChange={(e) => setNewStudentId(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    >
                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.nis || '-'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Sumber Data Aplikasi
                  </label>
                  <select
                    value={newDataKey}
                    onChange={(e) => setNewDataKey(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {dataOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        [{opt.group}] {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end gap-2">
                  {mode === 'table' ? (
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Kolom Excel (mis. D, E, AB)
                      </label>
                      <input
                        type="text"
                        maxLength={3}
                        value={newExcelCol}
                        onChange={(e) => setNewExcelCol(e.target.value.toUpperCase())}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                  ) : (
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Sel Target (mis. E8 atau klik grid)
                      </label>
                      <input
                        type="text"
                        maxLength={8}
                        value={newTargetCell}
                        onChange={(e) => setNewTargetCell(e.target.value.toUpperCase())}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono uppercase rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleAddMapping}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white text-xs font-semibold rounded-xl cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Petakan
                  </button>
                </div>
              </div>

              {/* Active Mappings List */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">
                    Daftar Pemetaan Aktif ({mappings.length})
                  </span>
                  {mappings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMappings([])}
                      className="text-xs text-rose-600 hover:underline cursor-pointer"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>

                {mappings.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                    Klik sel di pratinjau sebelah kanan atau tambahkan pemetaan di atas.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {mappings.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {m.label}
                          </p>
                          <p className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                            {mode === 'table'
                              ? `Kolom ${m.excelColumn} (mulai baris ${startRow})`
                              : `Sel ${m.targetCell}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setMappings((prev) => prev.filter((item) => item.id !== m.id))
                          }
                          className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Save Preset & Download CTA */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <form onSubmit={handleSavePreset} className="flex gap-2">
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Simpan nama preset..."
                    className="flex-1 min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={savingPreset || !presetName.trim() || mappings.length === 0}
                    className="min-h-[40px] px-3 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    Simpan
                  </button>
                </form>

                {presets.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Preset Tersimpan:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {presets.map((p) => (
                        <div
                          key={p.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => void handleApplyPreset(p)}
                            className="font-medium hover:text-teal-700 cursor-pointer"
                          >
                            {p.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePreset(p.id)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={exporting || Object.keys(previewInjections).length === 0}
                  onClick={() => void handleExportFilledExcel()}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {exporting
                    ? 'Memproses File Excel...'
                    : `Isi ${Object.keys(previewInjections).length} Sel & Unduh .xlsx`}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Interactive Visual Sheet Cell Detector */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Grid className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span className="text-sm font-bold font-display">
                  Deteksi Sheet "{selectedSheet}"
                </span>
              </div>
              <span className="text-xs text-slate-500">
                Klik sel mana saja untuk memilih kolom / baris / koordinat sel target
              </span>
            </div>

            {selectedCell && (
              <div className="px-4 py-2.5 bg-teal-50/70 dark:bg-teal-950/30 border-b border-teal-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono font-bold text-teal-800 dark:text-teal-300">
                    Sel {selectedCell.address}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 ml-2">
                    Isi saat ini: {selectedCell.displayValue || '(kosong)'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {mode === 'table' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setStartRow(selectedCell.rowNumber)}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-700 rounded-lg font-semibold text-teal-800 dark:text-teal-300 cursor-pointer"
                      >
                        Mulai Baris {selectedCell.rowNumber}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMatchByColumn(selectedCell.colLetter)}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold cursor-pointer"
                      >
                        Kolom Nama ({selectedCell.colLetter})
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewExcelCol(selectedCell.colLetter)}
                        className="px-2.5 py-1 bg-teal-700 text-white rounded-lg font-semibold cursor-pointer"
                      >
                        Target Kolom {selectedCell.colLetter}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNewTargetCell(selectedCell.address)}
                      className="px-2.5 py-1 bg-teal-700 text-white rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      Gunakan Sel {selectedCell.address}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="overflow-auto max-h-[540px] academic-scroll">
              <table className="border-collapse text-xs font-mono">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 sticky top-0 z-10">
                    <th className="sticky left-0 z-20 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-slate-500 w-10 text-center">
                      #
                    </th>
                    {Array.from({ length: maxCols }, (_, i) => colNumberToLetter(i + 1)).map(
                      (colLetter) => (
                        <th
                          key={colLetter}
                          className="border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-center font-semibold text-slate-700 dark:text-slate-300 min-w-[92px]"
                        >
                          {colLetter}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {gridRows.map((row, rIdx) => {
                    const rowNum = rIdx + 1;
                    return (
                      <tr key={rowNum}>
                        <td className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 text-center text-slate-500 font-semibold">
                          {rowNum}
                        </td>
                        {row.map((cell) => {
                          const injected = previewInjections[cell.address];
                          const hasInjection = injected !== undefined;
                          const isSelected = selectedCell?.address === cell.address;
                          return (
                            <td
                              key={cell.address}
                              onClick={() => {
                                setSelectedCell(cell);
                                if (mode === 'table') {
                                  setNewExcelCol(cell.colLetter);
                                } else {
                                  setNewTargetCell(cell.address);
                                }
                              }}
                              className={`border border-slate-200 dark:border-slate-800 px-2 py-1.5 max-w-[140px] truncate cursor-pointer transition-colors ${
                                isSelected
                                  ? 'ring-2 ring-inset ring-teal-600 bg-teal-50/70 dark:bg-teal-950/50'
                                  : hasInjection
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-semibold'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                              }`}
                              title={`${cell.address}: ${hasInjection ? `[AKAN DIISI] ${injected}` : cell.displayValue}`}
                            >
                              {hasInjection ? String(injected) : cell.displayValue}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
