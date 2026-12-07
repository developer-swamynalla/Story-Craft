/**
 * Telugu script to English letters (transliteration, not translation), the way people type Telugu
 * in chats: బాగున్నారా → bagunnara, మీరు → meeru. Works fully offline.
 */
const VIRAMA = '్';
const ANUSVARA = 'ం';
const consonants: Record<string, string> = {
  'క': 'k', 'ఖ': 'kh', 'గ': 'g', 'ఘ': 'gh', 'ఙ': 'n', 'చ': 'ch', 'ఛ': 'chh', 'జ': 'j', 'ఝ': 'jh', 'ఞ': 'n',
  'ట': 't', 'ఠ': 'th', 'డ': 'd', 'ఢ': 'dh', 'ణ': 'n', 'త': 't', 'థ': 'th', 'ద': 'd', 'ధ': 'dh', 'న': 'n',
  'ప': 'p', 'ఫ': 'ph', 'బ': 'b', 'భ': 'bh', 'మ': 'm', 'య': 'y', 'ర': 'r', 'ఱ': 'r', 'ల': 'l', 'వ': 'v',
  'శ': 'sh', 'ష': 'sh', 'స': 's', 'హ': 'h', 'ళ': 'l', 'ఴ': 'zh', 'ౘ': 'ts', 'ౙ': 'dz', 'ౚ': 'r',
};
const vowels: Record<string, string> = {
  'అ': 'a', 'ఆ': 'a', 'ఇ': 'i', 'ఈ': 'ee', 'ఉ': 'u', 'ఊ': 'oo', 'ఋ': 'ru', 'ౠ': 'ru', 'ఌ': 'lu', 'ౡ': 'lu',
  'ఎ': 'e', 'ఏ': 'e', 'ఐ': 'ai', 'ఒ': 'o', 'ఓ': 'o', 'ఔ': 'au',
};
const signs: Record<string, string> = {
  'ా': 'a', 'ి': 'i', 'ీ': 'ee', 'ు': 'u', 'ూ': 'oo', 'ృ': 'ru', 'ౄ': 'ru', 'ె': 'e', 'ే': 'e', 'ై': 'ai', 'ొ': 'o', 'ో': 'o', 'ౌ': 'au', 'ౢ': 'lu', 'ౣ': 'lu',
};
const lips = new Set(['ప', 'ఫ', 'బ', 'భ', 'మ']);

export const Transliterate = {
  hasTelugu(text: string): boolean { for (const c of text) { const n = c.charCodeAt(0); if (n >= 0x0C00 && n <= 0x0C7F) return true; } return false; },
  teluguToEnglish(text: string): string {
    let out = ''; let i = 0;
    while (i < text.length) {
      const c = text[i]; const next = text[i + 1];
      if (c in consonants) {
        const sound = consonants[c];
        out += (next === VIRAMA && text[i + 2] === c) ? sound.slice(0, 1) : sound;
        if (next === VIRAMA) i++;
        else if (next !== undefined && next in signs) { out += signs[next]; i++; }
        else out += 'a';
      } else if (c in vowels) out += vowels[c];
      else if (c === ANUSVARA) out += (next !== undefined && next in consonants) ? (lips.has(next) ? 'm' : 'n') : 'm';
      else if (c === 'ఁ' || c === 'ఀ') out += 'n';
      else if (c === 'ః') out += 'h';
      else if (c in signs) out += signs[c];
      else if (c === VIRAMA || c === 'ౕ' || c === 'ౖ' || c === '‌' || c === '‍') { /* nothing */ }
      else if (c >= '౦' && c <= '౯') out += String(c.charCodeAt(0) - '౦'.charCodeAt(0));
      else if (c === '।' || c === '॥') out += '.';
      else out += c;
      i++;
    }
    return out;
  },
};
