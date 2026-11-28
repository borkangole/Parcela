// Temporary passwords an admin gives to a new agent or admin, like "k7pq-m3xa-r9tz".
// Letters and digits that can't be mistaken for each other when read aloud or typed on a
// phone: no l/1, o/0 or i. Works in the browser and on the server (Web Crypto).

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function generatePassword(): string {
  const chars: string[] = [];
  // Rejection sampling, so every character is equally likely.
  const limit = 256 - (256 % ALPHABET.length);
  while (chars.length < 12) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && chars.length < 12) chars.push(ALPHABET[b % ALPHABET.length]);
    }
  }
  const s = chars.join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export const MIN_PASSWORD = 8;
