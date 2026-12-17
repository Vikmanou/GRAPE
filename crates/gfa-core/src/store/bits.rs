//! Bitsets over segments: bit `i` is bit `i % 32` of word `i / 32`.

pub fn has(bits: &[u32], i: u32) -> bool {
    bits.get(i as usize / 32)
        .is_some_and(|word| word >> (i % 32) & 1 == 1)
}

/// The set bits, ascending.
pub fn ones(bits: &[u32]) -> impl Iterator<Item = u32> + '_ {
    bits.iter().enumerate().flat_map(|(w, &word)| {
        (0..32)
            .filter(move |b| word >> b & 1 == 1)
            .map(move |b| w as u32 * 32 + b)
    })
}
