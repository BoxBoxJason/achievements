/-!
# Terminal command outcomes

Models `onDidEndTerminalShellExecution` in `src/listeners/tasks.ts`.
`exitCode` is `undefined` when shell integration cannot tell.
-/

namespace Tasks

structure Counters where
  total : Nat := 0
  successful : Nat := 0
  failed : Nat := 0

def record (s : Counters) : Option Int → Counters
  | none => { s with total := s.total + 1 }
  | some code =>
    if code = 0 then { s with total := s.total + 1, successful := s.successful + 1 }
    else { s with total := s.total + 1, failed := s.failed + 1 }

/-- Outcomes never outnumber commands -/
theorem outcomes_le_total (s : Counters) (code : Option Int)
    (h : s.successful + s.failed ≤ s.total) :
    (record s code).successful + (record s code).failed ≤ (record s code).total := by
  unfold record
  split
  · simp; omega
  · split <;> simp <;> omega

/-- A command counted as failed exited with a non-zero code -/
theorem failed_means_nonzero (s : Counters) (code : Option Int)
    (h : (record s code).failed ≠ s.failed) : ∃ c, code = some c ∧ c ≠ 0 := by
  cases code with
  | none => simp [record] at h
  | some c =>
    refine ⟨c, rfl, fun zero => ?_⟩
    simp [record, zero] at h

end Tasks
