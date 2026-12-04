/**
 * Hinglish / Devanagari phonetic transliteration & fuzzy matching helper.
 * Allows workers typing or speaking Hindi/English interchangeably
 * ("ramesh", "रमेश", "ramsh", "jyoti", "ज्योति") to find voters cleanly.
 */

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

const DEVANAGARI_TO_LATIN: Record<string, string> = {
  अ: "a",
  आ: "a",
  इ: "i",
  ई: "i",
  उ: "u",
  ऊ: "u",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  अं: "an",
  अः: "ah",
  "ा": "a",
  "ि": "i",
  "ी": "i",
  "ु": "u",
  "ू": "u",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ं": "n",
  "ँ": "n",
  "ः": "h",
  "्": "",
  "़": "",
  क: "k",
  ख: "kh",
  ग: "g",
  घ: "gh",
  ङ: "n",
  च: "ch",
  छ: "chh",
  ज: "j",
  झ: "jh",
  ञ: "n",
  ट: "t",
  ठ: "th",
  ड: "d",
  ढ: "dh",
  ण: "n",
  त: "t",
  थ: "th",
  द: "d",
  ध: "dh",
  न: "n",
  प: "p",
  फ: "ph",
  ब: "b",
  भ: "bh",
  म: "m",
  य: "y",
  र: "r",
  ल: "l",
  व: "v",
  श: "sh",
  ष: "sh",
  स: "s",
  ह: "h",
  क्ष: "ksh",
  त्र: "tr",
  ज्ञ: "gy",
  क़: "k",
  ख़: "kh",
  ग़: "g",
  ज़: "z",
  फ़: "f",
  ड़: "d",
  ढ़: "dh",
};

export function transliterateDevanagari(input: string): string {
  let out = "";
  const chars = Array.from(input);
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]!;
    if (DEVANAGARI_DIGITS[ch]) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }
    const two = i + 2 < chars.length && chars[i + 1] === "्"
      ? `${ch}${chars[i + 1]}${chars[i + 2]}`
      : "";
    if (two && DEVANAGARI_TO_LATIN[two]) {
      out += DEVANAGARI_TO_LATIN[two];
      i += 2;
      continue;
    }
    if (DEVANAGARI_TO_LATIN[ch] !== undefined) {
      out += DEVANAGARI_TO_LATIN[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Normalizes Latin & transliterated Devanagari into a consonant-heavy phonetic skeleton
 * so minor spelling variants ("ramesh"/"ramsh", "sita"/"seeta", "verma"/"varma") match.
 */
export function phoneticSkeleton(input: string): string {
  const latin = transliterateDevanagari(input.trim().toLowerCase());
  return latin
    .replace(/ph/g, "f")
    .replace(/v/g, "w")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/sh/g, "s")
    .replace(/chh/g, "ch")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/[aeiou]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function matchesSmartQuery(
  fields: Array<string | undefined | null>,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const joined = fields
    .filter((f): f is string => Boolean(f))
    .join(" ")
    .toLowerCase();

  if (joined.includes(q)) return true;

  const translitQ = transliterateDevanagari(q).toLowerCase();
  const translitJoined = transliterateDevanagari(joined).toLowerCase();
  if (translitJoined.includes(translitQ)) return true;

  const skelQ = phoneticSkeleton(q);
  if (skelQ.length >= 3) {
    const tokens = joined.split(/\s+/);
    return tokens.some((tok) => phoneticSkeleton(tok).includes(skelQ));
  }
  return false;
}
