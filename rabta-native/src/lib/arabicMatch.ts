// Shared helper that translates phrases built from several pieces
// (for example "Order " + number, or "1.500 KWD") using an English -> Arabic dictionary.
// Whole-string matches are handled by each screen; this covers the remaining fragments.

const isWordChar = (ch: string | undefined) => !!ch && /[A-Za-z0-9]/.test(ch);

export function createArabicMatcher(dictionary: Record<string, string>) {
  const keys = Object.keys(dictionary)
    .filter((key) => key.trim().length >= 3)
    .sort((a, b) => b.length - a.length);

  return (value: string): string => {
    let result = value;
    for (const key of keys) {
      if (!result.includes(key)) continue;
      const startsWithWord = isWordChar(key[0]);
      const endsWithWord = isWordChar(key[key.length - 1]);
      const replacement = dictionary[key];
      let output = '';
      let cursor = 0;
      let index = result.indexOf(key, cursor);
      while (index !== -1) {
        const before = index > 0 ? result[index - 1] : undefined;
        const after = result[index + key.length];
        const boundaryOk = !(startsWithWord && isWordChar(before)) && !(endsWithWord && isWordChar(after));
        if (boundaryOk) {
          output += result.slice(cursor, index) + replacement;
          cursor = index + key.length;
          index = result.indexOf(key, cursor);
        } else {
          index = result.indexOf(key, index + 1);
        }
      }
      result = output + result.slice(cursor);
    }
    return result;
  };
}
