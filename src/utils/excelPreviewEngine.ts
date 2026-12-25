import ExcelJS from 'exceljs';
import {
  AttendanceSession,
  CombinedWeights,
  ExcelColumnMapping,
  ExcelMappingKind,
  LearningActivity,
  NonTestSourceType,
  TeacherNonTestSourceType,
  computeAttendanceSummary,
  formatAcademicYearWithSemester,
  formatAssessmentCategoryLabel,
  formatBabText,
  formatShortDateId,
  getCompletionStatus,
  getTodayIsoDate,
  isChapterDailyActivity,
  isFormatifActivity,
  isMidSemesterActivity,
  isSemesterExamActivity,
  isSumatifActivity,
  isSumatifAkhirSemesterActivity,
  isSumatifLingkupMateriActivity,
  parseLearningObjectives,
  resolveActivityObjective,
  resolveSumatifScope,
  stripBabPrefix,
} from '../types/academic';
import {
  WorkbookFormulaSnapshot,
  extractWorkbookSnapshot,
} from './excelFormulaEngine';

export interface DetectedCellStyle {
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  whiteSpace?: 'normal' | 'nowrap';
  fontWeight?: 'bold' | 'normal';
  fontStyle?: 'italic' | 'normal';
  fontSize?: string;
  color?: string;
  backgroundColor?: string;
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
}

export interface DetectedCell {
  address: string;
  colLetter: string;
  colNumber: number;
  rowNumber: number;
  displayValue: string;
  rowSpan: number;
  colSpan: number;
  isCoveredByMerge: boolean;
  style: DetectedCellStyle;
}

export interface WorkbookIndexResult {
  sheetNames: string[];
  sheetRowsIndex: Record<string, Record<string, Record<string, number>>>;
  sheetMergeLookup: Record<string, Record<string, string>>;
  workbookSnapshot: WorkbookFormulaSnapshot;
}

export interface InspectedSheetGrid {
  gridRows: DetectedCell[][];
  colWidths: number[];
  rowHeights: number[];
}

export interface PreviewStudentInput {
  id: string;
  nis: string;
  name: string;
  gender?: 'L' | 'P';
  className?: string;
  majorName?: string;
}

export interface PreviewChapterInput {
  id: string;
  title: string;
  learningObjective: string;
}

export interface PreviewActivityInput {
  id: string;
  chapterId: string;
  title: string;
  date?: string;
  category: LearningActivity['category'];
  assessmentCategory?: LearningActivity['assessmentCategory'];
  sumatifScope?: LearningActivity['sumatifScope'];
  objectiveIndex?: number;
  objectiveText?: string;
  activityType: LearningActivity['activityType'];
  customTypeLabel: string;
}

export interface PreviewMetaValues {
  className: string;
  majorName?: string;
  subjectName: string;
  teacherName: string;
  kkm: number;
  academicYear: string;
  semester: string;
  homeroomTeacher?: string;
}

export interface ExcelSourceOption {
  key: string;
  label: string;
  group: string;
  numeric?: boolean;
  sublabel?: string;
}

export const EXCEL_DECIMAL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Otomatis (Default)' },
  { value: '0', label: '0 Desimal (Bulat · mis. 86)' },
  { value: '1', label: '1 Desimal (mis. 85.7)' },
  { value: '2', label: '2 Desimal (mis. 85.67)' },
  { value: '3', label: '3 Desimal (mis. 85.667)' },
];

