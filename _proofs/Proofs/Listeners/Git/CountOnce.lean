/-!
# Branches and worktrees are counted once

Models `collectCreatedBranches` and `collectCreatedWorktrees`
(`src/listeners/git.ts`): names are remembered and never removed.
-/

namespace Git

/-- `(newly counted, remembered)` -/
def collect (known seen : List Nat) : List Nat × List Nat :=
  let new := (seen.filter (fun n => !known.contains n)).eraseDups
  (new, known ++ new)

theorem collect_only_new (known seen : List Nat) : ∀ n ∈ (collect known seen).1, n ∉ known := by
  intro n hn
  simp only [collect, List.mem_eraseDups, List.mem_filter] at hn
  simpa using hn.2

/-- A name counted once is not counted by any later inspection -/
theorem never_counted_twice (known first second : List Nat) :
    ∀ n ∈ (collect known first).1, n ∉ (collect (collect known first).2 second).1 := by
  intro n hn h
  exact collect_only_new _ _ n h (by simp [collect] at hn ⊢; exact Or.inr hn)

end Git
