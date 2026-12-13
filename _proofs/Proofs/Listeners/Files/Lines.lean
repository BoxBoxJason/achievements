/-!
# Comment lines are lines

Models `countLinesAdded` and `countCommentLinesAdded` (`src/listeners/files.ts`)
for inserted text with a line break and some non-blank content.
-/

namespace Files

/-- A comment line is never blank, so comments never outnumber lines -/
theorem comments_le_lines {Line : Type} (isComment nonBlank : Line → Bool)
    (h : ∀ l, isComment l = true → nonBlank l = true) :
    ∀ inserted : List Line, (inserted.filter isComment).length ≤ (inserted.filter nonBlank).length
  | [] => by simp
  | l :: rest => by
    have ih := comments_le_lines isComment nonBlank h rest
    cases hc : isComment l
    · cases hb : nonBlank l <;> simp [hc, hb] <;> omega
    · simp [hc, h l hc, ih]

end Files