export const EXCEL_SINGLE_SOURCE_OPTIONS: ExcelSourceOption[] = [
  { key: 'meta:subjectName', label: 'Nama Mata Pelajaran', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:className', label: 'Nama Kelas', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:majorName', label: 'Jurusan / Program Keahlian', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:teacherName', label: 'Nama Guru Pengampu', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:homeroomTeacher', label: 'Wali Kelas', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:kkm', label: 'KKM Mata Pelajaran', group: 'Identitas Mapel & Kelas', numeric: true },
  { key: 'meta:academicYear', label: 'Tahun Ajaran & Semester', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:semester', label: 'Semester (Ganjil / Genap)', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:todayDate', label: 'Tanggal Hari Ini', group: 'Identitas Mapel & Kelas', numeric: false },
  { key: 'meta:studentCount', label: 'Jumlah Siswa di Kelas', group: 'Identitas Mapel & Kelas', numeric: true },
  { key: 'meta:chapterCount', label: 'Jumlah Bab / Lingkup Materi', group: 'Identitas Mapel & Kelas', numeric: true },
  { key: 'meta:activityCount', label: 'Jumlah Aktivitas / Asesmen', group: 'Identitas Mapel & Kelas', numeric: true },

  { key: 'stat:class_avg', label: 'Rata-rata Nilai Akhir Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:class_max', label: 'Nilai Akhir Tertinggi Kelas (MAX)', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:class_min', label: 'Nilai Akhir Terendah Kelas (MIN)', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:class_sum', label: 'Total Jumlah Nilai Akhir Kelas (SUM)', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:daily_avg', label: 'Rata-rata Asesmen Harian Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:formatif_avg', label: 'Rata-rata Nilai Formatif Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:sumatif_avg', label: 'Rata-rata Nilai Sumatif Kelas (Semua)', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:sumatif_lm_avg', label: 'Rata-rata Sumatif Lingkup Materi Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:sumatif_as_avg', label: 'Rata-rata Sumatif Akhir Semester Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:mid_avg', label: 'Rata-rata STS / Mid Semester Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:sem_avg', label: 'Rata-rata SAS / Akhir Semester Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:attendance_avg', label: 'Rata-rata Skor Kehadiran Kelas', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:pass_count', label: 'Jumlah Siswa Tuntas (≥ KKM)', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:fail_count', label: 'Jumlah Siswa Belum Tuntas (< KKM)', group: 'Statistik Ringkasan Kelas', numeric: true },
  { key: 'stat:pass_rate', label: 'Persentase Ketuntasan Kelas (%)', group: 'Statistik Ringkasan Kelas', numeric: true },

  { key: 'manual:text', label: 'Teks / Angka Manual Tetap', group: 'Manual', numeric: true },
];

export const EXCEL_COL_SERIES_SOURCE_OPTIONS: ExcelSourceOption[] = [
  { key: 'student:row_number', label: 'Nomor Urut Otomatis (1, 2, 3...)', group: 'Identitas Siswa', numeric: true },
  { key: 'student:name', label: 'Nama Lengkap Siswa (otomatis ke bawah)', group: 'Identitas Siswa', numeric: false },
  { key: 'student:nis', label: 'NIS / Nomor Induk Siswa', group: 'Identitas Siswa', numeric: false },
  { key: 'student:gender', label: 'Jenis Kelamin (L/P)', group: 'Identitas Siswa', numeric: false },
  { key: 'student:class', label: 'Kelas Asal Siswa', group: 'Identitas Siswa', numeric: false },
  { key: 'student:major', label: 'Jurusan Siswa', group: 'Identitas Siswa', numeric: false },

  { key: 'att:hadir', label: 'Jumlah Hadir (H)', group: 'Kehadiran', numeric: true },
  { key: 'att:sakit', label: 'Jumlah Sakit (S)', group: 'Kehadiran', numeric: true },
  { key: 'att:izin', label: 'Jumlah Izin (I)', group: 'Kehadiran', numeric: true },
  { key: 'att:alpa', label: 'Jumlah Alpa (A)', group: 'Kehadiran', numeric: true },
  { key: 'att:bolos', label: 'Jumlah Bolos (B)', group: 'Kehadiran', numeric: true },
  { key: 'att:total', label: 'Total Pertemuan Kehadiran', group: 'Kehadiran', numeric: true },
  { key: 'att:score', label: 'Nilai Kehadiran (0–100)', group: 'Kehadiran', numeric: true },
  { key: 'att:label', label: 'Predikat Kehadiran (Sangat Rajin / Rajin / dst.)', group: 'Kehadiran', numeric: false },
  { key: 'att:summary_hsia', label: 'Ringkasan H/S/I/A (mis. 12H 1S 0I 0A)', group: 'Kehadiran', numeric: false },

  { key: 'chAvg:idx', label: 'Rata-rata Bab Tertentu (Pilih Bab ke-N)', group: 'Penilaian Database', numeric: true },
  { key: 'chFmtAvg:idx', label: 'Rata-rata Formatif Bab Tertentu (Pilih Bab ke-N)', group: 'Penilaian Database', numeric: true },
  { key: 'chSumAvg:idx', label: 'Rata-rata Sumatif Bab Tertentu (Pilih Bab ke-N)', group: 'Penilaian Database', numeric: true },
  { key: 'chSumLmAvg:idx', label: 'Rata-rata Sumatif Lingkup Materi Bab Tertentu', group: 'Penilaian Database', numeric: true },
  { key: 'dailyAvg', label: 'Rata-rata Asesmen Harian / Per Bab (tanpa UTS & UAS)', group: 'Penilaian Database', numeric: true },
  { key: 'formatifAvg', label: 'Rata-rata Nilai Formatif', group: 'Penilaian Database', numeric: true },
  { key: 'sumatifAvg', label: 'Rata-rata Nilai Sumatif (Semua)', group: 'Penilaian Database', numeric: true },
  { key: 'sumatifLmAvg', label: 'Rata-rata Sumatif Lingkup Materi (Bab + UTS)', group: 'Penilaian Database', numeric: true },
  { key: 'sumatifAsAvg', label: 'Rata-rata Sumatif Akhir Semester (Mandiri + UAS)', group: 'Penilaian Database', numeric: true },
  { key: 'sumatifAsTesAvg', label: 'Rata-rata Sumatif Akhir Semester — Tes / UAS', group: 'Penilaian Database', numeric: true },
  { key: 'sumatifAsNonTesAvg', label: 'Rata-rata Sumatif Akhir Semester — Non-Tes', group: 'Penilaian Database', numeric: true },
  { key: 'practiceAvg', label: 'Rata-rata Nilai Praktik', group: 'Penilaian Database', numeric: true },
  { key: 'otherAvg', label: 'Rata-rata Asesmen Lainnya', group: 'Penilaian Database', numeric: true },
  { key: 'series:non_test', label: 'Nilai Sumatif Akhir Semester Non-Tes (Opsi Mapel)', group: 'Penilaian Database', numeric: true },
  { key: 'midAvg', label: 'Rata-rata UTS / Mid Semester', group: 'Penilaian Database', numeric: true },
  { key: 'semAvg', label: 'Rata-rata UAS / Akhir Semester', group: 'Penilaian Database', numeric: true },
  { key: 'midSemAvg', label: 'Rata-rata Gabungan UTS & UAS', group: 'Penilaian Database', numeric: true },
  { key: 'finalScore', label: 'Nilai Gabungan / Akhir (Bobot Mapel)', group: 'Penilaian Database', numeric: true },

  { key: 'formula:custom', label: 'Rumus Ekspresi Matematika Kustom', group: 'Rumus & Kalkulasi', numeric: true },

  { key: 'predicateLetter', label: 'Predikat Otomatis (A/B/C/D berdasarkan KKM)', group: 'Status & Manual', numeric: false },
  { key: 'completionStatus', label: 'Status Ketuntasan (Tuntas / Belum Tuntas)', group: 'Status & Manual', numeric: false },
  { key: 'predicateDesc', label: 'Deskripsi Capaian Kompetensi', group: 'Status & Manual', numeric: false },
  { key: 'manual:text', label: 'Teks / Angka Manual Tetap (diisi ke semua baris siswa)', group: 'Status & Manual', numeric: true },

  { key: 'series:tp', label: 'TP (Tujuan Pembelajaran · Sheet Materi)', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:materi', label: 'Materi (Judul Bab tanpa kata "Bab" · Sheet Materi)', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:bab_titles_full', label: 'Judul Bab Lengkap (dengan kata "Bab")', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:activity_titles', label: 'Judul Semua Aktivitas / Asesmen', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:formatif_titles', label: 'Judul Aktivitas Formatif', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:sumatif_titles', label: 'Judul Aktivitas Sumatif (Semua)', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:sumatif_lm_titles', label: 'Judul Aktivitas Sumatif Lingkup Materi', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:sumatif_as_titles', label: 'Judul Aktivitas Sumatif Akhir Semester', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:activity_tp', label: 'TP Terkait Aktivitas Pembelajaran', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:activity_dates', label: 'Tanggal Aktivitas Pembelajaran', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
  { key: 'series:activity_categories', label: 'Kategori Penilaian Aktivitas (Formatif / Sumatif)', group: 'Daftar Materi & Kurikulum (Berurutan)', numeric: false },
];

export const EXCEL_ROW_SERIES_SOURCE_OPTIONS: ExcelSourceOption[] = [
  { key: 'series:bab_titles', label: 'Judul Bab (tanpa kata "Bab" · kiri → kanan)', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:bab_titles_full', label: 'Judul Bab Lengkap (dengan kata "Bab")', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:tp', label: 'TP (Tujuan Pembelajaran seluruh Bab)', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:activity_titles', label: 'Judul Semua Aktivitas / Asesmen', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:daily_titles', label: 'Judul Aktivitas Harian / SLM', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:formatif_titles', label: 'Judul Aktivitas Formatif', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:sumatif_titles', label: 'Judul Aktivitas Sumatif (Semua)', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:sumatif_lm_titles', label: 'Judul Aktivitas Sumatif Lingkup Materi', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:sumatif_as_titles', label: 'Judul Aktivitas Sumatif Akhir Semester', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:mid_titles', label: 'Judul Aktivitas STS / Mid Semester', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:sem_titles', label: 'Judul Aktivitas SAS / Akhir Semester', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:activity_tp', label: 'TP Terkait Aktivitas Pembelajaran', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:activity_categories', label: 'Kategori Penilaian Aktivitas (Formatif / Sumatif)', group: 'Header Bab, TP & Aktivitas', numeric: false },
  { key: 'series:activity_dates', label: 'Tanggal Aktivitas Pembelajaran', group: 'Header Bab, TP & Aktivitas', numeric: false },

  { key: 'student:row_number', label: 'Nomor Urut Siswa (1, 2, 3...)', group: 'Identitas Siswa (Mendatar)', numeric: true },
  { key: 'student:name', label: 'Nama Lengkap Siswa (kiri → kanan)', group: 'Identitas Siswa (Mendatar)', numeric: false },
  { key: 'student:nis', label: 'NIS / Nomor Induk Siswa', group: 'Identitas Siswa (Mendatar)', numeric: false },
  { key: 'student:gender', label: 'Jenis Kelamin Siswa (L/P)', group: 'Identitas Siswa (Mendatar)', numeric: false },
  { key: 'student:class', label: 'Kelas Asal Siswa', group: 'Identitas Siswa (Mendatar)', numeric: false },
  { key: 'student:major', label: 'Jurusan Siswa', group: 'Identitas Siswa (Mendatar)', numeric: false },

  { key: 'att:hadir', label: 'Jumlah Hadir (H) per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: true },
  { key: 'att:sakit', label: 'Jumlah Sakit (S) per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: true },
  { key: 'att:izin', label: 'Jumlah Izin (I) per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: true },
  { key: 'att:alpa', label: 'Jumlah Alpa (A) per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: true },
  { key: 'att:bolos', label: 'Jumlah Bolos (B) per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: true },
  { key: 'att:score', label: 'Nilai Kehadiran (0–100) per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: true },
  { key: 'att:label', label: 'Predikat Kehadiran per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: false },
  { key: 'att:summary_hsia', label: 'Ringkasan H/S/I/A per Siswa', group: 'Kehadiran Siswa (Mendatar)', numeric: false },

  { key: 'chAvg:idx', label: 'Rata-rata Bab Tertentu per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'chFmtAvg:idx', label: 'Rata-rata Formatif Bab Tertentu per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'chSumAvg:idx', label: 'Rata-rata Sumatif Bab Tertentu per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'chSumLmAvg:idx', label: 'Rata-rata Sumatif Lingkup Materi Bab Tertentu per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'dailyAvg', label: 'Rata-rata Asesmen Harian / Per Bab per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'formatifAvg', label: 'Rata-rata Nilai Formatif per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'sumatifAvg', label: 'Rata-rata Nilai Sumatif per Siswa (Semua)', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'sumatifLmAvg', label: 'Rata-rata Sumatif Lingkup Materi (Bab + UTS) per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'sumatifAsAvg', label: 'Rata-rata Sumatif Akhir Semester (Mandiri + UAS) per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'sumatifAsTesAvg', label: 'Rata-rata Sumatif Akhir Semester — Tes / UAS per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'sumatifAsNonTesAvg', label: 'Rata-rata Sumatif Akhir Semester — Non-Tes per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'practiceAvg', label: 'Rata-rata Nilai Praktik per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'otherAvg', label: 'Rata-rata Asesmen Lainnya per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'series:non_test', label: 'Nilai Sumatif Akhir Semester Non-Tes per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'midAvg', label: 'Rata-rata UTS / Mid Semester per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'semAvg', label: 'Rata-rata UAS / Akhir Semester per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'midSemAvg', label: 'Rata-rata Gabungan UTS & UAS per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'finalScore', label: 'Nilai Gabungan / Akhir per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'formula:custom', label: 'Rumus Ekspresi Matematika Kustom per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: true },
  { key: 'predicateLetter', label: 'Predikat Otomatis per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: false },
  { key: 'completionStatus', label: 'Status Ketuntasan per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: false },
  { key: 'predicateDesc', label: 'Deskripsi Capaian Kompetensi per Siswa', group: 'Penilaian Siswa (Mendatar)', numeric: false },

  { key: 'series:bab_class_avg', label: 'Rata-rata Kelas per Bab', group: 'Statistik Kelas per Kolom', numeric: true },
  { key: 'series:bab_class_max', label: 'Nilai Tertinggi Kelas per Bab (MAX)', group: 'Statistik Kelas per Kolom', numeric: true },
  { key: 'series:bab_class_min', label: 'Nilai Terendah Kelas per Bab (MIN)', group: 'Statistik Kelas per Kolom', numeric: true },
  { key: 'series:bab_pass_rate', label: 'Persentase Ketuntasan Kelas per Bab (%)', group: 'Statistik Kelas per Kolom', numeric: true },
  { key: 'series:activity_class_avg', label: 'Rata-rata Kelas per Aktivitas', group: 'Statistik Kelas per Kolom', numeric: true },
];

export const EXCEL_COMBINED_SOURCE_OPTIONS: ExcelSourceOption[] = [
  {
    key: 'combined:bab_with_avgs',
    label: 'Per Bab + Rata-rata Bab',
    sublabel: 'Judul Bab (tanpa kata "Bab") mendatar + rata-rata nilai tiap Bab ke bawah',
    group: 'Per Bab & TP (Tujuan Pembelajaran)',
    numeric: true,
  },
  {
    key: 'combined:bab_formatif_avgs',
    label: 'Per Bab + Rata-rata Formatif Bab',
    sublabel: 'Judul Bab mendatar + rata-rata nilai Formatif tiap Bab ke bawah',
    group: 'Per Bab & TP (Tujuan Pembelajaran)',
    numeric: true,
  },
  {
    key: 'combined:bab_sumatif_avgs',
    label: 'Per Bab + Rata-rata Sumatif Bab',
    sublabel: 'Judul Bab mendatar + rata-rata nilai Sumatif tiap Bab ke bawah',
    group: 'Per Bab & TP (Tujuan Pembelajaran)',
    numeric: true,
  },
  {
    key: 'combined:bab_sumatif_lm_avgs',
    label: 'Per Bab + UTS · Sumatif Lingkup Materi',
    sublabel: 'Judul Bab & UTS (jika termasuk Sumatif LM) mendatar + rata-rata nilainya ke bawah',
    group: 'Per Bab & TP (Tujuan Pembelajaran)',
    numeric: true,
  },
  {
    key: 'combined:tp_with_avgs',
    label: 'Per TP (Tujuan Pembelajaran) + Rata-rata TP',
    sublabel: 'Teks TP tiap Bab mendatar + rata-rata nilai aktivitas terkait tiap TP ke bawah',
    group: 'Per Bab & TP (Tujuan Pembelajaran)',
    numeric: true,
  },
  {
    key: 'combined:daily_activities',
    label: 'Semua Aktivitas Harian / Bab + Nilai Siswa',
    sublabel: 'Judul tiap asesmen harian di dalam Bab mendatar + nilai siswa masing-masing ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:formatif_activities',
    label: 'Aktivitas Formatif + Nilai Siswa',
    sublabel: 'Judul tiap aktivitas Formatif mendatar + nilai siswa ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:sumatif_activities',
    label: 'Aktivitas Sumatif (Semua) + Nilai Siswa',
    sublabel: 'Judul tiap aktivitas Sumatif mendatar + nilai siswa ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:sumatif_lm_activities',
    label: 'Aktivitas Sumatif Lingkup Materi + Nilai Siswa',
    sublabel: 'Judul tiap aktivitas Sumatif Lingkup Materi (termasuk UTS) mendatar + nilai siswa ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:sumatif_as_activities',
    label: 'Aktivitas Sumatif Akhir Semester + Nilai Siswa',
    sublabel: 'Judul tiap aktivitas Sumatif Akhir Semester (Mandiri & UAS) mendatar + nilai siswa ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:mid_activities',
    label: 'Aktivitas STS / Mid Semester + Nilai Siswa',
    sublabel: 'Judul tiap penilaian Mid Semester mendatar + nilai siswa ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:sem_activities',
    label: 'Aktivitas SAS / Akhir Semester + Nilai Siswa',
    sublabel: 'Judul tiap penilaian Akhir Semester mendatar + nilai siswa ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
  {
    key: 'combined:all_activities',
    label: 'Semua Aktivitas (Harian + STS + SAS) + Nilai Siswa',
    sublabel: 'Seluruh judul aktivitas mendatar + nilai siswa masing-masing ke bawah',
    group: 'Per Aktivitas / Asesmen',
    numeric: true,
  },
];

export function isNumericExcelDataKey(key: string, kind?: ExcelMappingKind): boolean {
  if (kind === 'combined_bab' || key.startsWith('combined:')) return true;
  const list =
    kind === 'single_subject'
      ? EXCEL_SINGLE_SOURCE_OPTIONS
      : kind === 'row_series'
        ? EXCEL_ROW_SERIES_SOURCE_OPTIONS
        : EXCEL_COL_SERIES_SOURCE_OPTIONS;
  const found = list.find((opt) => opt.key === key);
  if (found) return Boolean(found.numeric);
  return (
    key.startsWith('chAvg:') ||
    key.startsWith('chFmtAvg:') ||
    key.startsWith('chSumAvg:') ||
    key.startsWith('chSumLmAvg:') ||
    key.startsWith('chSumAsAvg:') ||
    key.startsWith('tpAvg:') ||
    key.startsWith('act:') ||
    key.startsWith('stat:') ||
    key === 'formula:custom'
  );
}

export function roundExcelNumber(value: number, decimals: number): number {
  const safeDec = Math.max(0, Math.min(4, Math.round(decimals)));
  const factor = Math.pow(10, safeDec);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function formatExcelInjectedDisplay(
  value: string | number,
  decimalPlaces?: number | null,
): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (
      decimalPlaces === 0 ||
      decimalPlaces === 1 ||
      decimalPlaces === 2 ||
      decimalPlaces === 3
    ) {
      const rounded = roundExcelNumber(value, decimalPlaces);
      return decimalPlaces === 0 ? String(Math.round(rounded)) : rounded.toFixed(decimalPlaces);
    }
    return String(value);
  }
  return String(value);
}

const OFFICE_THEME_PALETTE: Record<number, string> = {
  0: '#FFFFFF',
  1: '#000000',
  2: '#E7E6E6',
  3: '#44546A',
  4: '#4472C4',
  5: '#ED7D31',
  6: '#A5A5A5',
  7: '#FFC000',
  8: '#5B9BD5',
  9: '#70AD47',
};

const EXCEL_INDEXED_PALETTE: Record<number, string> = {
  0: '#000000', 1: '#FFFFFF', 2: '#FF0000', 3: '#00FF00', 4: '#0000FF', 5: '#FFFF00', 6: '#FF00FF', 7: '#00FFFF',
  8: '#000000', 9: '#FFFFFF', 10: '#FF0000', 11: '#00FF00', 12: '#0000FF', 13: '#FFFF00', 14: '#FF00FF', 15: '#00FFFF',
  16: '#800000', 17: '#008000', 18: '#000080', 19: '#808000', 20: '#800080', 21: '#008080', 22: '#C0C0C0', 23: '#808080',
  24: '#9999FF', 25: '#993366', 26: '#FFFFCC', 27: '#CCFFFF', 28: '#660066', 29: '#FF8080', 30: '#0066CC', 31: '#CCCCFF',
  32: '#000080', 33: '#FF00FF', 34: '#FFFF00', 35: '#00FFFF', 36: '#800080', 37: '#800000', 38: '#008080', 39: '#0000FF',
  40: '#00CCFF', 41: '#CCFFFF', 42: '#CCFFCC', 43: '#FFFF99', 44: '#99CCFF', 45: '#FF99CC', 46: '#CC99FF', 47: '#FFCC99',
  48: '#3366FF', 49: '#33CCCC', 50: '#99CC00', 51: '#FFCC00', 52: '#FF9900', 53: '#FF6600', 54: '#666699', 55: '#969696',
  56: '#003366', 57: '#339966', 58: '#003300', 59: '#333300', 60: '#993300', 61: '#993366', 62: '#333399', 63: '#333333',
};

export function colNumberToLetter(colNum: number): string {
  let num = colNum;
  let letter = '';
  while (num > 0) {
    const mod = (num - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    num = Math.floor((num - mod) / 26);
  }
  return letter || 'A';
}

export function colLetterToNumber(letters: string): number {
  let num = 0;
  const clean = letters.toUpperCase().replace(/[^A-Z]/g, '');
  for (let i = 0; i < clean.length; i++) {
    num = num * 26 + (clean.charCodeAt(i) - 64);
  }
  return num;
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  return { col: colLetterToNumber(m[1]), row: Number(m[2]) };
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function applyExcelTint(hex: string, tint?: number): string {
  if (tint === undefined || tint === 0) return hex;
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }

  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  l = Math.max(0, Math.min(1, l));

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  let rOut = l;
  let gOut = l;
  let bOut = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rOut = hue2rgb(p, q, h + 1 / 3);
    gOut = hue2rgb(p, q, h);
    bOut = hue2rgb(p, q, h - 1 / 3);
  }

  const toHex = (n: number) =>
    Math.round(Math.max(0, Math.min(255, n * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rOut)}${toHex(gOut)}${toHex(bOut)}`;
}

function argbToCssHex(argb?: string): string | undefined {
  if (!argb || typeof argb !== 'string') return undefined;
  const clean = argb.replace('#', '').trim();
  if (clean.length === 8) {
    const alpha = clean.slice(0, 2).toUpperCase();
    if (alpha === '00') return undefined;
    return `#${clean.slice(2)}`;
  }
  if (clean.length === 6) return `#${clean}`;
  return undefined;
}

function resolveExcelColor(
  colorObj?: Partial<ExcelJS.Color> & { indexed?: number; tint?: number },
  role: 'fill' | 'font' | 'border' = 'font',
): string | undefined {
  if (!colorObj) return undefined;
  if (colorObj.argb) {
    const hex = argbToCssHex(colorObj.argb);
    if (hex) return colorObj.tint ? applyExcelTint(hex, colorObj.tint) : hex;
  }
  if (typeof colorObj.theme === 'number') {
    const base = OFFICE_THEME_PALETTE[colorObj.theme];
    if (base) return applyExcelTint(base, colorObj.tint);
  }
  if (typeof colorObj.indexed === 'number') {
    if (colorObj.indexed === 64) {
      return role === 'fill' ? undefined : '#000000';
    }
    if (colorObj.indexed === 65) {
      return role === 'fill' ? '#FFFFFF' : undefined;
    }
    return EXCEL_INDEXED_PALETTE[colorObj.indexed];
  }
  return undefined;
}

function borderToCss(borderPart?: Partial<ExcelJS.Border>): string | undefined {
  if (!borderPart || !borderPart.style) return undefined;
  const color = resolveExcelColor(borderPart.color, 'border') || '#334155';
  switch (borderPart.style) {
    case 'thick':
      return `2.5px solid ${color}`;
    case 'medium':
      return `2px solid ${color}`;
    case 'double':
      return `3px double ${color}`;
    case 'dotted':
    case 'hair':
      return `1px dotted ${color}`;
    case 'dashed':
    case 'dashDot':
    case 'dashDotDot':
      return `1px dashed ${color}`;
    default:
      return `1px solid ${color}`;
  }
}

export function formatExcelCellValue(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return cell.text || String(val);
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result);
    }
    if ('formula' in val && val.formula) {
      return cell.text || `=${val.formula}`;
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return cell.text || '';
}

/**
 * Picks the default sheet for the student Nilai Rapor preview:
 * 1) Exact case-insensitive match for "Sumatif"
 * 2) Any sheet name containing "sumatif" (case-insensitive)
 * 3) Fallback sheet saved on the format
 * 4) First available sheet
 */
export function pickDefaultSumatifSheet(
  sheetNames: string[],
  fallbackSheet?: string,
): string {
  if (sheetNames.length === 0) return '';
  const exact = sheetNames.find((name) => name.trim().toLowerCase() === 'sumatif');
  if (exact) return exact;
  const partial = sheetNames.find((name) => name.toLowerCase().includes('sumatif'));
  if (partial) return partial;
  if (fallbackSheet && sheetNames.includes(fallbackSheet)) return fallbackSheet;
  return sheetNames[0];
}

export async function indexWorkbookBuffer(
  buffer: ArrayBuffer,
): Promise<WorkbookIndexResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheetNames = wb.worksheets.map((w) => w.name);
  const sheetRowsIndex: Record<string, Record<string, Record<string, number>>> = {};
  const sheetMergeLookup: Record<string, Record<string, string>> = {};

  wb.worksheets.forEach((ws) => {
    const sheetMap: Record<string, Record<string, number>> = {};
    const sheetMerges: Record<string, string> = {};

    const mergesList: string[] = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
    for (const range of mergesList) {
      const [startRef, endRef] = range.split(':');
      const start = parseCellRef(startRef);
      const end = parseCellRef(endRef || startRef);
      if (!start || !end) continue;
      const r1 = Math.min(start.row, end.row);
      const r2 = Math.max(start.row, end.row);
      const c1 = Math.min(start.col, end.col);
      const c2 = Math.max(start.col, end.col);
      const masterAddr = `${colNumberToLetter(c1)}${r1}`;
      if (r1 === r2 && c2 > c1) {
        for (let c = c1 + 1; c <= c2; c++) {
          sheetMerges[`${colNumberToLetter(c)}${r1}`] = masterAddr;
        }
      }
    }

    const maxR = Math.min(ws.actualRowCount || 20, 200);
    const maxC = Math.min(ws.actualColumnCount || 10, 40);
    for (let r = 1; r <= maxR; r++) {
      const rowObj = ws.getRow(r);
      for (let c = 1; c <= maxC; c++) {
        const text = formatExcelCellValue(rowObj.getCell(c)).trim().toLowerCase();
        if (!text) continue;
        const colL = colNumberToLetter(c);
        if (!sheetMap[colL]) sheetMap[colL] = {};
        if (sheetMap[colL][text] === undefined) {
          sheetMap[colL][text] = r;
        }
      }
    }

    sheetRowsIndex[ws.name] = sheetMap;
    sheetMergeLookup[ws.name] = sheetMerges;
  });

  const workbookSnapshot = extractWorkbookSnapshot(wb);
  return {
    sheetNames,
    sheetRowsIndex,
    sheetMergeLookup,
    workbookSnapshot,
  };
}

export async function inspectWorkbookSheet(
  buffer: ArrayBuffer,
  targetSheetName: string,
): Promise<InspectedSheetGrid | null> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet(targetSheetName);
  if (!ws) return null;

  const mergesList: string[] = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
  const mergeMasterMap = new Map<
    string,
    { rowSpan: number; colSpan: number; r2: number; c2: number }
  >();
  const coveredSet = new Set<string>();
  let maxMergeRow = 1;
  let maxMergeCol = 1;

  for (const range of mergesList) {
    const [startRef, endRef] = range.split(':');
    const start = parseCellRef(startRef);
    const end = parseCellRef(endRef || startRef);
    if (!start || !end) continue;

    const r1 = Math.min(start.row, end.row);
    const r2 = Math.max(start.row, end.row);
    const c1 = Math.min(start.col, end.col);
    const c2 = Math.max(start.col, end.col);

    maxMergeRow = Math.max(maxMergeRow, r2);
    maxMergeCol = Math.max(maxMergeCol, c2);

    mergeMasterMap.set(`${r1}:${c1}`, {
      rowSpan: r2 - r1 + 1,
      colSpan: c2 - c1 + 1,
      r2,
      c2,
    });

    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (r !== r1 || c !== c1) {
          coveredSet.add(`${r}:${c}`);
        }
      }
    }
  }

  const detectedRowCount = Math.min(
    Math.max(ws.actualRowCount || 20, maxMergeRow, 20),
    150,
  );
  const detectedColCount = Math.min(
    Math.max(ws.actualColumnCount || 10, maxMergeCol, 10),
    40,
  );

  const defaultColChars = ws.properties?.defaultColWidth || 8.43;
  const colWidths: number[] = [];
  for (let c = 1; c <= detectedColCount; c++) {
    const colObj = ws.getColumn(c);
    if (colObj.hidden || colObj.width === 0) {
      colWidths.push(0);
    } else {
      const w = colObj.width ?? defaultColChars;
      colWidths.push(Math.max(28, Math.min(420, Math.round(w * 7.5 + 8))));
    }
  }

  const defaultRowPt = ws.properties?.defaultRowHeight || 15;
  const rowHeights: number[] = [];
  const gridRows: DetectedCell[][] = [];

  for (let r = 1; r <= detectedRowCount; r++) {
    const rowObj = ws.getRow(r);
    rowHeights.push(
      rowObj.hidden
        ? 0
        : Math.max(21, Math.round((rowObj.height || defaultRowPt) * 1.3333)),
    );

    const rowCells: DetectedCell[] = [];
    for (let c = 1; c <= detectedColCount; c++) {
      const colLetter = colNumberToLetter(c);
      const key = `${r}:${c}`;
      const mergeInfo = mergeMasterMap.get(key);
      const isCoveredByMerge = coveredSet.has(key);
      const cell = rowObj.getCell(c);

      const align = cell.alignment || {};
      const font = cell.font || {};
      const fill = cell.fill;
      let bgHex: string | undefined;
      if (fill && fill.type === 'pattern' && fill.pattern && fill.pattern !== 'none') {
        bgHex =
          resolveExcelColor(fill.fgColor, 'fill') ||
          (fill.pattern !== 'solid' ? resolveExcelColor(fill.bgColor, 'fill') : undefined);
      }

      const border = cell.border || {};
      const rightEdgeBorder = mergeInfo
        ? ws.getRow(r).getCell(mergeInfo.c2).border?.right
        : border.right;
      const bottomEdgeBorder = mergeInfo
        ? ws.getRow(mergeInfo.r2).getCell(c).border?.bottom
        : border.bottom;

      const style: DetectedCellStyle = {
        textAlign:
          align.horizontal === 'center' ||
          align.horizontal === 'centerContinuous'
            ? 'center'
            : align.horizontal === 'right' || align.horizontal === 'left'
              ? align.horizontal
              : typeof cell.value === 'number'
                ? 'right'
                : 'left',
        verticalAlign:
          align.vertical === 'top' || align.vertical === 'bottom' || align.vertical === 'middle'
            ? align.vertical
            : 'middle',
        whiteSpace: align.wrapText ? 'normal' : 'nowrap',
        fontWeight: font.bold ? 'bold' : 'normal',
        fontStyle: font.italic ? 'italic' : 'normal',
        fontSize: font.size
          ? `${Math.max(10, Math.min(18, Math.round(font.size * 1.05)))}px`
          : '12px',
        color: resolveExcelColor(font.color, 'font'),
        backgroundColor: bgHex,
        borderTop: borderToCss(border.top),
        borderRight: borderToCss(rightEdgeBorder),
        borderBottom: borderToCss(bottomEdgeBorder),
        borderLeft: borderToCss(border.left),
      };

      rowCells.push({
        address: `${colLetter}${r}`,
        colLetter,
        colNumber: c,
        rowNumber: r,
        displayValue: isCoveredByMerge ? '' : formatExcelCellValue(cell),
        rowSpan: mergeInfo?.rowSpan ?? 1,
        colSpan: mergeInfo?.colSpan ?? 1,
        isCoveredByMerge,
        style,
      });
    }
    gridRows.push(rowCells);
  }

  return {
    gridRows,
    colWidths,
    rowHeights,
  };
}

export type NonTestActivityLike = Pick<
  LearningActivity,
  'id' | 'category' | 'assessmentCategory' | 'sumatifScope' | 'activityType' | 'customTypeLabel'
>;

export interface NonTestSourceOptionMeta {
  value: TeacherNonTestSourceType;
  label: string;
  sublabel: string;
  disabled: boolean;
  count: number;
}

export function isManualEligibleNonTestActivity(
  activity: Pick<LearningActivity, 'activityType'>,
): boolean {
  return activity.activityType === 'Tugas Praktik' || activity.activityType === 'Lain-lain';
}

export function getNonTestEligiblePools<T extends NonTestActivityLike>(activities: T[]): {
  sumatifLmPracticeActs: T[];
  formatifPracticeActs: T[];
  manualEligibleActs: T[];
} {
  const sumatifLmPracticeActs = activities.filter(
    (a) => isSumatifLingkupMateriActivity(a) && a.activityType === 'Tugas Praktik',
  );
  const formatifPracticeActs = activities.filter(
    (a) => isFormatifActivity(a) && a.activityType === 'Tugas Praktik',
  );
  const manualEligibleActs = activities.filter((a) => isManualEligibleNonTestActivity(a));
  return {
    sumatifLmPracticeActs,
    formatifPracticeActs,
    manualEligibleActs,
  };
}

export function resolveDefaultNonTestSource(
  activities: NonTestActivityLike[],
  preferred?: NonTestSourceType,
): TeacherNonTestSourceType {
  const { sumatifLmPracticeActs, formatifPracticeActs, manualEligibleActs } =
    getNonTestEligiblePools(activities);
  const hasSumatifLmPractice = sumatifLmPracticeActs.length > 0;
  const hasFormatifPractice = formatifPracticeActs.length > 0;
  const hasManualEligible = manualEligibleActs.length > 0;

  if (preferred === 'empty') {
    return 'empty';
  }
  if (preferred === 'sumatif_lm_practice_avg' && hasSumatifLmPractice) {
    return 'sumatif_lm_practice_avg';
  }
  if (preferred === 'formatif_practice_avg' && hasFormatifPractice) {
    return 'formatif_practice_avg';
  }
  if (preferred === 'manual_activities' && hasManualEligible) {
    return 'manual_activities';
  }

  // Default priority:
  // 1. Rata-Rata Nilai Sumatif Praktik Lingkup Materi
  // 2. Rata-Rata Nilai Formatif Praktik
  // 3. Pilih Asesmen Secara Manual
  // 4. Kosongkan Nilai
  if (hasSumatifLmPractice) return 'sumatif_lm_practice_avg';
  if (hasFormatifPractice) return 'formatif_practice_avg';
  if (hasManualEligible) return 'manual_activities';
  return 'empty';
}

export function resolveEffectiveNonTestActivityIds(
  activities: NonTestActivityLike[],
  savedIds?: string[],
): string[] {
  const { manualEligibleActs } = getNonTestEligiblePools(activities);
  if (manualEligibleActs.length === 0) return [];
  if (savedIds === undefined) {
    return manualEligibleActs.map((a) => a.id);
  }
  const validIds = new Set(manualEligibleActs.map((a) => a.id));
  return Array.from(new Set(savedIds.filter((id) => validIds.has(id))));
}

export function buildNonTestSourceOptions(
  activities: NonTestActivityLike[],
): NonTestSourceOptionMeta[] {
  const { sumatifLmPracticeActs, formatifPracticeActs, manualEligibleActs } =
    getNonTestEligiblePools(activities);
  const sumatifLmCount = sumatifLmPracticeActs.length;
  const formatifCount = formatifPracticeActs.length;
  const manualCount = manualEligibleActs.length;

  return [
    {
      value: 'sumatif_lm_practice_avg',
      label: 'Rata-Rata Nilai Sumatif Praktik Lingkup Materi',
      sublabel:
        sumatifLmCount > 0
          ? `Rata-rata dari ${sumatifLmCount} asesmen Sumatif Lingkup Materi berlabel Tugas Praktik`
          : 'Tidak dapat dipilih — belum ada asesmen Sumatif Lingkup Materi berlabel Tugas Praktik di database',
      disabled: sumatifLmCount === 0,
      count: sumatifLmCount,
    },
    {
      value: 'formatif_practice_avg',
      label: 'Rata-Rata Nilai Formatif Praktik',
      sublabel:
        formatifCount > 0
          ? `Rata-rata dari ${formatifCount} asesmen Formatif berlabel Tugas Praktik`
          : 'Tidak dapat dipilih — belum ada asesmen Formatif berlabel Tugas Praktik di database',
      disabled: formatifCount === 0,
      count: formatifCount,
    },
    {
      value: 'manual_activities',
      label: 'Pilih Asesmen Secara Manual',
      sublabel:
        manualCount > 0
          ? `Pilih satu atau lebih asesmen (khusus jenis Tugas Praktik & Lain-lain · ${manualCount} tersedia)`
          : 'Tidak dapat dipilih — belum ada asesmen berlabel Tugas Praktik atau Lain-lain di database',
      disabled: manualCount === 0,
      count: manualCount,
    },
    {
      value: 'empty',
      label: 'Kosongkan Nilai',
      sublabel: 'Biarkan kolom nilai Sumatif Akhir Semester Non Tes kosong',
      disabled: false,
      count: 0,
    },
  ];
}

export function formatNonTestSourceLabel(
  source: TeacherNonTestSourceType,
  selectedManualCount?: number,
): string {
  switch (source) {
    case 'sumatif_lm_practice_avg':
      return 'Rata-Rata Nilai Sumatif Praktik Lingkup Materi';
    case 'formatif_practice_avg':
      return 'Rata-Rata Nilai Formatif Praktik';
    case 'manual_activities':
      return typeof selectedManualCount === 'number' && selectedManualCount > 0
        ? `Pilih Asesmen Secara Manual (${selectedManualCount} asesmen)`
        : 'Pilih Asesmen Secara Manual';
    case 'empty':
      return 'Kosongkan Nilai';
  }
}

export function computeStudentNonTestScore(
  studentScores: Record<string, number | null | undefined>,
  activities: NonTestActivityLike[],
  preferredSource?: NonTestSourceType,
  manualActivityIds?: string[],
): number | null {
  const resolved = resolveDefaultNonTestSource(activities, preferredSource);
  if (resolved === 'empty') return null;
  const { sumatifLmPracticeActs, formatifPracticeActs } = getNonTestEligiblePools(activities);
  if (resolved === 'sumatif_lm_practice_avg') {
    return computeRawAverage(sumatifLmPracticeActs.map((a) => studentScores[a.id]));
  }
  if (resolved === 'formatif_practice_avg') {
    return computeRawAverage(formatifPracticeActs.map((a) => studentScores[a.id]));
  }
  const targetIds = resolveEffectiveNonTestActivityIds(activities, manualActivityIds);
  if (targetIds.length === 0) return null;
  return computeRawAverage(targetIds.map((id) => studentScores[id]));
}

function computeRawAverage(values: Array<number | null | undefined>): number | null {
  const valid = values.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v),
  );
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, n) => acc + n, 0);
  return sum / valid.length;
}

function computeRawAttendanceScore(
  studentId: string,
  sessions: AttendanceSession[],
): number | null {
  let hadir = 0;
  let izin = 0;
  let sakit = 0;
  let totalMeetings = 0;
  for (const s of sessions) {
    const status = s.records?.[studentId];
    if (!status) continue;
    totalMeetings += 1;
    if (status === 'H') hadir += 1;
    else if (status === 'I') izin += 1;
    else if (status === 'S') sakit += 1;
  }
  if (totalMeetings === 0) return null;
  const weighted = hadir + izin * 0.75 + sakit * 0.75;
  return (weighted / totalMeetings) * 100;
}

function computePredicateLetterFromKkm(score: number | null, kkm: number): 'A' | 'B' | 'C' | 'D' | '' {
  if (score === null || !Number.isFinite(score)) return '';
  const safeKkm = Math.max(1, Math.min(99, kkm || 75));
  const interval = (100 - safeKkm) / 3;
  if (score >= 100 - interval) return 'A';
  if (score >= safeKkm + interval) return 'B';
  if (score >= safeKkm) return 'C';
  return 'D';
}

function buildExcelPredicateDescription(
  predicate: 'A' | 'B' | 'C' | 'D' | '',
  subjectName?: string,
): string {
  if (!predicate) return '';
  const mapel = (subjectName || '').trim() || 'mata pelajaran ini';
  switch (predicate) {
    case 'A':
      return `Sangat baik dalam memahami dan menerapkan seluruh capaian pembelajaran ${mapel}.`;
    case 'B':
      return `Baik dalam menguasai kompetensi inti dan penerapan materi ${mapel}.`;
    case 'C':
      return `Cukup menguasai capaian pembelajaran ${mapel} dan perlu penguatan latihan berkala.`;
    case 'D':
      return `Perlu bimbingan dan pendampingan khusus untuk mencapai ketuntasan pada ${mapel}.`;
  }
}

type ExprToken =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

function tokenizeExcelExpr(expr: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(expr[i + 1] || ''))) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const parsed = Number(numStr);
      if (Number.isFinite(parsed)) {
        tokens.push({ type: 'num', value: parsed });
      }
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[A-Za-z0-9_:]/.test(expr[i])) {
        ident += expr[i++];
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i += 1;
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '>' || ch === '<') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    i += 1;
  }
  return tokens;
}

