export type DegreeCategory =
  | 'Sarjana (S1)'
  | 'Sarjana Terapan (D4)'
  | 'Profesi & Pascasarjana'
  | 'Gelar Depan';

export interface IndonesianDegree {
  code: string;
  name: string;
  position: 'prefix' | 'suffix';
  category: DegreeCategory;
}

export const INDONESIAN_DEGREES: IndonesianDegree[] = [
  // ==================== SARJANA (S1) ====================
  { code: 'S.Pd.', name: 'Sarjana Pendidikan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pd.I.', name: 'Sarjana Pendidikan Islam', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pd.SD.', name: 'Sarjana Pendidikan Sekolah Dasar', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pd.AUD.', name: 'Sarjana Pendidikan Anak Usia Dini', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pd.K.', name: 'Sarjana Pendidikan Kristen', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pd.B.', name: 'Sarjana Pendidikan Buddha', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pd.H.', name: 'Sarjana Pendidikan Hindu', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Kom.', name: 'Sarjana Komputer', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.TI.', name: 'Sarjana Teknologi Informasi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.SI.', name: 'Sarjana Sistem Informasi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.T.', name: 'Sarjana Teknik', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ars.', name: 'Sarjana Arsitektur', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.P.W.K.', name: 'Sarjana Perencanaan Wilayah dan Kota', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.E.', name: 'Sarjana Ekonomi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.E.I.', name: 'Sarjana Ekonomi Islam', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.E.Sy.', name: 'Sarjana Ekonomi Syariah', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ak.', name: 'Sarjana Akuntansi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.M.', name: 'Sarjana Manajemen', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Mn.', name: 'Sarjana Manajemen', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Bns.', name: 'Sarjana Bisnis', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Akt.', name: 'Sarjana Aktuaria', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.H.', name: 'Sarjana Hukum', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.H.I.', name: 'Sarjana Hukum Islam', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Sy.', name: 'Sarjana Syariah', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ag.', name: 'Sarjana Agama', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Th.', name: 'Sarjana Teologi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Th.I.', name: 'Sarjana Teologi Islam', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ud.', name: 'Sarjana Ushuluddin', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Fil.', name: 'Sarjana Filsafat', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Fil.I.', name: 'Sarjana Filsafat Islam', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Si.', name: 'Sarjana Sains', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Mat.', name: 'Sarjana Matematika', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Stat.', name: 'Sarjana Statistika', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Geo.', name: 'Sarjana Geografi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Sos.', name: 'Sarjana Sosial', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Sos.I.', name: 'Sarjana Sosial Islam', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.IP.', name: 'Sarjana Ilmu Politik', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.I.P.', name: 'Sarjana Ilmu Pemerintahan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Hub.Int.', name: 'Sarjana Hubungan Internasional', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.I.Kom.', name: 'Sarjana Ilmu Komunikasi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.K.Pm.', name: 'Sarjana Komunikasi dan Pengembangan Masyarakat', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.I.Pust.', name: 'Sarjana Ilmu Perpustakaan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.A.P.', name: 'Sarjana Administrasi Publik', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.A.B.', name: 'Sarjana Administrasi Bisnis', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.I.A.', name: 'Sarjana Ilmu Administrasi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Adm.', name: 'Sarjana Administrasi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ant.', name: 'Sarjana Antropologi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Hum.', name: 'Sarjana Humaniora', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.S.', name: 'Sarjana Sastra', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Li.', name: 'Sarjana Linguistik', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Psi.', name: 'Sarjana Psikologi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Sn.', name: 'Sarjana Seni', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ds.', name: 'Sarjana Desain', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Or.', name: 'Sarjana Olahraga', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Par.', name: 'Sarjana Pariwisata', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Ked.', name: 'Sarjana Kedokteran', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.K.G.', name: 'Sarjana Kedokteran Gigi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.K.H.', name: 'Sarjana Kedokteran Hewan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Kep.', name: 'Sarjana Keperawatan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Keb.', name: 'Sarjana Kebidanan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Farm.', name: 'Sarjana Farmasi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.K.M.', name: 'Sarjana Kesehatan Masyarakat', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Gz.', name: 'Sarjana Gizi', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Kes.', name: 'Sarjana Kesehatan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.K.K.', name: 'Sarjana Keselamatan dan Kesehatan Kerja', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.P.', name: 'Sarjana Pertanian', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.T.P.', name: 'Sarjana Teknologi Pertanian', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pt.', name: 'Sarjana Peternakan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Pi.', name: 'Sarjana Perikanan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Kel.', name: 'Sarjana Kelautan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Hut.', name: 'Sarjana Kehutanan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Han.', name: 'Sarjana Pertahanan', position: 'suffix', category: 'Sarjana (S1)' },
  { code: 'S.Log.', name: 'Sarjana Logistik', position: 'suffix', category: 'Sarjana (S1)' },

  // ==================== SARJANA TERAPAN (D4) ====================
  { code: 'S.Tr.T.', name: 'Sarjana Terapan Teknik', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Kom.', name: 'Sarjana Terapan Komputer', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Ak.', name: 'Sarjana Terapan Akuntansi', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Bns.', name: 'Sarjana Terapan Bisnis', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.M.', name: 'Sarjana Terapan Manajemen', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Par.', name: 'Sarjana Terapan Pariwisata', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Kep.', name: 'Sarjana Terapan Keperawatan', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Keb.', name: 'Sarjana Terapan Kebidanan', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Gz.', name: 'Sarjana Terapan Gizi', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Kes.', name: 'Sarjana Terapan Kesehatan', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Stat.', name: 'Sarjana Terapan Statistika', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.P.', name: 'Sarjana Terapan Pertanian', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Pt.', name: 'Sarjana Terapan Peternakan', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Pi.', name: 'Sarjana Terapan Perikanan', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Sos.', name: 'Sarjana Terapan Sosial', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Ds.', name: 'Sarjana Terapan Desain', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Sn.', name: 'Sarjana Terapan Seni', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Or.', name: 'Sarjana Terapan Olahraga', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.I.Kom.', name: 'Sarjana Terapan Ilmu Komunikasi', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.A.B.', name: 'Sarjana Terapan Administrasi Bisnis', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.A.P.', name: 'Sarjana Terapan Administrasi Publik', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.Tr.Log.', name: 'Sarjana Terapan Logistik', position: 'suffix', category: 'Sarjana Terapan (D4)' },
  { code: 'S.S.T.', name: 'Sarjana Sains Terapan', position: 'suffix', category: 'Sarjana Terapan (D4)' },

  // ==================== PROFESI & PASCASARJANA ====================
  { code: 'Gr.', name: 'Guru Profesional (PPG)', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Pd.', name: 'Magister Pendidikan', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Pd.I.', name: 'Magister Pendidikan Islam', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Kom.', name: 'Magister Komputer', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.T.', name: 'Magister Teknik', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Si.', name: 'Magister Sains', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.M.', name: 'Magister Manajemen', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Ak.', name: 'Magister Akuntansi', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.E.', name: 'Magister Ekonomi', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.H.', name: 'Magister Hukum', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Ag.', name: 'Magister Agama', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.A.', name: 'Magister Seni / Master of Arts', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Hum.', name: 'Magister Humaniora', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Sos.', name: 'Magister Sosial', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Psi.', name: 'Magister Psikologi', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Sn.', name: 'Magister Seni', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Or.', name: 'Magister Olahraga', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'M.Sc.', name: 'Master of Science', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'Ph.D.', name: 'Doctor of Philosophy', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'A.Md.', name: 'Ahli Madya (D3)', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'A.Md.Kom.', name: 'Ahli Madya Komputer', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'A.Md.T.', name: 'Ahli Madya Teknik', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'A.Md.Ak.', name: 'Ahli Madya Akuntansi', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'Apt.', name: 'Apoteker', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'Ns.', name: 'Ners (Profesi Keperawatan)', position: 'suffix', category: 'Profesi & Pascasarjana' },
  { code: 'Ak.', name: 'Akuntan', position: 'suffix', category: 'Profesi & Pascasarjana' },

  // ==================== GELAR DEPAN ====================
  { code: 'Prof.', name: 'Profesor (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'Dr.', name: 'Doktor (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'Ir.', name: 'Insinyur (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'dr.', name: 'Dokter (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'drg.', name: 'Dokter Gigi (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'drh.', name: 'Dokter Hewan (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'H.', name: 'Haji (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
  { code: 'Hj.', name: 'Hajjah (Gelar Depan)', position: 'prefix', category: 'Gelar Depan' },
];

const KNOWN_PREFIX_ORDER: Record<string, number> = {
  'prof.': 1,
  'dr.': 2,
  'ir.': 3,
  'drg.': 4,
  'drh.': 5,
  'h.': 6,
  'hj.': 6,
  'k.h.': 7,
  'kh.': 7,
};

export function normalizeDegreeSearch(value: string): string {
  return value.toLowerCase().replace(/[.,\s\-/()]+/g, '');
}

export function isPrefixDegree(code: string): boolean {
  const clean = code.trim();
  const matched = INDONESIAN_DEGREES.find(
    (d) => d.code.toLowerCase() === clean.toLowerCase(),
  );
  if (matched) return matched.position === 'prefix';
  const lower = clean.toLowerCase();
  return lower in KNOWN_PREFIX_ORDER;
}

export function matchesDegreeQuery(degree: IndonesianDegree, query: string): boolean {
  const raw = query.trim().toLowerCase();
  if (!raw) return true;
  const normQuery = normalizeDegreeSearch(raw);
  const normCode = normalizeDegreeSearch(degree.code);
  const normName = normalizeDegreeSearch(degree.name);
  return (
    normCode.includes(normQuery) ||
    normName.includes(normQuery) ||
    degree.code.toLowerCase().includes(raw) ||
    degree.name.toLowerCase().includes(raw) ||
    degree.category.toLowerCase().includes(raw)
  );
}

/**
 * Formats a person's name and academic degrees according to Indonesian EYD V / PUEBI rules:
 * - Prefix titles (e.g., Prof., Dr., Ir.) precede the name separated by spaces.
 * - Suffix titles (e.g., S.Pd., Gr., M.Pd.) follow the name after a comma + space,
 *   and multiple suffix titles are separated by comma + space.
 * Example: "Dr. Ahmad Fauzi, S.Pd., M.Pd."
 */
export function formatIndonesianNameWithDegrees(
  baseName: string,
  degrees: string[],
): string {
  const cleanBase = baseName.replace(/\s+/g, ' ').trim();
  const uniqueDegrees: string[] = [];
  const seen = new Set<string>();
  for (const rawDeg of degrees) {
    const deg = rawDeg.trim().replace(/^,+|,+$/g, '').trim();
    if (!deg) continue;
    const key = deg.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueDegrees.push(deg);
  }

  const prefixes = uniqueDegrees
    .filter((d) => isPrefixDegree(d))
    .sort((a, b) => {
      const oa = KNOWN_PREFIX_ORDER[a.toLowerCase()] ?? 99;
      const ob = KNOWN_PREFIX_ORDER[b.toLowerCase()] ?? 99;
      return oa - ob;
    });
  const suffixes = uniqueDegrees.filter((d) => !isPrefixDegree(d));

  if (!cleanBase) {
    return [...prefixes, ...suffixes].join(' ');
  }

  const nameWithPrefix = prefixes.length > 0 ? `${prefixes.join(' ')} ${cleanBase}` : cleanBase;
  if (suffixes.length === 0) return nameWithPrefix;
  return `${nameWithPrefix}, ${suffixes.join(', ')}`;
}

/**
 * Parses an existing formatted Indonesian display name (e.g. "Dr. Budi Santoso, S.Pd., Gr.")
 * back into its base name and list of degrees for clean editing.
 */
export function parseIndonesianNameAndDegrees(fullName: string): {
  baseName: string;
  degrees: string[];
} {
  const trimmed = (fullName || '').trim();
  if (!trimmed) return { baseName: '', degrees: [] };

  const commaIndex = trimmed.indexOf(',');
  let leftPart = trimmed;
  const suffixDegrees: string[] = [];

  if (commaIndex !== -1) {
    leftPart = trimmed.slice(0, commaIndex).trim();
    const rightPart = trimmed.slice(commaIndex + 1).trim();
    if (rightPart) {
      rightPart
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .forEach((deg) => suffixDegrees.push(deg));
    }
  }

  const tokens = leftPart.split(/\s+/).filter(Boolean);
  const prefixDegrees: string[] = [];
  let idx = 0;

  while (idx < tokens.length - 1) {
    const token = tokens[idx];
    const matchedPrefix = INDONESIAN_DEGREES.find(
      (d) =>
        d.position === 'prefix' &&
        (d.code === token ||
          (d.code.toLowerCase() === token.toLowerCase() &&
            !(token === 'Dr.' && d.code === 'dr.') &&
            !(token === 'dr.' && d.code === 'Dr.'))),
    );
    if (matchedPrefix) {
      prefixDegrees.push(matchedPrefix.code);
      idx += 1;
    } else if (token.toLowerCase() in KNOWN_PREFIX_ORDER) {
      prefixDegrees.push(token);
      idx += 1;
    } else {
      break;
    }
  }

  const baseName = tokens.slice(idx).join(' ').trim();
  return {
    baseName: baseName || leftPart,
    degrees: [...prefixDegrees, ...suffixDegrees],
  };
}
