/-!
# Errors fixed

Models `processDiagnosticChangedEvent` (`src/listeners/files.ts`): a drop in
the error count of a file is counted as fixes.
-/

namespace Files

/-- `(previous count of the file, fixes)` -/
def observe (s : Option Nat × Nat) (errors : Nat) : Option Nat × Nat :=
  (some errors, s.2 + (s.1.getD errors - errors))

/-- The first observation of a file counts nothing -/
theorem baseline_counts_nothing (errors : Nat) : (observe (none, 0) errors).2 = 0 := by
  simp [observe]

end Files