function evaluateExcelCustomFormula(
  expression: string,
  lookupSeries: (identifier: string) => number[],
): number | null {
  const trimmed = (expression || '').trim();
  if (!trimmed) return null;
  const tokens = tokenizeExcelExpr(trimmed);
  if (tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseComparison = (): number | null => {
    let left = parseAddSub();
    while (
      peek()?.type === 'op' &&
      ['>', '<', '>=', '<=', '==', '!='].includes((peek() as { value: string }).value)
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseAddSub();
      if (left === null || right === null) return null;
      if (op === '>') left = left > right ? 1 : 0;
      else if (op === '<') left = left < right ? 1 : 0;
      else if (op === '>=') left = left >= right ? 1 : 0;
      else if (op === '<=') left = left <= right ? 1 : 0;
      else if (op === '==') left = Math.abs(left - right) < 1e-9 ? 1 : 0;
      else if (op === '!=') left = Math.abs(left - right) >= 1e-9 ? 1 : 0;
    }
    return left;
  };

  const parseAddSub = (): number | null => {
    let left = parseMulDiv();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '+' || (peek() as { value: string }).value === '-')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseMulDiv();
      if (left === null && right === null) return null;
      const l = left ?? 0;
      const r = right ?? 0;
      left = op === '+' ? l + r : l - r;
    }
    return left;
  };

  const parseMulDiv = (): number | null => {
    let left = parseUnary();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '*' || (peek() as { value: string }).value === '/')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseUnary();
      if (left === null || right === null) return null;
      if (op === '*') {
        left = left * right;
      } else {
        if (Math.abs(right) < 1e-12) return null;
        left = left / right;
      }
    }
    return left;
  };

  const parseUnary = (): number | null => {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      consume();
      const val = parseUnary();
      return val === null ? null : -val;
    }
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parseFunctionCall = (fnName: string): number | null => {
    consume(); // '('
    const upper = fnName.toUpperCase();
    const collectedSeries: number[] = [];
    const argScalars: Array<number | null> = [];

    if (!(peek()?.type === 'paren' && (peek() as { value: string }).value === ')')) {
      while (pos < tokens.length) {
        const curr = peek();
        const next = tokens[pos + 1];
        if (
          curr?.type === 'ident' &&
          (!next || next.type === 'comma' || (next.type === 'paren' && next.value === ')')) &&
          ['AVG', 'MEAN', 'AVERAGE', 'SUM', 'MIN', 'MAX', 'COUNT'].includes(upper)
        ) {
          consume();
          const vals = lookupSeries(curr.value);
          vals.forEach((v) => collectedSeries.push(v));
          argScalars.push(
            vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
          );
        } else {
          const val = parseComparison();
          argScalars.push(val);
          if (val !== null && Number.isFinite(val)) {
            collectedSeries.push(val);
          }
        }
        if (peek()?.type === 'comma') {
          consume();
        } else {
          break;
        }
      }
    }
    if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
      consume();
    }

    if (upper === 'AVG' || upper === 'MEAN' || upper === 'AVERAGE') {
      if (collectedSeries.length === 0) return null;
      return collectedSeries.reduce((a, b) => a + b, 0) / collectedSeries.length;
    }
    if (upper === 'SUM') {
      if (collectedSeries.length === 0) return null;
      return collectedSeries.reduce((a, b) => a + b, 0);
    }
    if (upper === 'MIN') {
      if (collectedSeries.length === 0) return null;
      return Math.min(...collectedSeries);
    }
    if (upper === 'MAX') {
      if (collectedSeries.length === 0) return null;
      return Math.max(...collectedSeries);
    }
    if (upper === 'COUNT') {
      return collectedSeries.length;
    }
    if (upper === 'ROUND') {
      const target = argScalars[0];
      if (target === null || target === undefined) return null;
      const dec = Math.max(0, Math.min(4, Math.round(argScalars[1] ?? 0)));
      return roundExcelNumber(target, dec);
    }
    if (upper === 'IF') {
      const cond = argScalars[0];
      if (cond === null || cond === undefined) return argScalars[2] ?? null;
      return cond !== 0 ? (argScalars[1] ?? null) : (argScalars[2] ?? null);
    }
    return null;
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === '(') {
        return parseFunctionCall(tok.value);
      }
      const vals = lookupSeries(tok.value);
      if (vals.length === 0) return null;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const val = parseComparison();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
        consume();
      }
      return val;
    }
    return null;
  };

  try {
    const res = parseComparison();
    if (res === null || !Number.isFinite(res)) return null;
    return res;
  } catch {
    return null;
  }
}

