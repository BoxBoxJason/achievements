/-!
# Time spent windows

Models `DailySession.getStatsSummary` and `updateTimeSpentFromSessions`.
A session is `(day, duration)`, days numbered consecutively.
-/

namespace Time

/-- `SUM(CASE WHEN keep(date) THEN duration ELSE 0 END)` -/
def total (keep : Nat → Bool) (sessions : List (Nat × Int)) : Int :=
  ((sessions.filter (fun s => keep s.1)).map Prod.snd).sum

/-- With no negative duration, a wider window never counts less -/
theorem wider_counts_more (narrow wide : Nat → Bool) (h : ∀ d, narrow d = true → wide d = true) :
    ∀ sessions : List (Nat × Int), (∀ s ∈ sessions, 0 ≤ s.2) →
      total narrow sessions ≤ total wide sessions
  | [], _ => by simp [total]
  | s :: rest, hs => by
    have ih := wider_counts_more narrow wide h rest (fun x hx => hs x (List.mem_cons_of_mem _ hx))
    have h0 := hs s List.mem_cons_self
    unfold total at ih ⊢
    cases hn : narrow s.1
    · cases hw : wide s.1 <;> simp [hn, hw] <;> omega
    · simp [hn, h _ hn]; omega

/-- `elapsedSeconds`: `max 0 (floor((end - start) / 1000))` -/
def duration (start stop : Int) : Int := max 0 ((stop - start) / 1000)

/-- A recorded duration is never negative, even if the wall clock steps back -/
theorem duration_nonneg (start stop : Int) : 0 ≤ duration start stop := by
  unfold duration; omega

/-- `date >= today - 13` -/
def inTwoWeeks (today day : Nat) : Bool := today - 13 ≤ day

/-- The two week window holds 14 days, today included -/
theorem two_weeks_is_14_days (today day : Nat) (h : 13 ≤ today) :
    (inTwoWeeks today day = true ∧ day ≤ today) ↔ ∃ ago, ago < 14 ∧ day = today - ago := by
  simp only [inTwoWeeks, decide_eq_true_eq]
  constructor
  · intro ⟨_, _⟩
    exact ⟨today - day, by omega, by omega⟩
  · rintro ⟨ago, _, rfl⟩
    omega

end Time
