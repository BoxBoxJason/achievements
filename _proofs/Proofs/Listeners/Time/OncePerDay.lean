/-!
# One night owl / early bird session per local date

Models `trackTimeOfDaySessionOnce` (`src/listeners/time.ts`): the hour window
and the deduplication key both use local time.
-/

namespace OncePerDay

/-- `(last tracked date, sessions)` -/
def track (s : Option Nat × Nat) (date : Nat) : Option Nat × Nat :=
  if s.1 = some date then s else (some date, s.2 + 1)

/-- Date of a local time in hours -/
def localDate (hours : Nat) : Nat := hours / 24

theorem once_per_date (s : Option Nat × Nat) (d : Nat) : track (track s d) d = track s d := by
  unfold track
  split
  · rename_i h; simp
  · simp

/-- Two times of one local date count once, in any time zone -/
theorem once_per_local_date (s : Option Nat × Nat) (a b : Nat) (h : localDate a = localDate b) :
    track (track s (localDate a)) (localDate b) = track s (localDate a) := by
  rw [← h]; exact once_per_date s _

end OncePerDay