export function computeStudentExcelMetrics(params: {
  students: PreviewStudentInput[];
  chapters: PreviewChapterInput[];
  activities: PreviewActivityInput[];
  grades: Record<string, Record<string, number | null>>;
  sessions: AttendanceSession[];
  weights: CombinedWeights;
  kkm: number;
  subjectName?: string;
  defaultClassName?: string;
  defaultMajorName?: string;
}): Record<string, Record<string, string | number>> {
  const {
    students,
    chapters,
    activities,
    grades,
    sessions,
    weights,
    kkm,
    subjectName,
    defaultClassName,
    defaultMajorName,
  } = params;

  const dailyActs = activities.filter((a) => isChapterDailyActivity(a));
  const formatifActs = activities.filter((a) => isFormatifActivity(a));
  const sumatifActs = activities.filter((a) => isSumatifActivity(a));
  const sumatifLmActs = activities.filter((a) => isSumatifLingkupMateriActivity(a));
  const sumatifAsActs = activities.filter((a) => isSumatifAkhirSemesterActivity(a));
  const sumatifAsTesActs = sumatifAsActs.filter(
    (a) =>
      isMidSemesterActivity(a) ||
      isSemesterExamActivity(a) ||
      a.activityType === 'Ulangan Harian',
  );
  const sumatifAsNonTesActs = sumatifAsActs.filter(
    (a) =>
      !isMidSemesterActivity(a) &&
      !isSemesterExamActivity(a) &&
      a.activityType !== 'Ulangan Harian',
  );
  const { sumatifLmPracticeActs, formatifPracticeActs } = getNonTestEligiblePools(activities);
  const practiceActs = activities.filter(
    (a) =>
      a.activityType === 'Tugas Praktik' ||
      /praktik/i.test(a.customTypeLabel || ''),
  );
  const otherActs = activities.filter((a) => a.activityType === 'Lain-lain');
  const midActs = activities.filter((a) => isMidSemesterActivity(a));
  const semActs = activities.filter((a) => isSemesterExamActivity(a));

  const map: Record<string, Record<string, string | number>> = {};

  students.forEach((stu, stuIdx) => {
    const att = computeAttendanceSummary(stu.id, sessions);
    const rawAttScore = computeRawAttendanceScore(stu.id, sessions);
    const stuScores = grades[stu.id] || {};
    const sumatifLmPracticeAvg = computeRawAverage(sumatifLmPracticeActs.map((a) => stuScores[a.id]));
    const formatifPracticeAvg = computeRawAverage(formatifPracticeActs.map((a) => stuScores[a.id]));
    const practiceAvg = computeRawAverage(practiceActs.map((a) => stuScores[a.id]));
    const otherAvg = computeRawAverage(otherActs.map((a) => stuScores[a.id]));
    const nonTestBothAvg = computeRawAverage([practiceAvg, rawAttScore]);

    const record: Record<string, string | number> = {
      'student:row_number': stuIdx + 1,
      'student:nis': stu.nis || '',
      'student:name': stu.name,
      'student:gender': stu.gender || '',
      'student:class': stu.className || defaultClassName || '',
      'student:major': stu.majorName || defaultMajorName || '',
      'att:hadir': att.hadir,
      'att:izin': att.izin,
      'att:sakit': att.sakit,
      'att:alpa': att.alpa,
      'att:bolos': att.bolos,
      'att:total': att.totalMeetings,
      'att:score': rawAttScore ?? '',
      'att:label': att.label,
      'att:summary_hsia':
        att.totalMeetings > 0
          ? `${att.hadir}H ${att.sakit}S ${att.izin}I ${att.alpa}A`
          : '',
      sumatifLmPracticeAvg: sumatifLmPracticeAvg ?? '',
      formatifPracticeAvg: formatifPracticeAvg ?? '',
      practiceAvg: practiceAvg ?? '',
      otherAvg: otherAvg ?? '',
      nonTestBothAvg: nonTestBothAvg ?? '',
    };

    chapters.forEach((ch, chIdx) => {
      const chActs = dailyActs.filter((a) => a.chapterId === ch.id);
      const chFmtActs = chActs.filter((a) => isFormatifActivity(a));
      const chSumActs = chActs.filter((a) => isSumatifActivity(a));
      const chSumLmActs = chActs.filter((a) => isSumatifLingkupMateriActivity(a));
      const chSumAsActs = chActs.filter((a) => isSumatifAkhirSemesterActivity(a));
      const avg = computeRawAverage(chActs.map((a) => stuScores[a.id]));
      const fmtAvg = computeRawAverage(chFmtActs.map((a) => stuScores[a.id]));
      const sumAvg = computeRawAverage(chSumActs.map((a) => stuScores[a.id]));
      const sumLmAvg = computeRawAverage(chSumLmActs.map((a) => stuScores[a.id]));
      const sumAsAvg = computeRawAverage(chSumAsActs.map((a) => stuScores[a.id]));
      record[`chAvg:${ch.id}`] = avg ?? '';
      record[`chFmtAvg:${ch.id}`] = fmtAvg ?? '';
      record[`chSumAvg:${ch.id}`] = sumAvg ?? '';
      record[`chSumLmAvg:${ch.id}`] = sumLmAvg ?? '';
      record[`chSumAsAvg:${ch.id}`] = sumAsAvg ?? '';
      record[`chAvgIdx:${chIdx}`] = avg ?? '';
      record[`chFmtAvgIdx:${chIdx}`] = fmtAvg ?? '';
      record[`chSumAvgIdx:${chIdx}`] = sumAvg ?? '';
      record[`chSumLmAvgIdx:${chIdx}`] = sumLmAvg ?? '';
      record[`chSumAsAvgIdx:${chIdx}`] = sumAsAvg ?? '';
      record[`chStatus:${ch.id}`] = getCompletionStatus(
        avg !== null ? roundExcelNumber(avg, 1) : null,
        kkm,
      );

      // Per-TP averages within this chapter (matches reportCardEngine chapter_objectives)
      const tpList = parseLearningObjectives(ch.learningObjective);
      tpList.forEach((_, tpIdx) => {
        const tpActs = chActs.filter((act) => {
          const resolved = resolveActivityObjective(act, ch);
          if (resolved) return resolved.index === tpIdx;
          return tpList.length === 1;
        });
        const tpAvg = computeRawAverage(tpActs.map((a) => stuScores[a.id]));
        record[`tpAvg:${ch.id}:${tpIdx}`] = tpAvg ?? '';
      });
    });

    activities.forEach((act) => {
      const val = stuScores[act.id];
      record[`act:${act.id}`] = val !== null && val !== undefined ? val : '';
    });

    const dailyAvg = computeRawAverage(dailyActs.map((a) => stuScores[a.id]));
    const formatifAvg = computeRawAverage(formatifActs.map((a) => stuScores[a.id]));
    const sumatifAvg = computeRawAverage(sumatifActs.map((a) => stuScores[a.id]));
    const sumatifLmAvg = computeRawAverage(sumatifLmActs.map((a) => stuScores[a.id]));
    const sumatifAsAvg = computeRawAverage(sumatifAsActs.map((a) => stuScores[a.id]));
    const sumatifAsTesAvg = computeRawAverage(sumatifAsTesActs.map((a) => stuScores[a.id]));
    const sumatifAsNonTesAvg = computeRawAverage(sumatifAsNonTesActs.map((a) => stuScores[a.id]));
    const midAvg = computeRawAverage(midActs.map((a) => stuScores[a.id]));
    const semAvg = computeRawAverage(semActs.map((a) => stuScores[a.id]));
    const midSemAvg = computeRawAverage([midAvg, semAvg]);

    let weightedSum = 0;
    let activeWeight = 0;
    if (rawAttScore !== null && weights.attendance > 0) {
      weightedSum += rawAttScore * weights.attendance;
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

    const finalScore = activeWeight > 0 ? weightedSum / activeWeight : null;
    const roundedFinalForStatus =
      finalScore !== null ? roundExcelNumber(finalScore, 1) : null;
    const predLetter = computePredicateLetterFromKkm(roundedFinalForStatus, kkm);

    record.dailyAvg = dailyAvg ?? '';
    record.formatifAvg = formatifAvg ?? '';
    record.sumatifAvg = sumatifAvg ?? '';
    record.sumatifLmAvg = sumatifLmAvg ?? '';
    record.sumatifAsAvg = sumatifAsAvg ?? '';
    record.sumatifAsTesAvg = sumatifAsTesAvg ?? '';
    record.sumatifAsNonTesAvg = sumatifAsNonTesAvg ?? '';
    record.midAvg = midAvg ?? '';
    record.semAvg = semAvg ?? '';
    record.midSemAvg = midSemAvg ?? '';
    record.finalScore = finalScore ?? '';
    record.completionStatus = getCompletionStatus(roundedFinalForStatus, kkm);
    record.predicateLetter = predLetter;
    record.predicateDesc = buildExcelPredicateDescription(predLetter, subjectName);

    map[stu.id] = record;
  });

  return map;
}

const DEFAULT_INTEGER_DATA_KEYS = new Set<string>([
  'student:row_number',
  'att:hadir',
  'att:izin',
  'att:sakit',
  'att:alpa',
  'att:bolos',
  'att:total',
  'meta:kkm',
  'meta:studentCount',
  'meta:chapterCount',
  'meta:activityCount',
  'stat:pass_count',
  'stat:fail_count',
]);

export interface ComputeWorkbookInjectionsParams {
  mappings: ExcelColumnMapping[];
  sheetNames: string[];
  defaultSheet: string;
  selectedSheet: string;
  sheetRowsIndex: Record<string, Record<string, Record<string, number>>>;
  sheetMergeLookup: Record<string, Record<string, string>>;
  startRow: number;
  matchByColumn: string;
  chapters: PreviewChapterInput[];
  activities: PreviewActivityInput[];
  students: PreviewStudentInput[];
  studentComputedMap: Record<string, Record<string, string | number>>;
  metaValues: PreviewMetaValues;
  nonTestSourceOverride?: NonTestSourceType;
  nonTestActivityIdsOverride?: string[];
  singleSheetOverrideForTeacher?: boolean;
  cellDecimalsOut?: Record<string, Record<string, number>>;
}

export function computeAllWorkbookInjections(
  params: ComputeWorkbookInjectionsParams,
): Record<string, Record<string, string | number>> {
  const {
    mappings,
    sheetNames,
    defaultSheet,
    selectedSheet,
    sheetRowsIndex,
    sheetMergeLookup,
    startRow,
    matchByColumn,
    chapters,
    activities,
    students,
    studentComputedMap,
    metaValues,
    nonTestSourceOverride,
    nonTestActivityIdsOverride,
    singleSheetOverrideForTeacher = false,
    cellDecimalsOut,
  } = params;

  const bySheet: Record<string, Record<string, string | number>> = {};
  if (sheetNames.length === 0 && !selectedSheet) return bySheet;

  const dailyActs = activities.filter((a) => isChapterDailyActivity(a));
  const formatifActs = activities.filter((a) => isFormatifActivity(a));
  const sumatifActs = activities.filter((a) => isSumatifActivity(a));
  const sumatifLmActs = activities.filter((a) => isSumatifLingkupMateriActivity(a));
  const sumatifAsActs = activities.filter((a) => isSumatifAkhirSemesterActivity(a));
  const midActs = activities.filter((a) => isMidSemesterActivity(a));
  const semActs = activities.filter((a) => isSemesterExamActivity(a));
  const chapterMap = new Map(chapters.map((ch) => [ch.id, ch]));

  const formatNumericForMapping = (
    val: string | number | undefined,
    m: ExcelColumnMapping,
    keyHint?: string,
  ): { value: string | number | undefined; explicitDecimals?: number } => {
    if (val === undefined || val === '') return { value: undefined };
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return { value: val };
    }
    const explicit =
      m.decimalPlaces === 0 ||
      m.decimalPlaces === 1 ||
      m.decimalPlaces === 2 ||
      m.decimalPlaces === 3
        ? m.decimalPlaces
        : null;
    if (explicit !== null) {
      return {
        value: roundExcelNumber(val, explicit),
        explicitDecimals: explicit,
      };
    }
    const effectiveKey = keyHint || m.dataKey;
    if (DEFAULT_INTEGER_DATA_KEYS.has(effectiveKey) || effectiveKey.startsWith('act:')) {
      return { value: val };
    }
    // Backward-compatible default: 1 decimal place for computed averages/scores
    return { value: roundExcelNumber(val, 1) };
  };

  const put = (
    sheet: string,
    addr: string,
    val: string | number | undefined,
    m?: ExcelColumnMapping,
    keyHint?: string,
  ) => {
    if (val === undefined || val === '') return;
    const formatted = m ? formatNumericForMapping(val, m, keyHint) : { value: val };
    if (formatted.value === undefined || formatted.value === '') return;
    const resolvedAddr = sheetMergeLookup[sheet]?.[addr] || addr;
    if (!bySheet[sheet]) bySheet[sheet] = {};
    bySheet[sheet][resolvedAddr] = formatted.value;
    if (cellDecimalsOut) {
      if (!cellDecimalsOut[sheet]) cellDecimalsOut[sheet] = {};
      if (formatted.explicitDecimals !== undefined) {
        cellDecimalsOut[sheet][resolvedAddr] = formatted.explicitDecimals;
      } else {
        delete cellDecimalsOut[sheet][resolvedAddr];
      }
    }
  };

  const collectNumericMetric = (metricKey: string): number[] => {
    const out: number[] = [];
    students.forEach((stu) => {
      const raw = studentComputedMap[stu.id]?.[metricKey];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        out.push(raw);
      }
    });
    return out;
  };

  const getMetadataOrStatValue = (key: string, m: ExcelColumnMapping): string | number => {
    if (key === 'meta:className') return metaValues.className;
    if (key === 'meta:majorName') return metaValues.majorName || '-';
    if (key === 'meta:subjectName') return metaValues.subjectName;
    if (key === 'meta:teacherName') return metaValues.teacherName || '-';
    if (key === 'meta:kkm') return metaValues.kkm;
    if (key === 'meta:academicYear') {
      return formatAcademicYearWithSemester(
        metaValues.academicYear,
        metaValues.semester as 'Ganjil' | 'Genap',
      );
    }
    if (key === 'meta:semester') return metaValues.semester || '-';
    if (key === 'meta:homeroomTeacher') return metaValues.homeroomTeacher || '-';
    if (key === 'meta:todayDate') return getTodayIsoDate();
    if (key === 'meta:studentCount') return students.length;
    if (key === 'meta:chapterCount') return chapters.length;
    if (key === 'meta:activityCount') return activities.length;

    if (key === 'manual:text') {
      const raw = (m.manualValue || '').trim();
      if (!raw) return '';
      if (/^-?\d+(?:[.,]\d+)?$/.test(raw)) {
        const parsed = Number(raw.replace(',', '.'));
        if (Number.isFinite(parsed)) return parsed;
      }
      return raw;
    }

    if (key.startsWith('stat:')) {
      const finalVals = collectNumericMetric('finalScore');
      if (key === 'stat:class_avg') {
        const avg = computeRawAverage(finalVals);
        return avg ?? '';
      }
      if (key === 'stat:class_max') {
        return finalVals.length > 0 ? Math.max(...finalVals) : '';
      }
      if (key === 'stat:class_min') {
        return finalVals.length > 0 ? Math.min(...finalVals) : '';
      }
      if (key === 'stat:class_sum') {
        return finalVals.length > 0 ? finalVals.reduce((a, b) => a + b, 0) : '';
      }
      if (key === 'stat:daily_avg') return computeRawAverage(collectNumericMetric('dailyAvg')) ?? '';
      if (key === 'stat:formatif_avg') return computeRawAverage(collectNumericMetric('formatifAvg')) ?? '';
      if (key === 'stat:sumatif_avg') return computeRawAverage(collectNumericMetric('sumatifAvg')) ?? '';
      if (key === 'stat:sumatif_lm_avg') return computeRawAverage(collectNumericMetric('sumatifLmAvg')) ?? '';
      if (key === 'stat:sumatif_as_avg') return computeRawAverage(collectNumericMetric('sumatifAsAvg')) ?? '';
      if (key === 'stat:mid_avg') return computeRawAverage(collectNumericMetric('midAvg')) ?? '';
      if (key === 'stat:sem_avg') return computeRawAverage(collectNumericMetric('semAvg')) ?? '';
      if (key === 'stat:attendance_avg') return computeRawAverage(collectNumericMetric('att:score')) ?? '';
      if (key === 'stat:pass_count') {
        return finalVals.filter((v) => roundExcelNumber(v, 1) >= metaValues.kkm).length;
      }
      if (key === 'stat:fail_count') {
        return finalVals.filter((v) => roundExcelNumber(v, 1) < metaValues.kkm).length;
      }
      if (key === 'stat:pass_rate') {
        if (finalVals.length === 0) return '';
        const passed = finalVals.filter((v) => roundExcelNumber(v, 1) >= metaValues.kkm).length;
        return (passed / finalVals.length) * 100;
      }
    }

    return '';
  };

  const effectiveManualNonTestIds = resolveEffectiveNonTestActivityIds(
    activities,
    nonTestActivityIdsOverride,
  );

  const resolveStudentNonTestMetric = (
    rec: Record<string, string | number>,
    resolvedNonTestSource: TeacherNonTestSourceType,
  ): string | number | undefined => {
    if (resolvedNonTestSource === 'empty') {
      return undefined;
    }
    if (resolvedNonTestSource === 'sumatif_lm_practice_avg') {
      return rec.sumatifLmPracticeAvg;
    }
    if (resolvedNonTestSource === 'formatif_practice_avg') {
      return rec.formatifPracticeAvg;
    }
    if (effectiveManualNonTestIds.length === 0) {
      return undefined;
    }
    const manualAvg = computeRawAverage(
      effectiveManualNonTestIds.map((actId) => {
        const raw = rec[`act:${actId}`];
        return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
      }),
    );
    return manualAvg ?? '';
  };

  const resolveStudentMetricForMapping = (
    stu: PreviewStudentInput,
    m: ExcelColumnMapping,
    resolvedNonTestSource: TeacherNonTestSourceType,
  ): string | number | undefined => {
    const rec = studentComputedMap[stu.id];
    if (!rec) return undefined;

    if (m.dataKey === 'series:non_test') {
      return resolveStudentNonTestMetric(rec, resolvedNonTestSource);
    }

    if (m.dataKey === 'chAvg:idx') {
      const idx = Math.max(0, m.chapterIndex ?? 0);
      return rec[`chAvgIdx:${idx}`];
    }
    if (m.dataKey === 'chFmtAvg:idx') {
      const idx = Math.max(0, m.chapterIndex ?? 0);
      return rec[`chFmtAvgIdx:${idx}`];
    }
    if (m.dataKey === 'chSumAvg:idx') {
      const idx = Math.max(0, m.chapterIndex ?? 0);
      return rec[`chSumAvgIdx:${idx}`];
    }
    if (m.dataKey === 'chSumLmAvg:idx') {
      const idx = Math.max(0, m.chapterIndex ?? 0);
      return rec[`chSumLmAvgIdx:${idx}`];
    }
    if (m.dataKey === 'chSumAsAvg:idx') {
      const idx = Math.max(0, m.chapterIndex ?? 0);
      return rec[`chSumAsAvgIdx:${idx}`];
    }

    if (m.dataKey === 'manual:text') {
      return getMetadataOrStatValue('manual:text', m);
    }

    if (m.dataKey === 'formula:custom') {
      const expr = (m.formulaExpression || '').trim();
      if (!expr) return undefined;
      const numOrEmpty = (v: string | number | undefined): number[] =>
        typeof v === 'number' && Number.isFinite(v) ? [v] : [];
      const nonTestMetricVal = resolveStudentNonTestMetric(rec, resolvedNonTestSource);

      const res = evaluateExcelCustomFormula(expr, (ident) => {
        const u = ident.trim().toUpperCase();
        if (u === 'DAILY' || u === 'HARIAN' || u === 'SLM') return numOrEmpty(rec.dailyAvg);
        if (u === 'FORMATIF' || u === 'FMT') return numOrEmpty(rec.formatifAvg);
        if (u === 'SUMATIF' || u === 'SUM') return numOrEmpty(rec.sumatifAvg);
        if (u === 'SUMATIF_LM' || u === 'SLM_SUMATIF') return numOrEmpty(rec.sumatifLmAvg);
        if (u === 'SUMATIF_AS' || u === 'SAS_SUMATIF') return numOrEmpty(rec.sumatifAsAvg);
        if (u === 'SUMATIF_AS_TES') return numOrEmpty(rec.sumatifAsTesAvg);
        if (u === 'SUMATIF_AS_NONTES') return numOrEmpty(rec.sumatifAsNonTesAvg);
        if (u === 'PRACTICE' || u === 'PRAKTIK') return numOrEmpty(rec.practiceAvg);
        if (u === 'OTHER' || u === 'LAIN') return numOrEmpty(rec.otherAvg);
        if (u === 'NONTES' || u === 'NON_TEST' || u === 'NONTEST') return numOrEmpty(nonTestMetricVal);
        if (u === 'ATT' || u === 'HADIR' || u === 'KEHADIRAN') return numOrEmpty(rec['att:score']);
        if (u === 'MID' || u === 'STS' || u === 'UTS') return numOrEmpty(rec.midAvg);
        if (u === 'SEM' || u === 'SAS' || u === 'UAS') return numOrEmpty(rec.semAvg);
        if (u === 'SEMESTER' || u === 'TES' || u === 'MIDSEM') return numOrEmpty(rec.midSemAvg);
        if (u === 'FINAL' || u === 'AKHIR' || u === 'GABUNGAN') return numOrEmpty(rec.finalScore);
        if (u === 'KKM') return [metaValues.kkm];
        if (u === 'BAB' || u === 'ALL_BAB') {
          return chapters
            .map((_, idx) => rec[`chAvgIdx:${idx}`])
            .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        }
        const babFmtMatch = /^BAB(\d+)_(?:FMT|FORMATIF)$/.exec(u);
        if (babFmtMatch) {
          return numOrEmpty(rec[`chFmtAvgIdx:${Math.max(0, Number(babFmtMatch[1]) - 1)}`]);
        }
        const babSumLmMatch = /^BAB(\d+)_(?:SUMATIF_LM|SLM)$/.exec(u);
        if (babSumLmMatch) {
          return numOrEmpty(rec[`chSumLmAvgIdx:${Math.max(0, Number(babSumLmMatch[1]) - 1)}`]);
        }
        const babSumAsMatch = /^BAB(\d+)_(?:SUMATIF_AS|SAS)$/.exec(u);
        if (babSumAsMatch) {
          return numOrEmpty(rec[`chSumAsAvgIdx:${Math.max(0, Number(babSumAsMatch[1]) - 1)}`]);
        }
        const babSumMatch = /^BAB(\d+)_(?:SUM|SUMATIF)$/.exec(u);
        if (babSumMatch) {
          return numOrEmpty(rec[`chSumAvgIdx:${Math.max(0, Number(babSumMatch[1]) - 1)}`]);
        }
        const babMatch = /^BAB(\d+)$/.exec(u);
        if (babMatch) {
          return numOrEmpty(rec[`chAvgIdx:${Math.max(0, Number(babMatch[1]) - 1)}`]);
        }
        return numOrEmpty(rec[ident]);
      });
      return res ?? undefined;
    }

    if (m.dataKey.startsWith('meta:') || m.dataKey.startsWith('stat:')) {
      return getMetadataOrStatValue(m.dataKey, m);
    }

    return rec[m.dataKey];
  };

  const resolveStudentRow = (
    sheet: string,
    stu: PreviewStudentInput,
    idx: number,
    baseRow: number,
    matchCol: string,
  ): number | null => {
    const cleanCol = matchCol.trim().toUpperCase();
    if (cleanCol) {
      const lookup = sheetRowsIndex[sheet]?.[cleanCol];
      const found = lookup?.[stu.name.trim().toLowerCase()];
      return found ?? null;
    }
    return baseRow + idx;
  };

  const resolveCurriculumSeriesItems = (dataKey: string): Array<string | number> | null => {
    if (dataKey === 'series:tp') {
      return chapters.flatMap((ch) => parseLearningObjectives(ch.learningObjective));
    }
    if (dataKey === 'series:materi' || dataKey === 'series:bab_titles') {
      return chapters.map((ch) => formatBabText(stripBabPrefix(ch.title)));
    }
    if (dataKey === 'series:bab_titles_full') {
      return chapters.map((ch) => formatBabText(ch.title));
    }
    if (dataKey === 'series:activity_titles') {
      return activities.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:daily_titles') {
      return dailyActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:formatif_titles') {
      return formatifActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:sumatif_titles') {
      return sumatifActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:sumatif_lm_titles') {
      return sumatifLmActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:sumatif_as_titles') {
      return sumatifAsActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:mid_titles') {
      return midActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:sem_titles') {
      return semActs.map((act) => formatBabText(act.title));
    }
    if (dataKey === 'series:activity_tp') {
      return activities.map((act) => {
        const resolved = resolveActivityObjective(act, chapterMap.get(act.chapterId));
        return resolved ? resolved.text : '';
      });
    }
    if (dataKey === 'series:activity_dates') {
      return activities.map((act) => (act.date ? formatShortDateId(act.date) : ''));
    }
    if (dataKey === 'series:activity_categories') {
      return activities.map((act) =>
        isMidSemesterActivity(act)
          ? 'STS / Mid Semester'
          : isSemesterExamActivity(act)
            ? 'SAS / Akhir Semester'
            : formatAssessmentCategoryLabel(act.assessmentCategory, resolveSumatifScope(act)),
      );
    }
    if (dataKey === 'series:bab_class_avg') {
      return chapters.map((ch) => {
        const vals = collectNumericMetric(`chAvg:${ch.id}`);
        return computeRawAverage(vals) ?? '';
      });
    }
    if (dataKey === 'series:bab_class_max') {
      return chapters.map((ch) => {
        const vals = collectNumericMetric(`chAvg:${ch.id}`);
        return vals.length > 0 ? Math.max(...vals) : '';
      });
    }
    if (dataKey === 'series:bab_class_min') {
      return chapters.map((ch) => {
        const vals = collectNumericMetric(`chAvg:${ch.id}`);
        return vals.length > 0 ? Math.min(...vals) : '';
      });
    }
    if (dataKey === 'series:bab_pass_rate') {
      return chapters.map((ch) => {
        const vals = collectNumericMetric(`chAvg:${ch.id}`);
        if (vals.length === 0) return '';
        const passed = vals.filter((v) => roundExcelNumber(v, 1) >= metaValues.kkm).length;
        return (passed / vals.length) * 100;
      });
    }
    if (dataKey === 'series:activity_class_avg') {
      return activities.map((act) => {
        const vals = collectNumericMetric(`act:${act.id}`);
        return computeRawAverage(vals) ?? '';
      });
    }
    return null;
  };

  mappings.forEach((m) => {
    const rawTargetSheet = singleSheetOverrideForTeacher
      ? selectedSheet
      : m.sheetName || defaultSheet || selectedSheet;
    const targetSheet =
      sheetNames.length === 0 || sheetNames.includes(rawTargetSheet)
        ? rawTargetSheet
        : defaultSheet || selectedSheet;
    if (!targetSheet) return;
    const kind = m.mappingKind;

    const resolvedNonTestSource = resolveDefaultNonTestSource(
      activities,
      nonTestSourceOverride || m.nonTestSource,
    );

    // 1) Sel Tunggal Spesifik (Mapel / Statistik Kelas / Manual)
    if (kind === 'single_subject' || (!kind && m.targetCell && !m.excelColumn)) {
      const addr = m.targetCell.trim().toUpperCase();
      if (!/^[A-Z]{1,3}\d+$/.test(addr)) return;
      if (
        m.dataKey.startsWith('meta:') ||
        m.dataKey.startsWith('stat:') ||
        m.dataKey === 'manual:text'
      ) {
        put(targetSheet, addr, getMetadataOrStatValue(m.dataKey, m), m);
      } else if (m.studentId) {
        put(targetSheet, addr, studentComputedMap[m.studentId]?.[m.dataKey], m);
      }
      return;
    }

    // 2) Deret dalam Satu Kolom (Atas -> Bawah)
    if (kind === 'col_series') {
      const colClean = m.excelColumn.trim().toUpperCase();
      if (!/^[A-Z]{1,3}$/.test(colClean)) return;
      const baseRow = Math.max(1, m.startRow ?? startRow);

      const curriculumItems = resolveCurriculumSeriesItems(m.dataKey);
      if (curriculumItems) {
        curriculumItems.forEach((item, idx) => {
          put(targetSheet, `${colClean}${baseRow + idx}`, item, m);
        });
        return;
      }

      if (m.dataKey === 'student:name') {
        students.forEach((stu, idx) => {
          put(targetSheet, `${colClean}${baseRow + idx}`, stu.name, m);
        });
        return;
      }

      students.forEach((stu, idx) => {
        const targetRow = resolveStudentRow(
          targetSheet,
          stu,
          idx,
          baseRow,
          m.matchByColumn ?? '',
        );
        if (!targetRow) return;
        const addr = `${colClean}${targetRow}`;
        const val = resolveStudentMetricForMapping(stu, m, resolvedNonTestSource);
        put(targetSheet, addr, val, m);
      });
      return;
    }

    // 3) Deret dalam Satu Baris (Kiri -> Kanan)
    if (kind === 'row_series') {
      const startColNum = colLetterToNumber(m.excelColumn);
      if (startColNum <= 0) return;
      const targetRow = Math.max(1, m.startRow ?? 1);
      const step = Math.max(1, m.colStep ?? 1);

      const curriculumItems = resolveCurriculumSeriesItems(m.dataKey);
      if (curriculumItems) {
        curriculumItems.forEach((item, idx) => {
          const colL = colNumberToLetter(startColNum + idx * step);
          put(targetSheet, `${colL}${targetRow}`, item, m);
        });
        return;
      }

      // Per-student horizontal row series (supports all student identity, attendance, grade, status & formula keys!)
      students.forEach((stu, idx) => {
        const colL = colNumberToLetter(startColNum + idx * step);
        const val = resolveStudentMetricForMapping(stu, m, resolvedNonTestSource);
        put(targetSheet, `${colL}${targetRow}`, val, m);
      });
      return;
    }

    // 4) Gabungan: Header Kiri -> Kanan + Nilai Siswa Atas -> Bawah
    if (kind === 'combined_bab') {
      const startColNum = colLetterToNumber(m.excelColumn);
      if (startColNum <= 0) return;
      const headerRowNum = Math.max(1, m.headerRow ?? 7);
      const valStartRow = Math.max(1, m.valueStartRow ?? headerRowNum + 1);
      const step = Math.max(1, m.colStep ?? 1);
      const matchCol = m.matchByColumn ?? '';

      interface CombinedColumnItem {
        header: string;
        metricKey: string;
      }

      const items: CombinedColumnItem[] = [];
      const key = m.dataKey || 'combined:bab_with_avgs';

      if (key === 'combined:bab_formatif_avgs') {
        chapters.forEach((ch) => {
          items.push({
            header: formatBabText(stripBabPrefix(ch.title)),
            metricKey: `chFmtAvg:${ch.id}`,
          });
        });
      } else if (key === 'combined:bab_sumatif_avgs') {
        chapters.forEach((ch) => {
          items.push({
            header: formatBabText(stripBabPrefix(ch.title)),
            metricKey: `chSumAvg:${ch.id}`,
          });
        });
      } else if (key === 'combined:bab_sumatif_lm_avgs') {
        chapters.forEach((ch) => {
          items.push({
            header: formatBabText(stripBabPrefix(ch.title)),
            metricKey: `chSumLmAvg:${ch.id}`,
          });
        });
        midActs
          .filter((act) => isSumatifLingkupMateriActivity(act))
          .forEach((act) => {
            items.push({
              header: formatBabText(act.title || 'UTS'),
              metricKey: `act:${act.id}`,
            });
          });
      } else if (key === 'combined:bab_sumatif_as_avgs') {
        chapters.forEach((ch) => {
          items.push({
            header: formatBabText(stripBabPrefix(ch.title)),
            metricKey: `chSumAsAvg:${ch.id}`,
          });
        });
      } else if (key === 'combined:tp_with_avgs') {
        chapters.forEach((ch) => {
          const tpList = parseLearningObjectives(ch.learningObjective);
          tpList.forEach((tpText, tpIdx) => {
            items.push({
              header: tpText,
              metricKey: `tpAvg:${ch.id}:${tpIdx}`,
            });
          });
        });
      } else if (key === 'combined:daily_activities') {
        dailyActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:formatif_activities') {
        formatifActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:sumatif_activities') {
        sumatifActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:sumatif_lm_activities') {
        sumatifLmActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:sumatif_as_activities') {
        sumatifAsActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:mid_activities') {
        midActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:sem_activities') {
        semActs.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else if (key === 'combined:all_activities') {
        activities.forEach((act) => {
          items.push({ header: formatBabText(act.title), metricKey: `act:${act.id}` });
        });
      } else {
        // Default: combined:bab_with_avgs
        chapters.forEach((ch) => {
          items.push({
            header: formatBabText(stripBabPrefix(ch.title)),
            metricKey: `chAvg:${ch.id}`,
          });
        });
      }

      items.forEach((colItem, colIdx) => {
        const colL = colNumberToLetter(startColNum + colIdx * step);
        put(targetSheet, `${colL}${headerRowNum}`, colItem.header);

        students.forEach((stu, sIdx) => {
          const targetRow = resolveStudentRow(
            targetSheet,
            stu,
            sIdx,
            valStartRow,
            matchCol,
          );
          if (!targetRow) return;
          put(
            targetSheet,
            `${colL}${targetRow}`,
            studentComputedMap[stu.id]?.[colItem.metricKey],
            m,
            colItem.metricKey,
          );
        });
      });
      return;
    }

    // Legacy 'table' mapping compatibility
    const colClean = m.excelColumn.trim().toUpperCase();
    if (!/^[A-Z]{1,3}$/.test(colClean)) return;
    const baseRow = Math.max(1, m.startRow ?? startRow);
    if (m.dataKey === 'student:name') {
      students.forEach((stu, idx) => {
        put(targetSheet, `${colClean}${baseRow + idx}`, stu.name, m);
      });
      return;
    }
    students.forEach((stu, idx) => {
      const targetRow = resolveStudentRow(
        targetSheet,
        stu,
        idx,
        baseRow,
        m.matchByColumn ?? matchByColumn,
      );
      if (!targetRow) return;
      const addr = `${colClean}${targetRow}`;
      const val = resolveStudentMetricForMapping(stu, m, resolvedNonTestSource);
      put(targetSheet, addr, val, m);
    });
  });

  return bySheet;
}
