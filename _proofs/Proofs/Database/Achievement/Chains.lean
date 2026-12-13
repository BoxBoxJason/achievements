/-!
# Unlocked tiers form a prefix of their chain

Tier `n` of a chain is indexed from 0. Used by the tier pips and the current
tier (`getAchievementChainsRawFormat`, `AchievementChainCard.tsx`) and by the
"one achievable tier per chain" bound of the status bar menu.
-/

namespace Chains

def DownwardClosed (u : Nat → Prop) : Prop := ∀ a b, a < b → u b → u a

/-- With increasing thresholds, the tiers met by a value are a prefix -/
theorem met_closed (required : Nat → Nat) (mono : ∀ a b, a < b → required a < required b)
    (v : Nat) : DownwardClosed (fun t => required t ≤ v) := by
  intro a b hab hb
  have := mono a b hab
  omega

/-- A check keeps the unlocked tiers a prefix, even if the value went down -/
theorem unlock_closed {u met : Nat → Prop} (hu : DownwardClosed u) (hm : DownwardClosed met) :
    DownwardClosed (fun t => u t ∨ met t) :=
  fun a b hab h => h.imp (hu a b hab) (hm a b hab)

/-- At most one tier per chain is achievable and not yet unlocked -/
theorem one_achievable {u : Nat → Prop} (hu : DownwardClosed u) {a b : Nat}
    (ha : ¬ u a ∧ (a = 0 ∨ u (a - 1))) (hb : ¬ u b ∧ (b = 0 ∨ u (b - 1))) : a = b := by
  have key : ∀ x y, x < y → ¬ u x → (y = 0 ∨ u (y - 1)) → False := by
    intro x y hxy hx hy
    rcases hy with h | h
    · omega
    · by_cases e : x = y - 1
      · exact hx (e ▸ h)
      · exact hx (hu x (y - 1) (by omega) h)
  rcases Nat.lt_trichotomy a b with h | h | h
  · exact (key a b h ha.1 hb.2).elim
  · exact h
  · exact (key b a h hb.1 ha.2).elim

end Chains
