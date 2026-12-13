/-!
# Connection streak

Models `TimeSpentController.updateConnectionStreak`. Days are numbered from 1;
`active d` means the session of day `d` has a positive duration.
-/

namespace Streak

structure State where
  streak : Nat := 0
  best : Nat := 0
  last : Option Nat := none

/-- One call on day `d` -/
def update (active : Nat → Bool) (s : State) (d : Nat) : State :=
  if s.last = some d then s
  else if !active d then s
  else
    let streak := if active (d - 1) then s.streak + 1 else 1
    { streak, best := max s.best (max streak s.streak), last := some d }

/-- Number of consecutive active days ending on `d` -/
def run (active : Nat → Bool) : Nat → Nat
  | 0 => 0
  | d + 1 => if active (d + 1) then run active d + 1 else 0

/-- Calls on every active day up to `d`, in order -/
def daily (active : Nat → Bool) : Nat → State
  | 0 => {}
  | d + 1 => if active (d + 1) then update active (daily active d) (d + 1) else daily active d

private theorem last_le (active : Nat → Bool) :
    ∀ d l, (daily active d).last = some l → l ≤ d
  | 0, l, h => by simp [daily] at h
  | d + 1, l, h => by
    unfold daily at h
    split at h
    · unfold update at h
      split at h
      · have := last_le active d l h; omega
      · split at h
        · have := last_le active d l h; omega
        · simp at h; omega
    · have := last_le active d l h; omega

/-- If every active day gets a call, the streak is the true run -/
theorem streak_is_run (active : Nat → Bool) (h0 : active 0 = false) :
    ∀ d, active d = true → (daily active d).streak = run active d
  | 0, h => by simp [h0] at h
  | d + 1, h => by
    have fresh : (daily active d).last ≠ some (d + 1) := fun e => by
      have := last_le active d _ e; omega
    rw [daily, ite_eq_left h, update, ite_eq_right fresh]
    simp only [h, Bool.not_true, Bool.false_eq_true, ite_false, run, ite_true,
      Nat.add_sub_cancel]
    cases hd : active d
    · have : run active d = 0 := by
        cases d with
        | zero => rfl
        | succ n => simp [run, hd]
      simp [this]
    · simp [streak_is_run active h0 d hd]

/-- The best streak is never below the current one -/
theorem best_ge_streak (active : Nat → Bool) (s : State) (d : Nat) (h : s.streak ≤ s.best) :
    (update active s d).streak ≤ (update active s d).best := by
  unfold update
  split
  · exact h
  · split
    · exact h
    · simp only; omega

end Streak
