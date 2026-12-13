import Proofs.Database.Catalog.Shape

/-!
# Thresholds strictly increase with the tier

`catalog.addTemplate` (`src/database/model/catalog.ts`) makes each tier require
the previous one. Proven for every tier, not only the shipped ones.
-/

namespace Catalog

private theorem lt_of_mul {a b m : Nat} (ha : 0 < a) (hm : 2 ≤ m) (h : b = a * m) : a < b := by
  have : a * 2 ≤ a * m := Nat.mul_le_mul_left a hm
  omega

private theorem pos (a b : Nat) : 0 < 2 ^ a * 5 ^ b :=
  Nat.mul_pos (Nat.pow_pos (by decide)) (Nat.pow_pos (by decide))

private theorem times2 (a b : Nat) : 2 ^ a * 5 ^ b < 2 ^ (a + 1) * 5 ^ b :=
  lt_of_mul (pos a b) (Nat.le_refl 2) (by rw [Nat.pow_succ, Nat.mul_right_comm])

private theorem times5 (a b : Nat) : 2 ^ a * 5 ^ b < 2 ^ a * 5 ^ (b + 1) :=
  lt_of_mul (pos a b) (by decide : 2 ≤ 5) (by rw [Nat.pow_succ, Nat.mul_assoc])

theorem Shape.eval_step (s : Shape) (x : Nat) : s.eval x < s.eval (x + 1) := by
  cases s with
  | easy =>
    exact lt_of_mul (Nat.pow_pos (by decide)) (by decide : 2 ≤ 10) (by simp [Shape.eval, Nat.pow_succ])
  | successor => simp [Shape.eval]
  | medium =>
    simp only [Shape.eval]
    have h : ((x + 1 + 2) / 2 = (x + 2) / 2 ∧ (x + 1 + 1) / 2 = (x + 1) / 2 + 1) ∨
        ((x + 1 + 2) / 2 = (x + 2) / 2 + 1 ∧ (x + 1 + 1) / 2 = (x + 1) / 2) := by omega
    rcases h with ⟨h2, h5⟩ | ⟨h2, h5⟩ <;> rw [h2, h5]
    · exact times5 _ _
    · exact times2 _ _
  | hard =>
    simp only [Shape.eval]
    have h : ((x + 1) / 2 = x / 2 ∧ (x + 1 + 1) / 2 = (x + 1) / 2 + 1) ∨
        ((x + 1) / 2 = x / 2 + 1 ∧ (x + 1 + 1) / 2 = (x + 1) / 2) := by omega
    rcases h with ⟨h2, h5⟩ | ⟨h2, h5⟩ <;> rw [h5, h2]
    · exact times5 _ _
    · exact times2 _ _
  | infernal =>
    match x with
    | 0 => decide
    | 1 => decide
    | n + 2 =>
      simp only [Shape.eval, ite_eq_right (show n + 2 ≠ 1 by omega),
        ite_eq_right (show n + 2 + 1 ≠ 1 by omega), Nat.pow_zero, Nat.mul_one]
      have h : ((n + 2 + 1 - 1) / 2 = (n + 2 - 1) / 2 + 1 ∧ (n + 2 + 1) / 2 = (n + 2) / 2) ∨
          ((n + 2 + 1 - 1) / 2 = (n + 2 - 1) / 2 ∧ (n + 2 + 1) / 2 = (n + 2) / 2 + 1) := by omega
      rcases h with ⟨h2, h5⟩ | ⟨h2, h5⟩ <;> rw [h2, h5]
      · exact times2 _ _
      · exact times5 _ _

theorem Shape.eval_strictMono (s : Shape) {a b : Nat} (h : a < b) : s.eval a < s.eval b := by
  induction h with
  | refl => exact s.eval_step a
  | step _ ih => exact Nat.lt_trans ih (s.eval_step _)

theorem required_strictMono (t : Template) (hm : 0 < t.multiplier) {a b : Nat} (h : a < b) :
    t.required a < t.required b :=
  Nat.mul_lt_mul_of_pos_right (t.shape.eval_strictMono h) hm

end Catalog
