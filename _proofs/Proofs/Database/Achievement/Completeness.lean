import Proofs.Database.Progression.Dependents

/-!
# Every reached threshold is unlocked at startup

Models `ProgressionController.unlockCompletedAchievements`: the check runs over
the dependents of every progression. During a session, each update that raises
a value checks its progression.
-/

namespace Completeness

open Progression

theorem startup_unlocks_every_met (value : Nat) (dependents : List Entry)
    (sorted : dependents.Pairwise (fun a b => a.required ≤ b.required))
    (consistent : ∀ e ∈ dependents, Consistent value e) :
    ∀ e ∈ dependents, e.met = true → e ∈ scan dependents := by
  intro e he met
  rw [scan_eq_filter value dependents sorted consistent]
  exact List.mem_filter.mpr ⟨he, met⟩

end Completeness
