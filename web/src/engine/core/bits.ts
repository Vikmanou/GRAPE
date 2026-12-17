// Bitsets over segments, links or pieces: bit `i` is bit `i & 31` of word `i >>> 5`.

export function bitWords(n: number): number {
  return Math.ceil(n / 32);
}

export function hasBit(bits: Uint32Array, i: number): boolean {
  return (((bits[i >>> 5] ?? 0) >>> (i & 31)) & 1) === 1;
}

export function setBit(bits: Uint32Array, i: number): void {
  bits[i >>> 5] = (bits[i >>> 5] ?? 0) | (1 << (i & 31));
}

/** Calls `f` for each set bit below `limit`, in order. */
export function eachBit(bits: Uint32Array, limit: number, f: (index: number) => void): void {
  for (let word = 0; word < bits.length; word++) {
    let w = bits[word] ?? 0;
    while (w !== 0) {
      const low = w & -w;
      const index = word * 32 + 31 - Math.clz32(low);
      w ^= low;
      if (index < limit) f(index);
    }
  }
}

/** Ids of the set bits, ascending. */
export function setBits(bits: Uint32Array): Uint32Array<ArrayBuffer> {
  const ids: number[] = [];
  eachBit(bits, Infinity, (i) => ids.push(i));
  return Uint32Array.from(ids);
}

/** Clears the bits at and past `n` in the last word, left set by filling or inverting whole words. */
export function clearTail(bits: Uint32Array, n: number): void {
  const tail = n & 31;
  if (tail !== 0 && bits.length > 0) bits[bits.length - 1] = (bits[bits.length - 1] ?? 0) & ((1 << tail) - 1);
}
