/-!
# Errors fixed

Models `processDiagnosticChangedEvent` (`src/listeners/files.ts`): a drop in
the error count of an open, existing file is counted as fixes.
-/

namespace Files

/-- `(previous count of the file, fixes)` -/
def observe (s : Option Nat × Nat) (isOpen : Bool) (errors : Nat) : Option Nat × Nat :=
  if isOpen then (some errors, s.2 + (s.1.getD errors - errors)) else (none, s.2)

/-- The first observation of a file counts nothing -/
theorem baseline_counts_nothing (errors : Nat) : (observe (none, 0) true errors).2 = 0 := by
  simp [observe]

/-- Diagnostics cleared because a file was closed or deleted count nothing -/
theorem cleared_counts_nothing (s : Option Nat × Nat) (errors : Nat) :
    (observe s false errors).2 = s.2 := rfl

/-- Reopening a file starts over -/
theorem reopen_counts_nothing (s : Option Nat × Nat) (cleared errors : Nat) :
    (observe (observe s false cleared) true errors).2 = s.2 := by
  simp [observe]

theorem fixes_counted (s : Option Nat × Nat) (before after : Nat) :
    (observe (observe s true before) true after).2 =
      (observe s true before).2 + (before - after) := by
  simp [observe]

end Files
