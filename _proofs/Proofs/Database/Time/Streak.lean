/-!
# Connection streak

Models `updateConnectionStreak` and `DailySession.countConsecutiveDays`. Days
are numbered from 1; `active d` means day `d` has a positive duration.
-/

namespace Streak

/-- Number of consecutive active days ending on `d` -/
def run (active : Nat → Bool) : Nat → Nat
  | 0 => 0
  | d + 1 => if active (d + 1) then run active d + 1 else 0

/-- The rows of the query: active days up to `d`, latest first -/
def activeDays (active : Nat → Bool) : Nat → List Nat
  | 0 => []
  | d + 1 => if active (d + 1) then (d + 1) :: activeDays active d else activeDays active d

/-- The loop: count rows while each one is the expected day -/
def walk : Nat → List Nat → Nat
  | _, [] => 0
  | day, row :: rows => if row = day then walk (day - 1) rows + 1 else 0

private theorem rows_le (active : Nat → Bool) :
    ∀ d row, row ∈ activeDays active d → row ≤ d
  | 0, _, h => by simp [activeDays] at h
  | d + 1, row, h => by
    unfold activeDays at h
    split at h
    · rcases List.mem_cons.mp h with rfl | h
      · omega
      · have := rows_le active d row h; omega
    · have := rows_le active d row h; omega

/-- The count is the true run, whatever was or was not computed before -/
theorem count_is_run (active : Nat → Bool) :
    ∀ d, walk d (activeDays active d) = run active d
  | 0 => rfl
  | d + 1 => by
    cases h : active (d + 1)
    · have none : walk (d + 1) (activeDays active d) = 0 := by
        cases rows : activeDays active d with
        | nil => rfl
        | cons row rest =>
          have := rows_le active d row (by rw [rows]; exact List.mem_cons_self)
          rw [walk, ite_eq_right (by omega)]
      simp [activeDays, run, h, none]
    · simp [activeDays, run, h, walk, count_is_run active d]

/-- `maxConnectionStreak` is maximized with the new and the previous streak -/
def best (previousBest previous current : Nat) : Nat := max previousBest (max current previous)

theorem best_ge_streak (previousBest previous current : Nat) :
    current ≤ best previousBest previous current := by
  unfold best; omega

end Streak
