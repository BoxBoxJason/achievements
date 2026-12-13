/-!
# Focused time

Models `handleWindowStateChange` (`src/listeners/time.ts`), without the
periodic flush. `WindowState` events also fire when only `active` changes.
-/

namespace Focus

structure State where
  start : Option Nat := none
  counted : Nat := 0

def handle (s : State) (event : Nat × Bool) : State :=
  match event with
  | (t, true) => { s with start := some t }
  | (t, false) => match s.start with
    | some begin_ => { start := none, counted := s.counted + (t - begin_) }
    | none => s

/-- A focus followed by a blur counts the interval -/
theorem interval_counted (s : State) (a b : Nat) :
    (handle (handle s (a, true)) (b, false)).counted = s.counted + (b - a) := rfl

end Focus
