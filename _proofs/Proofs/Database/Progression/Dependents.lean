/-!
# The early `break` of the achievement check loses nothing

Models `Progression.achieveCompletedAchievements`
(`src/database/model/tables/Progression.ts`) over the dependents of one
progression, sorted by required value (`catalog.build`).
-/

namespace Progression

structure Entry where
  /-- Required value of the updated progression -/
  required : Nat
  /-- Whether this is the only criterion -/
  single : Bool
  /-- Whether every criterion is met -/
  met : Bool

/-- An entry is consistent with the current value `v` of the progression -/
def Consistent (v : Nat) (e : Entry) : Prop :=
  (e.met = true → e.required ≤ v) ∧ (e.single = true → e.required ≤ v → e.met = true)

/-- The loop: collect met entries, stop at the first unmet single-criterion one -/
def scan : List Entry → List Entry
  | [] => []
  | e :: rest =>
    if e.met then e :: scan rest
    else if e.single then [] else scan rest

theorem scan_eq_filter (v : Nat) :
    ∀ l : List Entry, l.Pairwise (fun a b => a.required ≤ b.required) →
      (∀ e ∈ l, Consistent v e) → scan l = l.filter Entry.met
  | [], _, _ => rfl
  | e :: rest, hs, hc => by
    have hs' := List.pairwise_cons.mp hs
    have ih := scan_eq_filter v rest hs'.2 (fun x hx => hc x (List.mem_cons_of_mem _ hx))
    unfold scan
    cases hm : e.met
    · cases hsingle : e.single
      · simp [hm, ih]
      · have hv : ¬ e.required ≤ v := fun h => by
          have := (hc e List.mem_cons_self).2 hsingle h
          simp [hm] at this
        have none : rest.filter Entry.met = [] := by
          apply List.filter_eq_nil_iff.mpr
          intro x hx hmet
          have h1 := (hc x (List.mem_cons_of_mem _ hx)).1 hmet
          have h2 := hs'.1 x hx
          omega
        simp [hm, none]
    · simp [hm, ih]

end Progression
