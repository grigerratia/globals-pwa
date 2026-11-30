const STOP_WORDS = new Set([
  'd', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'a', 'en', 'un', 'una', 'para', 'por', 'con'
]);

const SKIP_KEYS = new Set([
  'id',
  'proyecto_id',
  'user_id',
  'disenador_id',
  'creado_por',
  'url',
  'avatar_url',
  'imagen_url',
  'created_at',
  'updated_at',
  'fecha_creacion',
  'fecha_ultima_actualizacion'
]);

export function normalizeText(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Solo colapsa letras repetidas (nunca dígitos de teléfonos)
function collapseRepeats(str) {
  return str.replace(/([a-z])\1+/g, '$1');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const alen = a.length;
  const blen = b.length;
  if (alen === 0) return blen;
  if (blen === 0) return alen;

  let prev = new Array(blen + 1);
  let curr = new Array(blen + 1);
  for (let j = 0; j <= blen; j++) prev[j] = j;

  for (let i = 1; i <= alen; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= blen; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[blen];
}

function tokenMatchScore(qTok, targetTokens) {
  const qCol = collapseRepeats(qTok);
  let best = 0;

  for (const tTok of targetTokens) {
    if (tTok === qTok) return 100;
    if (tTok.startsWith(qTok)) {
      best = Math.max(best, 90);
      continue;
    }
    if (tTok.includes(qTok)) {
      best = Math.max(best, 80);
      continue;
    }

    const tCol = collapseRepeats(tTok);
    if (tCol === qCol) {
      best = Math.max(best, 88);
      continue;
    }
    if (tCol.startsWith(qCol)) {
      best = Math.max(best, 78);
      continue;
    }
    if (qCol.length >= 3 && tCol.includes(qCol)) {
      best = Math.max(best, 72);
      continue;
    }

    // Tolerancia a errores de dedo en palabras de 4+ caracteres
    if (qCol.length >= 4 && tCol.length >= 3 && !/^\d+$/.test(qCol)) {
      const maxDist = qCol.length >= 7 ? 2 : 1;
      if (Math.abs(tCol.length - qCol.length) <= maxDist) {
        const d = levenshtein(qCol, tCol);
        if (d <= maxDist) {
          best = Math.max(best, 65 - d * 10);
          continue;
        }
      }
      if (tCol.length > qCol.length) {
        const prefix = tCol.slice(0, qCol.length);
        if (levenshtein(qCol, prefix) <= 1) {
          best = Math.max(best, 52);
        }
      }
    }
  }

  return best;
}

export function scoreFuzzyMatch(targetText, query) {
  const normQuery = normalizeText(query);
  if (!normQuery) return 1;

  const normTarget = normalizeText(targetText);
  if (!normTarget) return 0;

  // Coincidencia compacta sin espacios (ideal para teléfonos con guiones o palabras pegadas)
  const qNoSpaces = normQuery.replace(/\s+/g, '');
  const tNoSpaces = normTarget.replace(/\s+/g, '');
  if (qNoSpaces.length >= 4 && collapseRepeats(tNoSpaces).includes(collapseRepeats(qNoSpaces))) {
    return 95;
  }

  const rawQueryTokens = normQuery.split(' ').filter(Boolean);
  const meaningfulTokens = rawQueryTokens.filter((t) => t.length > 2 && !STOP_WORDS.has(t));
  const queryTokens = meaningfulTokens.length > 0 ? meaningfulTokens : rawQueryTokens;
  const targetTokens = normTarget.split(' ').filter(Boolean);

  if (targetTokens.length === 0) return 0;

  let totalScore = 0;
  for (const qTok of queryTokens) {
    const score = tokenMatchScore(qTok, targetTokens);
    if (score === 0) return 0;
    totalScore += score;
  }

  return totalScore / queryTokens.length;
}

export function matchesFuzzy(targetText, query) {
  return scoreFuzzyMatch(targetText, query) > 0;
}

export function extractSearchableText(obj) {
  const parts = [];
  const walk = (val, key = '') => {
    if (val === null || val === undefined || typeof val === 'boolean') return;
    if (key && SKIP_KEYS.has(key)) return;

    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) return;
      if (/^https?:\/\//i.test(s)) return;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return;
      parts.push(s);
      return;
    }

    if (typeof val === 'number') {
      parts.push(String(val));
      return;
    }

    if (Array.isArray(val)) {
      for (const item of val) walk(item);
      return;
    }

    if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) walk(v, k);
    }
  };

  walk(obj);
  return parts.join(' ');
}
