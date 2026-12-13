/-!
# Multi-cursor pastes are pastes

Models `countPaste` (`src/listeners/shortcuts.ts`).
-/

namespace Shortcuts

/-- `(pastes, multi-cursor pastes)` -/
def countPaste (s : Nat × Nat) (cursors : Nat) : Nat × Nat :=
  (s.1 + 1, if 1 < cursors then s.2 + 1 else s.2)

theorem multi_le_pastes (s : Nat × Nat) (cursors : Nat) (h : s.2 ≤ s.1) :
    (countPaste s cursors).2 ≤ (countPaste s cursors).1 := by
  unfold countPaste; split <;> simp <;> omega

end Shortcuts
