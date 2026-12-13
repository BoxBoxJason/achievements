/-!
# Terminal command outcomes

Models `onDidEndTerminalShellExecution` in `src/listeners/tasks.ts`.
`exitCode` is `undefined` when shell integration cannot tell.
-/

namespace Tasks

/-- `(total, successful, failed)` -/
def record (s : Nat × Nat × Nat) (exitCode : Option Int) : Nat × Nat × Nat :=
  if exitCode = some 0 then (s.1 + 1, s.2.1 + 1, s.2.2) else (s.1 + 1, s.2.1, s.2.2 + 1)

theorem total_is_sum (s : Nat × Nat × Nat) (code : Option Int) (h : s.1 = s.2.1 + s.2.2) :
    (record s code).1 = (record s code).2.1 + (record s code).2.2 := by
  unfold record; split <;> simp <;> omega

end Tasks
