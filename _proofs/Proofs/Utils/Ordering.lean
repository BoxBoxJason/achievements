/-!
# Text order

Models `compareValues` (`src/utils/sqlite.ts`), which compares the UTF-8 bytes
of texts as SQLite's binary collation does.
-/

namespace Sqlite

/-- UTF-8 bytes of a code point -/
def utf8 (c : Nat) : List Nat :=
  if c < 0x80 then [c]
  else if c < 0x800 then [0xC0 + c / 64, 0x80 + c % 64]
  else if c < 0x10000 then [0xE0 + c / 4096, 0x80 + c / 64 % 64, 0x80 + c % 64]
  else [0xF0 + c / 262144, 0x80 + c / 4096 % 64, 0x80 + c / 64 % 64, 0x80 + c % 64]

/-- Byte order is code point order, above the surrogate range too -/
theorem byte_order_is_code_point_order (a b : Nat) (ha : a < 0x110000) (hb : b < 0x110000) :
    utf8 a < utf8 b ↔ a < b := by
  unfold utf8
  repeat' split
  all_goals simp [List.cons_lt_cons_iff]
  all_goals omega

end Sqlite
