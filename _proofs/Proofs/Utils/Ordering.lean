/-!
# `compareValues` against SQLite's `ORDER BY`

Models `src/utils/sqlite.ts`. JavaScript compares UTF-16 code units, SQLite's
binary collation compares UTF-8 bytes, which follows code points.
-/

namespace Sqlite

/-- UTF-16 code units of a code point -/
def utf16 (c : Nat) : List Nat :=
  if c < 0x10000 then [c]
  else [0xD800 + (c - 0x10000) / 0x400, 0xDC00 + (c - 0x10000) % 0x400]

/-- Both orders agree below the surrogate range -/
theorem agree_below_surrogates (a b : Nat) (ha : a < 0xD800) (hb : b < 0xD800) :
    utf16 a < utf16 b ↔ a < b := by
  have h : ∀ c, c < 0xD800 → utf16 c = [c] := fun c hc => by
    rw [utf16, ite_eq_left (by omega)]
  simp [h a ha, h b hb, List.cons_lt_cons_iff]

end Sqlite
